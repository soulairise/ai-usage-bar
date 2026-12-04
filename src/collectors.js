// 수집기 모음 — 각 AI 도구의 CLI 를 불러 「주간 남은 사용량」을 얻는다.
// 원칙: 토큰·키체인·비밀 파일은 이 앱이 읽지 않는다(각 CLI 가 자기 로그인으로 처리).
// 모델을 부르는(비용이 드는) 명령은 쓰지 않는다. 실패하면 「확인 불가」, 설치 안 됐으면 숨김.
'use strict';
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const IS_WIN = process.platform === 'win32';
const HOME = os.homedir();
const WORKDIR = path.join(os.tmpdir(), 'ai-usage-bar'); // CLI 를 돌릴 빈 작업 폴더(프로젝트 폴더를 건드리지 않게)

// ── PATH 준비 ───────────────────────────────────────────────
// Electron 으로 띄우면 PATH 가 좁다. 맥은 로그인 셸의 PATH 를 받아 오고, 자주 쓰는 폴더를 더한다.
let _pathCache = null;
function buildPath() {
  if (_pathCache) return _pathCache;
  const sep = path.delimiter;
  const parts = (process.env.PATH || '').split(sep);
  if (process.platform === 'darwin' || process.platform === 'linux') {
    try {
      const sh = process.env.SHELL || '/bin/zsh';
      const out = execFileSync(sh, ['-ilc', 'echo __P__$PATH'], { timeout: 5000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      const m = /__P__(.*)/.exec(out);
      if (m) parts.unshift(...m[1].trim().split(':'));
    } catch { /* 셸을 못 부르면 기본 PATH 로 */ }
    parts.push(path.join(HOME, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin');
  } else if (IS_WIN) {
    parts.push(path.join(process.env.APPDATA || '', 'npm'), path.join(HOME, '.local', 'bin'));
  }
  _pathCache = [...new Set(parts.filter(Boolean))].join(sep);
  return _pathCache;
}

// 실행 파일 찾기: 맥·리눅스는 PATH 를 훑고, 윈도우는 `where` (.cmd/.exe/.bat 처리)
function findBin(name) {
  const env = buildPath();
  if (IS_WIN) {
    try {
      const out = execFileSync('where', [name], { env: { ...process.env, PATH: env }, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
      const first = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      return first.find((p) => /\.(exe|cmd|bat)$/i.test(p)) || first[0] || null;
    } catch { return null; }
  }
  for (const dir of env.split(path.delimiter)) {
    const p = path.join(dir, name);
    try { fs.accessSync(p, fs.constants.X_OK); if (fs.statSync(p).isFile()) return p; } catch { /* 다음 폴더 */ }
  }
  return null;
}

// 명령 실행(타임아웃 포함). .cmd 는 윈도우에서 shell 로 돌려야 한다.
function run(cmd, args, { timeoutMs = 60000, cwd = WORKDIR } = {}) {
  fs.mkdirSync(cwd, { recursive: true });
  return new Promise((resolve, reject) => {
    const useShell = IS_WIN && /\.(cmd|bat)$/i.test(cmd);
    const p = spawn(useShell ? `"${cmd}"` : cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PATH: buildPath() }, shell: useShell, windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('시간 초과')); }, timeoutMs);
    p.on('error', (e) => { clearTimeout(t); reject(e); });
    p.on('close', (code) => { clearTimeout(t); code === 0 ? resolve(out) : reject(new Error(`종료 코드 ${code}: ${err.slice(0, 120)}`)); });
  });
}

// ── 공통: 창(window) 모양과 「가장 빠듯한 주간 창」 고르기 ───────────────
// 창 = { label, minutes, used(0~100), resetsAt(ISO|null) }
const WEEK = 10080;
const mkWin = (label, minutes, used, resetsAt) => ({
  label, minutes: minutes || null, used: Math.max(0, Math.min(100, Math.round(Number(used) || 0))), resetsAt: resetsAt || null,
});
function pickTightest(windows) {
  if (!windows?.length) return null;
  const weeks = windows.filter((w) => w.minutes === WEEK || /주간/.test(w.label));
  const pool = weeks.length ? weeks : [windows.reduce((a, b) => ((b.minutes || 0) > (a.minutes || 0) ? b : a))];
  return pool.reduce((a, b) => (b.used > a.used ? b : a)); // 사용률이 가장 높은 = 남은 게 가장 적은 창
}
// 색 단계: 남은 80↑ 파랑, 50↑ 초록, 20~49 노랑, 20 미만 빨강
function tone(remaining) {
  if (remaining == null) return 'gray';
  if (remaining >= 80) return 'blue';
  if (remaining >= 50) return 'green';
  if (remaining >= 20) return 'yellow';
  return 'red';
}
// 한 회사의 결과 만들기
function makeItem(meta, windows, extra = {}) {
  const t = pickTightest(windows);
  const remaining = t ? 100 - t.used : null;
  return { ...meta, status: t ? 'ok' : 'unavailable', windows, remaining, tight: t?.label || null, resetsAt: t?.resetsAt || null, tone: tone(remaining), checkedAt: new Date().toISOString(), ...extra };
}

// ── 클로드: `claude -p /usage` ─────────────────────────────────
const MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
// "Nov 19 at 7:29pm" / "Dec 5, 11pm" / "7:29pm" (Asia/Seoul) → ISO. 지난 날짜면 다음 해(또는 다음 날)로
// 클로드 CLI 판에 따라 날짜와 시각 사이가 「 at 」 또는 「, 」 로 나온다.
function seoulResetIso(text, now = Date.now()) {
  const m = /^(?:([A-Z][a-z]{2})\s+(\d{1,2})(?:,?\s+(\d{4}))?(?:\s+at|,)?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i.exec(String(text || '').trim());
  if (!m) return null;
  let h = Number(m[4]) % 12; if (/pm/i.test(m[6])) h += 12;
  const k = new Date(now + 9 * 3600e3);
  const y = m[3] ? Number(m[3]) : k.getUTCFullYear();
  const mo = m[1] ? MON[m[1]] : k.getUTCMonth(), d = m[2] ? Number(m[2]) : k.getUTCDate();
  if (mo === undefined) return null;
  const at = (yy, dd) => Date.UTC(yy, mo, dd, h - 9, Number(m[5] || 0));
  let t = at(y, d);
  if (t < now - 3600e3) t = m[1] ? at(y + 1, d) : at(y, d + 1);
  return new Date(t).toISOString();
}
function parseClaudeUsage(text, now = Date.now()) {
  const windows = [];
  for (const line of String(text || '').split('\n')) {
    const m = /^Current (session|week)(?: \(([^)]+)\))?:\s*(\d+(?:\.\d+)?)% used(?:\s*·\s*resets (.+?)(?:\s*\(([^)]+)\))?)?\s*$/.exec(line.trim());
    if (!m) continue;
    const isSession = m[1] === 'session';
    const label = isSession ? '5시간' : `주간${/all models/i.test(m[2] || '') || !m[2] ? '' : ` · ${m[2]}`}`;
    const tz = m[5] || 'Asia/Seoul';
    windows.push(mkWin(label, isSession ? 300 : WEEK, m[3], m[4] && tz === 'Asia/Seoul' ? seoulResetIso(m[4], now) : null));
  }
  return windows;
}

// ── 코덱스: rate_limits ───────────────────────────────────────
const codexLabel = (min) => (min === 300 ? '5시간' : min === WEEK ? '주간' : min ? `${Math.round(min / 60)}시간` : '한도');
// 코덱스에 직접 묻기(`codex app-server` 의 account/rateLimits/read) 응답 → 창
function codexFromLimits(res) {
  const rl = res?.rateLimits || res?.rateLimitsByLimitId?.codex;
  if (!rl || (!rl.primary && !rl.secondary)) return [];
  return [rl.primary, rl.secondary].filter(Boolean).map((w) =>
    mkWin(codexLabel(w.windowDurationMins), w.windowDurationMins, w.usedPercent, w.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : null));
}
// 세션 기록(jsonl) 한 줄에서 rate_limits → 창
function codexFromSessionRateLimits(rl) {
  if (!rl || (!rl.primary && !rl.secondary)) return [];
  return [rl.primary, rl.secondary].filter(Boolean).map((w) =>
    mkWin(codexLabel(w.window_minutes), w.window_minutes, w.used_percent, w.resets_at ? new Date(w.resets_at * 1000).toISOString() : null));
}
function codexLive(bin, timeoutMs = 20000) {
  fs.mkdirSync(WORKDIR, { recursive: true });
  return new Promise((resolve, reject) => {
    const useShell = IS_WIN && /\.(cmd|bat)$/i.test(bin);
    const p = spawn(useShell ? `"${bin}"` : bin, ['app-server'], { cwd: WORKDIR, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, PATH: buildPath() }, shell: useShell, windowsHide: true });
    let buf = '', done = false;
    const end = (err, val) => { if (done) return; done = true; clearTimeout(t); try { p.kill(); } catch { /* 이미 끝남 */ } err ? reject(err) : resolve(val); };
    const t = setTimeout(() => end(new Error('코덱스 한도 묻기 시간 초과')), timeoutMs);
    p.on('error', (e) => end(e));
    p.stdout.on('data', (d) => {
      buf += d;
      const lines = buf.split('\n'); buf = lines.pop();
      for (const line of lines) {
        let o; try { o = JSON.parse(line); } catch { continue; }
        if (o.id === 2) return end(o.error ? new Error(o.error.message || '코덱스 오류') : null, codexFromLimits(o.result));
      }
    });
    const send = (o) => p.stdin.write(`${JSON.stringify(o)}\n`);
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'ai-usage-bar', version: '0.1' } } });
    send({ jsonrpc: '2.0', method: 'initialized', params: {} });
    send({ jsonrpc: '2.0', id: 2, method: 'account/rateLimits/read', params: {} });
  });
}
// 예비: ~/.codex/sessions 최근 jsonl 에 남은 rate_limits(파일 끝 부분만 읽음)
function walk(dir, depth = 6, out = []) {
  if (depth < 0) return out;
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, depth - 1, out);
    else if (e.isFile() && p.endsWith('.jsonl')) { try { out.push({ p, m: fs.statSync(p).mtimeMs }); } catch { /* 지나감 */ } }
  }
  return out;
}
function tailText(p, bytes = 400000) {
  const fd = fs.openSync(p, 'r');
  try { const { size } = fs.fstatSync(fd); const len = Math.min(size, bytes); const buf = Buffer.alloc(len); fs.readSync(fd, buf, 0, len, size - len); return buf.toString('utf8'); }
  finally { fs.closeSync(fd); }
}
function codexFromSessions(dir = path.join(HOME, '.codex/sessions')) {
  const files = walk(dir).sort((a, b) => b.m - a.m).slice(0, 40);
  let best = null;
  for (const f of files) {
    let text; try { text = tailText(f.p); } catch { continue; }
    for (const line of text.split('\n').reverse()) {
      if (!line.includes('"rate_limits"')) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      const rl = o?.payload?.rate_limits || o?.rate_limits || o?.payload?.info?.rate_limits;
      if (!rl || (!rl.primary && !rl.secondary)) continue;
      const at = Date.parse(o.timestamp || '') || f.m;
      if (!best || at > best.at) best = { at, rl };
      break;
    }
  }
  return best ? { windows: codexFromSessionRateLimits(best.rl), at: best.at } : null;
}

