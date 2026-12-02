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
  const r = 24, C = 2 * Math.PI * r, off = C * (1 - (rem ?? 0) / 100);
  return `<div class="ringbox t-${t}"><svg width="56" height="56" viewBox="0 0 56 56"><circle class="track" cx="28" cy="28" r="${r}" fill="none" stroke-width="5"/><circle class="bar" cx="28" cy="28" r="${r}" fill="none" stroke-width="5" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${off}"/></svg><div class="pct">${rem == null ? '–' : `${rem}<small>%</small>`}</div></div>`;
}
function card(i) {
  let body;
  if (i.status === 'ok') {
    body = i.windows.map((w) => { const rem = 100 - w.used; return `<div class="win t-${tone(rem)}"><div class="row"><span>${w.label}</span><span>남은 ${rem}%</span></div><div class="meter"><div class="fill" style="width:${rem}%"></div></div></div>`; }).join('')
      + `<div class="meta">${until(i.resetsAt)}${i.note ? ` · ${i.note}` : ''} · ${ago(i.checkedAt)}</div>`;
  } else if (i.status === 'stats') {
    body = `<div class="stats"><div><b>${fmtNum(i.stats.tokens)}</b>토큰</div><div><b>${i.stats.sessions}</b>세션</div><div><b>$${i.stats.cost.toFixed(2)}</b>비용</div></div><div class="meta">최근 7일 · 한도(%)는 확인할 수 없어요 · ${ago(i.checkedAt)}</div>`;
  } else {
    body = `<div class="err">확인 불가 — ${i.error || '이유를 알 수 없어요'}<br>도구에 로그인돼 있는지 확인해 주세요 · ${ago(i.checkedAt)}</div>`;
  }
  const left = i.status === 'stats'
    ? `<div class="ringbox" style="display:grid;place-items:center">${logo(i, 30)}</div>`
    : ringSvg(i.status === 'ok' ? i.remaining : null, i.status === 'ok' ? (i.tone || tone(i.remaining)) : 'gray');
  return `<div class="card ${i.status === 'unavailable' ? 'off' : ''}">${left}<div><div class="head">${logo(i)}${i.name}</div>${body}</div></div>`;
}

function renderSettings() {
  const s = state.settings;
  const rows = state.companies.map((c) => {
    const inst = state.installed[c.id];
    const mono = c.logo === 'openai.svg' || c.logo === 'opencode.svg' ? 'mono' : c.logo === 'kimi.svg' ? 'kimi' : '';
    return `<label class="set"><img class="logo ${mono}" src="../../assets/logos/${c.logo}" alt=""><span class="n">${c.name}${inst ? '' : ' <small>(설치 안 됨 · 숨김)</small>'}</span><input type="checkbox" data-id="${c.id}" ${s.enabled[c.id] === false ? '' : 'checked'}></label>`;
  }).join('');
  $('#settings').innerHTML = `<h3>보여 줄 서비스</h3>${rows}<h3>일반</h3><label class="set"><span class="n">로그인할 때 자동 시작</span><input type="checkbox" id="login" ${s.openAtLogin ? 'checked' : ''}></label>`;
  $('#settings').querySelectorAll('input[data-id]').forEach((el) => el.addEventListener('change', () => api.setEnabled(el.dataset.id, el.checked)));
  $('#login').addEventListener('change', (e) => api.setLogin(e.target.checked));
}

function render() {
  if (!state) return;
  document.body.classList.toggle('spin', state.refreshing);
  $('#btn-settings').textContent = view === 'settings' ? '← 돌아가기' : '설정';
  $('#list').hidden = view !== 'list'; $('#settings').hidden = view !== 'settings';
  if (view === 'settings') renderSettings();
  else {
    $('#list').innerHTML = state.items.length ? state.items.map(card).join('')
      : `<div class="empty">${state.refreshing ? '확인하는 중…' : '보여 줄 AI 도구를 찾지 못했어요.<br>Claude·Codex 등을 설치하고 로그인해 주세요.'}</div>`;
  }
  requestAnimationFrame(() => api.resize(document.getElementById('app').getBoundingClientRect().height + 2));
}

$('#btn-refresh').addEventListener('click', () => api.refresh());
$('#btn-settings').addEventListener('click', () => { view = view === 'list' ? 'settings' : 'list'; render(); });
$('#btn-quit').addEventListener('click', () => api.quit());
// 설정 화면에서는 상태가 와도 체크박스를 다시 그리지 않는다(깜빡임 방지)
api.onState((s) => { state = s; if (view === 'list') render(); });
api.state().then((s) => { state = s; render(); });
setInterval(() => { if (view === 'list') render(); }, 60000); // 「리셋까지」「분 전」 갱신
