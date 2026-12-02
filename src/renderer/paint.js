// 트레이 이미지 그리기(숨은 창). 회사마다 「로고 링 + %」를 가로로 나란히 한 장에 그린다.
const COLORS = { blue: '#3b82f6', green: '#22c55e', yellow: '#eab308', red: '#ef4444', gray: '#9ca3af' };

function loadLogo(svg, mono, color) {
  if (!svg) return Promise.resolve(null);
  // 1em 크기를 큰 픽셀로 바꿔 선명하게, 단색 로고는 글자색으로 칠한다
  let s = svg.replace(/height="1em"/, 'height="96"').replace(/width="1em"/, 'width="96"');
  s = s.replace(/currentColor/g, color); // 단색 로고·키미의 K 는 글자색으로 칠함
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
  });
}

function ring(ctx, cx, cy, r, lw, frac, color, track) {
  ctx.lineCap = 'round'; ctx.lineWidth = lw;
  ctx.strokeStyle = track; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  if (frac > 0) { ctx.strokeStyle = color; ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, frac)); ctx.stroke(); }
}

window.drawTray = async function ({ mode, dark, scale, items, logos }) {
  const fg = dark ? '#ffffff' : '#111111';
  const track = dark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.18)';
  const c = document.getElementById('c');
  const imgs = await Promise.all(items.map((i) => loadLogo(logos[i.logo], i.mono, fg)));

  if (mode === 'icon') { // 윈도우 트레이: 정사각 32px, 링 + 숫자
    const S = 32 * scale; c.width = S; c.height = S;
    const ctx = c.getContext('2d');
    const it = items[0], col = COLORS[it.tone] || COLORS.gray;
    ring(ctx, S / 2, S / 2, S * 0.4, S * 0.13, (it.remaining ?? 0) / 100, col, track);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const t = it.remaining == null ? '–' : String(it.remaining);
    ctx.font = `700 ${S * (t.length > 2 ? 0.30 : 0.38)}px "Segoe UI", sans-serif`;
    ctx.fillText(t, S / 2, S / 2 + S * 0.02);
    return { url: c.toDataURL('image/png'), width: c.width, height: c.height };
  }

  // 맥 메뉴 막대: 높이 18pt
  const H = 18 * scale, D = 14 * scale, gap = 9 * scale, pad = 2 * scale;
  const font = `600 ${11.5 * scale}px -apple-system, "SF Pro Text", sans-serif`;
  const m = document.createElement('canvas').getContext('2d'); m.font = font;
  const texts = items.map((i) => (i.remaining == null ? '–' : `${i.remaining}%`));
  const widths = texts.map((t) => m.measureText(t).width);
  const total = items.reduce((a, _, k) => a + D + 4 * scale + widths[k], 0) + gap * (items.length - 1) + pad * 2;
  c.width = Math.ceil(total); c.height = H;
  const ctx = c.getContext('2d'); ctx.font = font; ctx.textBaseline = 'middle';
  let x = pad;
  items.forEach((it, k) => {
    const col = COLORS[it.tone] || COLORS.gray, cx = x + D / 2, cy = H / 2;
    ring(ctx, cx, cy, D / 2 - 1.1 * scale, 1.8 * scale, (it.remaining ?? 0) / 100, col, track);
    if (imgs[k]) { const s = D * 0.5; ctx.drawImage(imgs[k], cx - s / 2, cy - s / 2, s, s); }
    ctx.fillStyle = fg; ctx.textAlign = 'left';
    ctx.fillText(texts[k], x + D + 4 * scale, cy + 0.5 * scale);
    x += D + 4 * scale + widths[k] + gap;
  });
  return { url: c.toDataURL('image/png'), width: c.width, height: c.height };
};

// ── 문서용 합성 그림(개발용 --shot 에서만 사용) ──
const loadImg = (url) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = url; });
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