// ── 키미: `kimi web` 잠깐 띄워 /api/v1/oauth/usage ──────────────
function kimiWindows(quota) {
  const u = quota?.usages || {};
  const pct = (e) => Number(e.usedRatio) * 100;
  const out = [];
  if (u.limit5h) out.push(mkWin('5시간', 300, pct(u.limit5h), u.limit5h.resetAt));
  if (u.limit7d) out.push(mkWin('주간', WEEK, pct(u.limit7d), u.limit7d.resetAt));
  if (u.monthTotal) out.push(mkWin('월간 크레딧', 43200, pct(u.monthTotal), u.monthTotal.resetAt));
  if (u.monthCode && (!u.monthTotal || u.monthCode.usedRatio !== u.monthTotal.usedRatio)) out.push(mkWin('월간 · 코딩', 43200, pct(u.monthCode), u.monthCode.resetAt));
  return out;
}
async function kimiRun(bin) {
  fs.mkdirSync(WORKDIR, { recursive: true });
  const port = 58700 + Math.floor(Math.random() * 90);
  const useShell = IS_WIN && /\.(cmd|bat)$/i.test(bin);
  const p = spawn(useShell ? `"${bin}"` : bin, ['web', '--no-open', '--port', String(port)], { cwd: WORKDIR, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PATH: buildPath() }, shell: useShell, windowsHide: true });
  let text = '';
  p.stdout.on('data', (d) => { text += d; }); p.stderr.on('data', (d) => { text += d; });
  try {
    let tok = null;
    for (let i = 0; i < 60 && !tok; i++) {
      await new Promise((r) => setTimeout(r, 500));
      if (p.exitCode !== null) throw new Error('kimi web 이 바로 끝남');
      tok = (/Token:\s+(\S{16,})/.exec(text) || [])[1] || null; // 이 로컬 서버 전용 일회 토큰(계정 비밀 아님)
    }
    if (!tok) throw new Error('kimi web 이 준비되지 않음');
    // 요청한 포트가 차 있으면 kimi web 이 다른 포트로 뜬다 → 출력된 Local 주소의 포트를 쓴다
    const realPort = (/Local:\s+http:\/\/127\.0\.0\.1:(\d+)/.exec(text) || [])[1] || port;
    const res = await fetch(`http://127.0.0.1:${realPort}/api/v1/oauth/usage`, { headers: { authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(20000) });
    const j = await res.json();
    if (j?.data?.kind !== 'ok') throw new Error(`키미 사용량 응답: ${j?.data?.message || res.status}`);
    const w = kimiWindows(j.data.quota);
    // 로그인은 됐는데 키미 서버가 한도 칸을 빈 채({})로 보냄 = 「Kimi for Coding」 구독(요금제)이 없거나 끝난 계정
    if (!w.length) throw Object.assign(new Error('키미 서버가 한도 정보를 비워 보냄(구독 요금제가 없거나 끝남)'), { hint: '구독 요금제 확인' });
    return w;
  } finally {
    if (IS_WIN) { try { spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }); } catch { /* 이미 끝 */ } }
    else { p.kill('SIGTERM'); setTimeout(() => { try { p.kill('SIGKILL'); } catch { /* 이미 끝 */ } }, 3000).unref(); }
  }
}

