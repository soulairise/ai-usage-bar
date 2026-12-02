// 트레이 이미지 그리기(숨은 창). 회사마다 「로고 링 + %」를 가로로 나란히 한 장에 그린다.
const COLORS = { blue: '#3b82f6', green: '#22c55e', yellow: '#eab308', red: '#ef4444', gray: '#9ca3af' };

function loadLogo(svg, mono, color) {
  if (!svg) return Promise.resolve(null);
  // 1em 크기를 큰 픽셀로 바꿔 선명하게, 단색 로고는 글자색으로 칠한다
  let s = svg.replace(/height="1em"/, 'height="96"').replace(/width="1em"/, 'width="96"');
  if (mono) s = s.replace(/currentColor/g, color);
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
