// AI Usage Bar — 메인 프로세스: 수집·트레이·팝업 창을 관리한다.
'use strict';
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, nativeTheme, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { shell } = require('electron');
const { COMPANIES, collectAll, findBin } = require('./collectors');
const { createUpdater } = require('./updater');

const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
const REFRESH_MS = 15 * 60 * 1000; // 15분마다 새로고침
const POPUP_W = 356; // 카드 340 + 그림자 여백
const PROBE = process.argv.includes('--probe-log'); // 시험용: 수집 결과를 로그로

const log = (...a) => console.log('[ai-usage-bar]', ...a);

// ── 설정 저장(사용자 폴더의 settings.json, 바깥으로 보내지 않음) ──
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { enabled: {}, openAtLogin: false, theme: 'glass', autoUpdate: true };
function loadSettings() {
  try { settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { /* 처음 실행 */ }
}
function saveSettings() {
  try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch (e) { log('설정 저장 실패', e.message); }
}

// ── 상태 ──
let items = [];
let lastRefresh = null;
let refreshing = false;
let tray = null, popup = null, painter = null;
let lastHide = 0;
let updater = null;

const installedMap = () => Object.fromEntries(COMPANIES.map((c) => [c.id, Boolean(findBin(c.bin))]));
const publicState = () => ({ version: app.getVersion(), update: updater ? updater.getState() : { status: 'none' }, items, lastRefresh, refreshing, settings, installed: installedMap(), platform: process.platform, companies: COMPANIES.map((c) => ({ id: c.id, name: c.name, logo: c.logo })) });
const broadcast = () => { if (popup && !popup.isDestroyed()) popup.webContents.send('state', publicState()); };

async function refresh() {
  if (refreshing) return;
  refreshing = true; broadcast();
  try {
    items = await collectAll({ enabled: settings.enabled, log: (m) => log(m) });
    lastRefresh = new Date().toISOString();
    if (PROBE) log('RESULT ' + JSON.stringify(items.map((i) => ({ id: i.id, status: i.status, remaining: i.remaining, tight: i.tight, error: i.error, stats: i.stats }))));
  } catch (e) { log('수집 실패', e.message); }
  refreshing = false;
  await updateTray();
  broadcast();
}

// ── 트레이 그림: 숨은 창의 캔버스에서 그려 PNG 로 받는다 ──
const logoCache = {};
function logoSvg(file) {
  if (!logoCache[file]) { try { logoCache[file] = fs.readFileSync(path.join(__dirname, '..', 'assets', 'logos', file), 'utf8'); } catch { logoCache[file] = ''; } }
  return logoCache[file];
}
async function ensurePainter() {
  if (painter && !painter.isDestroyed()) return painter;
  painter = new BrowserWindow({ show: false, width: 400, height: 100, webPreferences: { backgroundThrottling: false, contextIsolation: true } });
  await painter.loadFile(path.join(__dirname, 'renderer', 'paint.html'));
  return painter;
}
async function paint(payload) {
  const w = await ensurePainter();
  const logos = {};
  for (const i of payload.items) logos[i.logo] = logoSvg(i.logo);
  return w.webContents.executeJavaScript(`window.drawTray(${JSON.stringify({ ...payload, logos })})`);
}
async function updateTray() {
  if (!tray) return;
  const dark = nativeTheme.shouldUseDarkColors;
  const shown = items.filter((i) => i.status === 'ok' || i.status === 'unavailable');
  const tip = items.length
    ? items.map((i) => `${i.name}  ${i.status === 'ok' ? `남은 ${i.remaining}%` : i.status === 'stats' ? '한도 없음(통계만)' : '확인 불가'}`).join('\n')
    : 'AI Usage Bar — 확인 중…';
  tray.setToolTip(tip);
  try {
    if (IS_MAC) {
      if (!shown.length) { tray.setImage(nativeImage.createEmpty()); tray.setTitle(items.length ? 'AI' : '…'); return; }
      const r = await paint({ mode: 'bar', dark, scale: 2, items: shown.map((i) => ({ logo: i.logo, mono: i.mono, remaining: i.remaining, tone: i.tone })) });
      tray.setTitle('');
      if (process.env.AIUB_DUMP) fs.writeFileSync(process.env.AIUB_DUMP, Buffer.from(r.url.split(',')[1], 'base64')); // 시험용: 그린 이미지 저장
      tray.setImage(nativeImage.createFromDataURL(r.url).resize({ width: r.width / 2, height: r.height / 2 }));
    } else {
      // 윈도우: 가장 빠듯한 회사 하나의 링+숫자(32px, 작업표시줄 배율에 맞춰 자동 축소)
      const worst = shown.filter((i) => i.status === 'ok').sort((a, b) => a.remaining - b.remaining)[0];
      const r = await paint({ mode: 'icon', dark: true, scale: 1, items: worst ? [{ logo: worst.logo, mono: worst.mono, remaining: worst.remaining, tone: worst.tone }] : [{ logo: '', mono: false, remaining: null, tone: 'gray' }] });
      tray.setImage(nativeImage.createFromDataURL(r.url));
    }
  } catch (e) { log('트레이 그리기 실패', e.message); if (IS_MAC) tray.setTitle(shown.map((i) => (i.remaining == null ? '–' : `${i.remaining}%`)).join(' ')); }
}

// ── 팝업 창 ──
function createPopup() {
  popup = new BrowserWindow({
    width: POPUP_W, height: 200, show: false, frame: false, transparent: true, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, // 그림자는 CSS 로
    ...(IS_MAC ? { vibrancy: settings.theme === 'system' ? 'popover' : 'hud', visualEffectState: 'active' } : {}),
    ...(IS_WIN ? { backgroundMaterial: 'acrylic' } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  popup.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  popup.on('blur', () => { popup.hide(); lastHide = Date.now(); }); // 바깥 클릭 시 닫힘
}
function placePopup() {
  const [w, h] = popup.getSize();
  const tb = tray.getBounds();
  const disp = screen.getDisplayNearestPoint({ x: tb.x, y: tb.y });
  const wa = disp.workArea;
  let x = Math.round(tb.x + tb.width / 2 - w / 2);
  let y;
  if (IS_MAC) y = tb.y + tb.height + 4;
  else {
    // 작업표시줄 위치 감지: workArea 와 화면 전체(bounds)의 차이로 판단
    const b = disp.bounds;
    if (wa.y > b.y) { y = wa.y + 8; }                                    // 위
    else if (wa.x > b.x) { x = wa.x + 8; y = wa.y + wa.height - h - 8; } // 왼쪽
    else if (wa.width < b.width) { x = wa.x + wa.width - w - 8; y = wa.y + wa.height - h - 8; } // 오른쪽
    else y = wa.y + wa.height - h - 8;                                   // 아래(기본)
  }
  x = Math.max(wa.x + 4, Math.min(x, wa.x + wa.width - w - 4));
  popup.setPosition(x, Math.round(y), false);
}
function togglePopup() {
  if (popup.isVisible()) { popup.hide(); return; }
  if (Date.now() - lastHide < 250) return; // 트레이 클릭으로 blur→hide 직후 다시 열리는 것 방지
  placePopup(); popup.show(); popup.focus();
  broadcast();
  if (!lastRefresh || Date.now() - Date.parse(lastRefresh) > 60000) refresh(); // 창 열 때 새로고침
}

// ── IPC ──
ipcMain.handle('state', () => publicState());
ipcMain.handle('refresh', () => { refresh(); });
ipcMain.handle('set-enabled', (_e, id, on) => { settings.enabled[id] = on; saveSettings(); refresh(); });
ipcMain.handle('set-login', (_e, on) => { settings.openAtLogin = on; saveSettings(); app.setLoginItemSettings({ openAtLogin: on }); });
ipcMain.handle('set-theme', (_e, t) => {
  settings.theme = t === 'system' ? 'system' : 'glass'; saveSettings();
  if (IS_MAC) popup.setVibrancy(settings.theme === 'system' ? 'popover' : 'hud');
  broadcast();
});
ipcMain.handle('set-autoupdate', (_e, on) => { settings.autoUpdate = on; saveSettings(); });
ipcMain.handle('check-update', () => updater.check({ manual: true }));
ipcMain.handle('install-update', () => updater.install());
ipcMain.handle('quit', () => app.quit());
ipcMain.on('resize', (_e, h) => {
  if (!popup || popup.isDestroyed()) return;
  const wa = screen.getPrimaryDisplay().workArea;
  popup.setSize(POPUP_W, Math.max(120, Math.min(Math.ceil(h), wa.height - 40)));
  if (popup.isVisible()) placePopup();
});


// ── 개발용 --shot <폴더>: 문서용 스크린샷 자동 저장 ──
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const saveUrl = (dir, name, url) => fs.writeFileSync(path.join(dir, name), Buffer.from(url.split(',')[1], 'base64'));
async function runShots(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const shown = items.filter((i) => i.status === 'ok' || i.status === 'unavailable');
  const barItems = shown.map((i) => ({ logo: i.logo, mono: i.mono, remaining: i.remaining, tone: i.tone }));
  const worst = shown.filter((i) => i.status === 'ok').sort((a, b) => a.remaining - b.remaining)[0];
  const w = await ensurePainter();
  const call = (fn, arg) => w.webContents.executeJavaScript(`window.${fn}(${JSON.stringify(arg)})`);
  const logos = {}; for (const i of barItems) logos[i.logo] = logoSvg(i.logo);
  const icon = await paint({ mode: 'icon', dark: true, scale: 1, items: [worst ? { logo: worst.logo, mono: worst.mono, remaining: worst.remaining, tone: worst.tone } : { logo: '', remaining: null, tone: 'gray' }] });
  saveUrl(dir, 'tray-windows-32.png', icon.url);
  popup.setOpacity(1);
  const grab = async (view) => {
    broadcast();
    await popup.webContents.executeJavaScript(`(document.querySelector('#btn-settings').textContent.includes('돌아가기') === ${view === 'list'}) && document.querySelector('#btn-settings').click()`);
    await sleep(700);
    popup.setPosition(60, 60); popup.showInactive(); await sleep(500);
    return (await popup.webContents.capturePage()).toDataURL();
  };
  let winPopup = null;
  const wall = (url) => call('composeWallpaper', { url });
  // 블랙 유리(기본) 먼저, 이어서 시스템 라이트·다크
  const plans = [['glass', 'glass', 'dark'], ['light', 'system', 'light'], ['dark', 'system', 'dark']];
  for (const [name, theme, os] of plans) {
    settings.theme = theme; nativeTheme.themeSource = os; await sleep(400);
    const list = await grab('list');
    saveUrl(dir, `popup-${name}.png`, await wall(list));
    if (name === 'glass') winPopup = list;
    saveUrl(dir, `settings-${name}.png`, await wall(await grab('settings')));
    if (name !== 'glass') {
      const bar = await paint({ mode: 'bar', dark: os === 'dark', scale: 2, items: barItems });
      saveUrl(dir, `menubar-${os}.png`, await call('composeMenubar', { barUrl: bar.url, dark: os === 'dark', barW: bar.width, barH: bar.height }));
    }
  }
  saveUrl(dir, 'windows-example.png', await call('composeWindows', { popupUrl: winPopup, iconUrl: icon.url }));
  log('스크린샷 저장 완료', dir);
  app.quit();
}

// ── 시작 ──
// --shot 은 설치된 앱과 겹치지 않게 별도 사용자 폴더를 쓴다(단일 실행 잠금 회피)
if (process.env.AIUB_USERDATA) app.setPath('userData', process.env.AIUB_USERDATA); // 시험용
if (process.argv.includes('--shot')) app.setPath('userData', path.join(require('node:os').tmpdir(), 'aiub-shot'));
if (!app.requestSingleInstanceLock()) app.quit();
if (IS_MAC) app.dock?.hide();
app.on('window-all-closed', (e) => e.preventDefault()); // 트레이 앱이라 창이 닫혀도 계속 실행

app.whenReady().then(async () => {
  loadSettings();
  app.setLoginItemSettings({ openAtLogin: Boolean(settings.openAtLogin) });
  tray = new Tray(nativeImage.createEmpty());
  if (IS_MAC) tray.setTitle('…');
  tray.setToolTip('AI Usage Bar — 확인 중…');
  tray.on('click', togglePopup);
  tray.on('right-click', () => tray.popUpContextMenu(Menu.buildFromTemplate([
    { label: '새로고침', click: () => refresh() }, { type: 'separator' }, { label: '종료', click: () => app.quit() },
  ])));
  nativeTheme.on('updated', () => updateTray()); // 다크/라이트 바뀌면 다시 그림
  createPopup();
  updater = createUpdater({ app, shell, getSettings: () => settings, onChange: (st) => { broadcast(); if (process.env.AIUB_UPDATE_AUTOINSTALL && st.status === 'ready') updater.install(); /* 시험용 */ }, log });
  const si = process.argv.indexOf('--shot');
  refresh().then(() => { if (si > 0) runShots(path.resolve(process.argv[si + 1])).catch((e) => { log('스크린샷 실패', e.message); app.quit(); }); });
  setInterval(refresh, REFRESH_MS);
  if (si < 0) updater.start(); // 시작 1분 뒤 + 6시간마다 업데이트 확인
  if (process.argv.includes('--exit-after')) setTimeout(() => app.quit(), Number(process.argv[process.argv.indexOf('--exit-after') + 1]) * 1000 || 30000);
});