// ── 제미나이(안티그래비티): `agy -p /usage --output-format json` ──────
// 그룹 둘: 「Gemini Models」 / 「Claude and GPT models」 — 따로 돌려준다.
const AGY_WIN = { weekly: ['주간', WEEK], '5h': ['5시간', 300] };
function agyGroups(json) {
  const groups = {};
  const put = (g, w) => { (groups[g] ||= []).push(w); };
  const data = json?.command?.data;
  if (Array.isArray(data?.groups)) {
    for (const g of data.groups) for (const b of g.buckets || []) {
      if (typeof b.remaining_fraction !== 'number') continue; // disabled 등은 건너뜀
      const [label, min] = AGY_WIN[b.window] || [b.window || b.name, null];
      put(g.name, mkWin(label, min, (1 - b.remaining_fraction) * 100, b.reset_time));
    }
  } else if (typeof json?.response === 'string') { // 예비: 탭으로 나뉜 글 줄
    for (const line of json.response.split('\n')) {
      const [g, name, val, reset] = line.split('\t');
      const m = /(\d+(?:\.\d+)?)%/.exec(val || '');
      if (!g || !m) continue;
      const weekly = /weekly/i.test(name);
      put(g, mkWin(weekly ? '주간' : '5시간', weekly ? WEEK : 300, 100 - Number(m[1]), reset));
    }
  }
  return groups;
}

