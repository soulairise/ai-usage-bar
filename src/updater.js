// 자동 업데이트 — 출처는 깃허브 Releases(받기만 하고, 아무 기록도 보내지 않는다).
// 윈도우: electron-updater(NSIS). 맥: 서명이 없어 Squirrel.Mac 을 못 쓰므로 직접 구현
//   (최신 릴리스 확인 → zip 내려받기 → sha512 확인 → 앱 종료 후 셸 스크립트가 번들 교체·재실행).
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFile } = require('node:child_process');

const REPO = 'soulairise/ai-usage-bar';
const API = process.env.AIUB_UPDATE_URL || `https://api.github.com/repos/${REPO}/releases/latest`; // 시험용으로 바꿀 수 있음
const PAGE = `https://github.com/${REPO}/releases/latest`;
const FIRST_MS = Number(process.env.AIUB_UPDATE_DELAY_MS) || 60 * 1000, EVERY_MS = 6 * 3600 * 1000;

// 버전 비교: 1(a가 큼) / 0 / -1. 「v」 접두어와 -prerelease 꼬리는 무시하되 같은 숫자면 정식 > 시험판.
function compareVersions(a, b) {
  const parse = (v) => { const [main, pre] = String(v).replace(/^v/i, '').split('-'); return { n: main.split('.').map((x) => parseInt(x, 10) || 0), pre: Boolean(pre) }; };
  const x = parse(a), y = parse(b);
  for (let i = 0; i < Math.max(x.n.length, y.n.length); i++) {
    const d = (x.n[i] || 0) - (y.n[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return x.pre === y.pre ? 0 : x.pre ? -1 : 1;
}

// latest-mac.yml 에서 파일 이름 → sha512(base64) 목록(간단 파서)
function parseYmlHashes(text) {
  const out = {};
  let cur = null;
  for (const line of String(text).split('\n')) {
    let m;
    if ((m = /^\s*-?\s*url:\s*(.+?)\s*$/.exec(line))) cur = m[1].replace(/^['"]|['"]$/g, '');
    else if (cur && (m = /^\s*sha512:\s*(.+?)\s*$/.exec(line))) { out[cur] = m[1]; cur = null; }
  }
  return out;
}

const sh = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, (e, so) => (e ? rej(e) : res(so))));

function createUpdater({ app, shell, getSettings, onChange, log = () => {} }) {
  let state = { status: 'none', version: null, canInstall: true, error: null }; // none|checking|available|downloading|ready|error
  const set = (patch) => { state = { ...state, ...patch }; onChange(state); };
  let readyApp = null, winUpdater = null, busy = false;
  const enabled = () => getSettings().autoUpdate !== false;
  const active = () => app.isPackaged || Boolean(process.env.AIUB_UPDATE_URL);

  // ── 맥 직접 구현 ──
  const bundlePath = () => { const m = /^(.*?\.app)\//.exec(app.getPath('exe')); return m ? m[1] : null; };
  const writable = (b) => { try { fs.accessSync(b, fs.constants.W_OK); fs.accessSync(path.dirname(b), fs.constants.W_OK); return true; } catch { return false; } };

  async function checkMac() {
    const res = await fetch(API, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'ai-usage-bar' }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`릴리스 확인 응답 ${res.status}`);
    const rel = await res.json();
    const ver = String(rel.tag_name || '').replace(/^v/i, '');
    if (!ver || compareVersions(ver, app.getVersion()) <= 0) { set({ status: 'none', version: null, error: null }); return; }
    const bundle = bundlePath();
    if (!bundle || !writable(bundle)) { set({ status: 'available', version: ver, canInstall: false }); return; } // 쓰기 권한 없음 → 내려받기 페이지로 대체
    const assets = rel.assets || [];
    const zip = assets.find((a) => new RegExp(`mac-${process.arch}\\.zip$`).test(a.name));
    const yml = assets.find((a) => a.name === 'latest-mac.yml');
    if (!zip || !yml) { set({ status: 'available', version: ver, canInstall: false }); return; }
    set({ status: 'downloading', version: ver, canInstall: true });
    const hashes = parseYmlHashes(await (await fetch(yml.browser_download_url, { signal: AbortSignal.timeout(20000) })).text());
    const want = hashes[zip.name];
    if (!want) throw new Error('latest-mac.yml 에 해시가 없음');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiub-up-'));
    const zp = path.join(dir, zip.name);
    const dl = await fetch(zip.browser_download_url, { signal: AbortSignal.timeout(10 * 60 * 1000) });
    if (!dl.ok) throw new Error(`내려받기 응답 ${dl.status}`);
    fs.writeFileSync(zp, Buffer.from(await dl.arrayBuffer()));
    const got = crypto.createHash('sha512').update(fs.readFileSync(zp)).digest('base64');
    if (got !== want) throw new Error('내려받은 파일의 sha512 가 맞지 않음');
    const out = path.join(dir, 'x');
    await sh('ditto', ['-x', '-k', zp, out]);
    const found = fs.readdirSync(out).find((n) => n.endsWith('.app'));
    if (!found) throw new Error('압축 안에서 앱을 못 찾음');
    readyApp = path.join(out, found);
    set({ status: 'ready', version: ver });
  }

  function installMac() {
    const bundle = bundlePath();
    const script = path.join(os.tmpdir(), `aiub-replace-${Date.now()}.sh`);
    fs.writeFileSync(script, `#!/bin/sh
# 앱이 끝나길 기다렸다가 번들을 바꾸고 다시 실행한다
PID="$1"; OLD="$2"; NEW="$3"
while kill -0 "$PID" 2>/dev/null; do sleep 0.5; done
if [ -d "$OLD" ] && [ -d "$NEW" ]; then
  mv "$OLD" "$OLD.old" || { open "$OLD"; exit 1; }
  if mv "$NEW" "$OLD"; then xattr -cr "$OLD"; rm -rf "$OLD.old"; else mv "$OLD.old" "$OLD"; fi
fi
open "$OLD"
rm -f "$0"
`, { mode: 0o755 });
    spawn('/bin/sh', [script, String(process.pid), bundle, readyApp], { detached: true, stdio: 'ignore' }).unref();
    app.quit();
  }

  // ── 윈도우(electron-updater) ──
  async function checkWin() {
    if (!winUpdater) {
      const { autoUpdater } = require('electron-updater');
      winUpdater = autoUpdater;
      winUpdater.autoDownload = true; winUpdater.autoInstallOnAppQuit = true;
      winUpdater.on('update-available', (i) => set({ status: 'downloading', version: i.version }));
      winUpdater.on('update-not-available', () => set({ status: 'none', version: null }));
      winUpdater.on('update-downloaded', (i) => set({ status: 'ready', version: i.version }));
      winUpdater.on('error', (e) => { log('업데이트 오류', e.message); set({ status: 'error', error: e.message }); });
    }
    await winUpdater.checkForUpdates();
  }

  async function check({ manual = false } = {}) {
    if (busy || !active() || (!manual && !enabled()) || state.status === 'ready') return;
    busy = true; set({ status: 'checking' });
    try {
      if (process.platform === 'win32' && !process.env.AIUB_UPDATE_URL) await checkWin();
      else if (process.platform === 'darwin') await checkMac();
      else set({ status: 'none' });
    } catch (e) { log('업데이트 확인 실패', e.message); set({ status: 'error', error: e.message }); }
    busy = false;
  }
  function install() {
    if (state.status === 'ready') { if (process.platform === 'darwin') installMac(); else winUpdater.quitAndInstall(); }
    else if (state.status === 'available') shell.openExternal(PAGE); // 직접 설치 못 하는 경우: 내려받기 페이지
  }
  function start() { setTimeout(() => check(), FIRST_MS); setInterval(() => check(), EVERY_MS); }
  return { start, check, install, getState: () => state, PAGE };
}

module.exports = { createUpdater, compareVersions, parseYmlHashes };
