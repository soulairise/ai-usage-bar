// 팝업 화면: 회사별 카드·설정 패널
const $ = (s) => document.querySelector(s);
let state = null, view = 'list';

function ago(iso) {
  if (!iso) return '아직 확인 전';
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return '방금 확인';
  if (s < 3600) return `${Math.floor(s / 60)}분 전 확인`;
  return `${Math.floor(s / 3600)}시간 전 확인`;
}
function until(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso) - Date.now();
  if (isNaN(ms)) return '';
  if (ms <= 0) return '곧 초기화';
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  if (d > 0) return `리셋까지 ${d}일 ${h}시간`;
  if (h > 0) return `리셋까지 ${h}시간 ${mm}분`;
  return `리셋까지 ${mm}분`;
}
const fmtNum = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n));
const tone = (rem) => (rem == null ? 'gray' : rem >= 80 ? 'blue' : rem >= 50 ? 'green' : rem >= 20 ? 'yellow' : 'red');
const logo = (i, size) => `<img class="logo ${i.mono ? 'mono' : i.logo === 'kimi.svg' ? 'kimi' : ''}" ${size ? `style="width:${size}px;height:${size}px"` : ''} src="../../assets/logos/${i.logo}" alt="">`;

function ringSvg(rem, t) {
  const r = 26, C = 2 * Math.PI * r, off = C * (1 - (rem ?? 0) / 100);
  return `<div class="ringbox t-${t}"><svg width="58" height="58" viewBox="0 0 56 56"><circle class="track" cx="28" cy="28" r="${r}" fill="none" stroke-width="4"/><circle class="bar" cx="28" cy="28" r="${r}" fill="none" stroke-width="4" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${off}"/></svg><div class="pct">${rem == null ? '–' : `${rem}<sup>%</sup>`}</div></div>`;
}
function card(i) {
  if (i.status === 'unavailable') return `<div class="mini" title="${(i.error || '').replace(/"/g, '')}">${logo(i)}<span class="nm">${i.name}</span><span class="st">확인 불가 · ${i.hint || '로그인 확인'}</span></div>`;
  let body;
  if (i.status === 'ok') {
    body = i.windows.map((w) => { const rem = 100 - w.used; return `<div class="win t-${tone(rem)}"><div class="row"><span>${w.label}</span><b>${rem}%</b></div><div class="meter"><div class="fill" style="width:${rem}%"></div></div></div>`; }).join('')
      + `<div class="meta">${until(i.resetsAt)}${i.note ? ` · ${i.note}` : ''} · ${ago(i.checkedAt)}</div>`;
  } else if (i.status === 'stats') {
    body = `<div class="stats"><div><b>${fmtNum(i.stats.tokens)}</b>토큰</div><div><b>${i.stats.sessions}</b>세션</div><div><b>$${i.stats.cost.toFixed(2)}</b>비용</div></div><div class="meta">최근 7일 · ${i.note || '한도(%) 확인 불가'}</div>`;
  } else {
    body = `<div class="meta">확인 불가 — ${i.error || '이유를 알 수 없어요'}<br>${i.hint ? '키미 웹사이트에서 구독 요금제를 확인해 주세요' : '도구에 로그인돼 있는지 확인해 주세요'} · ${ago(i.checkedAt)}</div>`;
  }
  const left = i.status === 'stats'
    ? `<div class="ringbox" style="display:grid;place-items:center">${logo(i, 30)}</div>`
    : ringSvg(i.status === 'ok' ? i.remaining : null, i.status === 'ok' ? (i.tone || tone(i.remaining)) : 'gray');
  return `<div class="card ${i.status === 'unavailable' ? 'off' : ''}">${left}<div><div class="head">${logo(i)}${i.name}</div>${body}</div></div>`;
}