// ── 오픈코드: 한도 % 를 얻는 CLI 가 없다 → 최근 7일 통계(토큰·비용)만 ──
// `opencode stats --standalone --json --days 7` (모델을 부르지 않음. --standalone 은 백그라운드 서비스 포트 충돌을 피함)
function opencodeStats(text) {
  const j = JSON.parse(text);
  const t = j.tokens || {};
  const tokens = (t.input || 0) + (t.output || 0) + (t.reasoning || 0);
  return { sessions: j.sessions || 0, steps: j.steps || 0, tokens, cost: j.cost || 0 };
}

// `opencode auth list` 글 → 한도가 없는 까닭 한 줄
function opencodeNote(authText) {
  if (/no authenticated integrations/i.test(authText || '')) return '무료 모델만 사용 · 한도(%) 없음';
  return '오픈코드는 한도(%)를 알려 주지 않음';
}

// ── 회사 목록과 수집 ───────────────────────────────────────────
const COMPANIES = [
  { id: 'claude', name: '클로드', short: 'Claude', bin: 'claude', logo: 'claude.svg', mono: false },
  { id: 'codex', name: 'ChatGPT · 코덱스', short: 'GPT', bin: 'codex', logo: 'openai.svg', mono: true },
  { id: 'gemini', name: '제미나이', short: 'Gemini', bin: 'agy', logo: 'gemini.svg', mono: false },
  { id: 'agyclaude', name: '클로드·GPT (안티그래비티)', short: 'AGY', bin: 'agy', logo: 'antigravity.svg', mono: false },
  { id: 'kimi', name: '키미', short: 'Kimi', bin: 'kimi', logo: 'kimi.svg', mono: false },
  { id: 'opencode', name: '오픈코드', short: 'Open', bin: 'opencode', logo: 'opencode.svg', mono: true },
];
const metaOf = (c) => ({ id: c.id, name: c.name, short: c.short, logo: c.logo, mono: c.mono });