// 맥 메뉴 막대 느낌: 배경 사진 위 반투명 막대 + 오른쪽 시계, 트레이 그림
window.composeMenubar = async function ({ barUrl, dark, barW, barH }) {
  const S = 2, W = 780, H = 28;
  const c = document.createElement('canvas'); c.width = W * S; c.height = H * S;
  const ctx = c.getContext('2d'); ctx.scale(S, S);
  const g = ctx.createLinearGradient(0, 0, W, 0);
  if (dark) { g.addColorStop(0, '#2b3350'); g.addColorStop(1, '#4a3b63'); } else { g.addColorStop(0, '#cfd9ee'); g.addColorStop(1, '#e6d6ea'); }
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = dark ? 'rgba(20,20,24,.55)' : 'rgba(255,255,255,.55)'; ctx.fillRect(0, 0, W, H);
  const fg = dark ? '#fff' : '#111';
  ctx.fillStyle = fg; ctx.font = '600 13px -apple-system, sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText('', 14, 14);
  ctx.beginPath(); ctx.arc(20, 14, 5, 0, Math.PI * 2); ctx.fill(); // 사과 자리 점
  ctx.font = '600 13px -apple-system, sans-serif'; ctx.fillText('Finder', 38, 14);
  ctx.font = '13px -apple-system, sans-serif'; ['파일', '편집', '보기'].forEach((t, k) => ctx.fillText(t, 90 + k * 36, 14));
  const clock = '12월 2일 (화)  오후 4:12';
  ctx.textAlign = 'right'; ctx.fillText(clock, W - 12, 14);
  const cw = ctx.measureText(clock).width;
  // 가짜 상태 아이콘 두 개
  ctx.globalAlpha = .7; rr(ctx, W - 12 - cw - 36, 9, 14, 10, 3); ctx.fill(); ctx.beginPath(); ctx.arc(W - 12 - cw - 54, 14, 5, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  const img = await loadImg(barUrl);
  const iw = barW / 2, ih = barH / 2;
  ctx.drawImage(img, W - 12 - cw - 66 - iw, (H - ih) / 2, iw, ih);
  return c.toDataURL('image/png');
};

// 윈도우 화면 예시: 바탕 + 작업표시줄 + 트레이 아이콘 + 팝업
window.composeWindows = async function ({ popupUrl, iconUrl }) {
  const pop = await loadImg(popupUrl), ico = await loadImg(iconUrl);
  const S = 2, pw = pop.width / S, ph = pop.height / S;
  const W = 640, H = Math.max(ph + 90, 460), TB = 44;
  const c = document.createElement('canvas'); c.width = W * S; c.height = H * S;
  const ctx = c.getContext('2d'); ctx.scale(S, S);
  const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#1e3a8a'); g.addColorStop(.6, '#3b82c4'); g.addColorStop(1, '#7dd3fc');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(32,32,36,.92)'; ctx.fillRect(0, H - TB, W, TB);
  ctx.fillStyle = '#4cc2ff'; [0, 1].forEach((a) => [0, 1].forEach((b) => ctx.fillRect(W / 2 - 18 + a * 10, H - TB + 12 + b * 10, 9, 9))); // 시작 단추
  ctx.fillStyle = '#fff'; ctx.font = '12px "Segoe UI", sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.fillText('오후 4:12', W - 14, H - TB + 15); ctx.fillText('2026-12-02', W - 14, H - TB + 31);
  const ix = W - 130; ctx.globalAlpha = .6; ctx.beginPath(); ctx.arc(ix - 40, H - TB / 2, 5, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  ctx.drawImage(ico, ix - 14, H - TB / 2 - 11, 22, 22);
  ctx.drawImage(pop, W - pw - 12, H - TB - ph - 8, pw, ph);
  ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.font = '600 13px "Malgun Gothic", sans-serif';
  rr(ctx, 14, 14, 112, 26, 13); ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fill();
  ctx.fillStyle = '#fff'; ctx.fillText('윈도우 화면 예시', 26, 28);
  return c.toDataURL('image/png');
};

// 문서용: 팝업 캡처를 배경 그림 위에 올려 유리 느낌이 보이게 한다
window.composeWallpaper = async function ({ url }) {
  const img = await loadImg(url), S = 2, pad = 28;
  const w = img.width / S, h = img.height / S;
  const c = document.createElement('canvas'); c.width = (w + pad * 2) * S; c.height = (h + pad * 2) * S;
  const ctx = c.getContext('2d'); ctx.scale(S, S);
  const W = w + pad * 2, H = h + pad * 2;
  const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#3a2a6b'); g.addColorStop(.5, '#1f4e8c'); g.addColorStop(1, '#0f8b8d');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  [[.2, .25, 160, 'rgba(255,120,180,.55)'], [.85, .5, 190, 'rgba(255,190,90,.4)'], [.3, .85, 170, 'rgba(90,220,255,.45)']].forEach(([x, y, r, col]) => {
    const rg = ctx.createRadialGradient(W * x, H * y, 0, W * x, H * y, r); rg.addColorStop(0, col); rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  });
  ctx.drawImage(img, pad, pad, w, h);
  return c.toDataURL('image/png');
};
