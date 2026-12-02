// build/icon.svg → build/icon.png(1024) 로 그린다. 실행: npx electron scripts/make-icon.js
// 이어서 npm run icon:convert 가 icns·ico 를 만든다(맥 sips/iconutil 사용).
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, '../build/icon.svg'), 'utf8');
  const w = new BrowserWindow({ width: 1024, height: 1024, useContentSize: true, show: false, transparent: true, frame: false, webPreferences: { zoomFactor: 1 } });
  await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`));
  await new Promise((r) => setTimeout(r, 400));
  const img = (await w.webContents.capturePage()).resize({ width: 1024, height: 1024, quality: 'best' });
  fs.writeFileSync(path.join(__dirname, '../build/icon.png'), img.toPNG());
  app.quit();
});