// 각 수집기: bin 경로를 받아 item 을 돌려준다(던지면 「확인 불가」로 처리)
const RUNNERS = {
  async claude(bin, c) {
    const out = await run(bin, ['-p', '/usage', '--output-format', 'json', '--no-session-persistence'], { timeoutMs: 60000 });
    const windows = parseClaudeUsage(JSON.parse(out).result);
    if (!windows.length) throw new Error('클로드 /usage 에서 한도 줄을 못 찾음');
    return makeItem(metaOf(c), windows);
  },
  async codex(bin, c) {
    let windows = [], note = null;
    try { windows = await codexLive(bin); } catch (e) { note = e.message; }
    if (!windows.length) { const s = codexFromSessions(); if (s) { windows = s.windows; note = '최근 사용 기록 기준'; } }
    if (!windows.length) throw new Error(note || '코덱스 한도를 못 찾음');
    return makeItem(metaOf(c), windows, note ? { note } : {});
  },
  async kimi(bin, c) {
    const windows = await kimiRun(bin);
    if (!windows.length) throw new Error('키미 사용량이 비어 있음');
    return makeItem(metaOf(c), windows);
  },
  async opencode(bin, c) {
    const out = await run(bin, ['stats', '--standalone', '--json', '--days', '7'], { timeoutMs: 60000 });
    const s = opencodeStats(out);
    // 오픈코드는 한도(%)를 알려 주는 명령이 없다. 로그인한 유료 공급자가 없으면 무료 모델만 쓰는 것 → 한도 자체가 없음
    let auth = ''; try { auth = await run(bin, ['auth', 'list', '--standalone'], { timeoutMs: 30000 }); } catch { /* 몰라도 통계는 보여 줌 */ }
    const note = opencodeNote(auth);
    // 한도(%)가 없는 도구: 링 대신 숫자만 보여 준다(status 'stats')
    return { ...metaOf(c), status: 'stats', windows: [], remaining: null, tone: 'gray', stats: s, note, checkedAt: new Date().toISOString() };
  },
};