function renderSettings() {
  const s = state.settings, u = state.update || {};
  const rows = state.companies.map((c) => {
    const inst = state.installed[c.id];
    const mono = c.logo === 'openai.svg' || c.logo === 'opencode.svg' ? 'mono' : c.logo === 'kimi.svg' ? 'kimi' : '';
    return `<label class="set"><img class="logo ${mono}" src="../../assets/logos/${c.logo}" alt=""><span class="n">${c.name}${inst ? '' : ' <small>(설치 안 됨 · 숨김)</small>'}</span><input type="checkbox" data-id="${c.id}" ${s.enabled[c.id] === false ? '' : 'checked'}></label>`;
  }).join('');
  const th = s.theme === 'system' ? 'system' : 'glass';
  const upMsg = u.status === 'checking' ? '확인하는 중…' : u.status === 'ready' ? `새 버전 ${u.version} 준비됨` : u.status === 'available' ? `새 버전 ${u.version} 있음` : u.status === 'error' ? '확인 실패' : '최신 버전이에요';
  $('#settings').innerHTML = `<h3>보여 줄 서비스</h3>${rows}<h3>일반</h3>
    <div class="set"><span class="n">테마</span><div class="seg"><button data-theme="glass" class="${th === 'glass' ? 'on' : ''}">블랙 유리</button><button data-theme="system" class="${th === 'system' ? 'on' : ''}">시스템에 맞춤</button></div></div>
    <label class="set"><span class="n">로그인할 때 자동 시작</span><input type="checkbox" id="login" ${s.openAtLogin ? 'checked' : ''}></label>
    <h3>업데이트</h3>
    <label class="set"><span class="n">자동 업데이트 켜기</span><input type="checkbox" id="autoup" ${s.autoUpdate === false ? '' : 'checked'}></label>
    <div class="set"><span class="n">현재 버전 ${state.version}<br><small>${upMsg}</small></span><div class="seg"><button id="checknow">지금 확인</button></div></div>`;
  $('#settings').querySelectorAll('input[data-id]').forEach((el) => el.addEventListener('change', () => api.setEnabled(el.dataset.id, el.checked)));
  $('#login').addEventListener('change', (e) => api.setLogin(e.target.checked));
  $('#autoup').addEventListener('change', (e) => api.setAutoUpdate(e.target.checked));
  $('#checknow').addEventListener('click', () => api.checkUpdate());
  $('#settings').querySelectorAll('[data-theme]').forEach((el) => el.addEventListener('click', () => api.setTheme(el.dataset.theme)));
}

const GEAR = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
const BACK = '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>';

function renderUpdate() {
  const u = state.update || {}, el = $('#update');
  const show = u.status === 'ready' || u.status === 'available';
  el.hidden = !show;
  if (show) {
    el.textContent = u.status === 'ready' ? `새 버전 ${u.version} 준비됨 — 다시 시작` : `새 버전 ${u.version} 있음 — 내려받기`;
    el.onclick = () => api.installUpdate();
  }
}

function render() {
  if (!state) return;
  document.body.className = (state.settings.theme === 'system' ? 'system' : 'glass') + (state.refreshing ? ' spin' : '');
  $('#when').textContent = state.refreshing ? '확인하는 중…' : ago(state.lastRefresh);
  $('#btn-settings').innerHTML = view === 'settings' ? `${BACK}돌아가기` : `${GEAR}설정`;
  $('#list').hidden = view !== 'list'; $('#settings').hidden = view !== 'settings';
  renderUpdate();
  const maxH = Math.max(240, (screen.availHeight || 800) - 230);
  $('#list').style.maxHeight = `${maxH}px`; $('#settings').style.maxHeight = `${maxH}px`; $('#settings').style.overflowY = 'auto';
  if (view === 'settings') renderSettings();
  else {
    const sorted = [...state.items].sort((a, b) => (a.status === 'unavailable') - (b.status === 'unavailable'));
    $('#list').innerHTML = sorted.length ? sorted.map(card).join('')
      : `<div class="empty">${state.refreshing ? '확인하는 중…' : '보여 줄 AI 도구를 찾지 못했어요.<br>Claude·Codex 등을 설치하고 로그인해 주세요.'}</div>`;
  }
  requestAnimationFrame(() => api.resize(document.getElementById('app').getBoundingClientRect().height + 24));
}

$('#btn-refresh').addEventListener('click', () => api.refresh());
$('#btn-refresh2').addEventListener('click', () => api.refresh());
$('#btn-settings').addEventListener('click', () => { view = view === 'list' ? 'settings' : 'list'; render(); });
$('#btn-quit').addEventListener('click', () => api.quit());
// 설정 화면에서는 상태가 와도 체크박스를 다시 그리지 않는다(깜빡임 방지)
api.onState((s) => { state = s; if (view === 'list') render(); else { document.body.className = (state.settings.theme === 'system' ? 'system' : 'glass'); } });
api.state().then((s) => { state = s; render(); });
setInterval(() => { if (view === 'list') render(); }, 60000); // 「리셋까지」「분 전」 갱신