// agy 는 한 번 불러 두 카드(제미나이·클로드GPT)를 만든다
async function collectAgy(bin, wanted) {
  const out = await run(bin, ['-p', '/usage', '--output-format', 'json'], { timeoutMs: 90000 });
  const j = JSON.parse(out);
  if (j.status !== 'SUCCESS') throw new Error(`agy /usage 응답 ${j.status}`);
  const groups = agyGroups(j);
  const pick = { gemini: /gemini models/i, agyclaude: /claude|gpt/i };
  const res = {};
  for (const c of wanted) {
    const key = Object.keys(groups).find((g) => pick[c.id].test(g));
    res[c.id] = key ? makeItem(metaOf(c), groups[key]) : { ...metaOf(c), status: 'unavailable', windows: [], remaining: null, tone: 'gray', error: '해당 묶음을 못 찾음', checkedAt: new Date().toISOString() };
  }
  return res;
}

let running = null; // 동시 실행 중복 방지
// enabled: { claude:true, ... } — false 인 회사는 건너뜀. 설치 안 된 회사는 결과에서 빠진다(숨김).
async function collectAll({ enabled = {}, only = null, log = () => {} } = {}) {
  if (running) return running;
  running = (async () => {
    const t0 = Date.now();
    const list = COMPANIES.filter((c) => enabled[c.id] !== false && (!only || only.includes(c.id)));
    const jobs = [];
    const found = {}; // 설치된 회사만
    for (const c of list) {
      const bin = findBin(c.bin);
      if (!bin) { log(`${c.id}: 설치 안 됨 → 숨김`); continue; }
      found[c.id] = { c, bin };
    }
    const fail = (c, e) => ({ ...metaOf(c), status: 'unavailable', windows: [], remaining: null, tone: 'gray', error: String(e.message || e).slice(0, 160), ...(e.hint ? { hint: e.hint } : {}), checkedAt: new Date().toISOString() });
    const results = {};
    const agyWanted = ['gemini', 'agyclaude'].filter((id) => found[id]).map((id) => found[id].c);
    if (agyWanted.length) {
      jobs.push(collectAgy(found[agyWanted[0].id].bin, agyWanted).then((r) => Object.assign(results, r)).catch((e) => agyWanted.forEach((c) => { results[c.id] = fail(c, e); })));
    }
    for (const id of Object.keys(found)) {
      if (id === 'gemini' || id === 'agyclaude') continue;
      const { c, bin } = found[id];
      jobs.push(RUNNERS[id](bin, c).then((r) => { results[id] = r; }).catch((e) => { results[id] = fail(c, e); }));
    }
    await Promise.all(jobs);
    const items = COMPANIES.filter((c) => results[c.id]).map((c) => results[c.id]);
    for (const it of items) log(`${it.id}: ${it.status}${it.remaining != null ? ` 남은 ${it.remaining}%` : ''}${it.error ? ` (${it.error})` : ''}`);
    log(`수집 ${Date.now() - t0}ms`);
    return items;
  })().finally(() => { running = null; });
  return running;
}

module.exports = {
  COMPANIES, buildPath, findBin, run, tone, pickTightest, makeItem, mkWin,
  seoulResetIso, parseClaudeUsage, codexFromLimits, codexFromSessionRateLimits, codexFromSessions, kimiWindows, agyGroups, opencodeStats, opencodeNote, collectAll,
};
