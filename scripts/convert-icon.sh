#!/bin/sh
# build/icon.png → build/icon.icns (맥 sips·iconutil) 와 build/icon.ico (png-to-ico)
set -e
cd "$(dirname "$0")/.."
SET=build/icon.iconset
mkdir -p "$SET"
for s in 16 32 128 256 512; do
  sips -z $s $s build/icon.png --out "$SET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) build/icon.png --out "$SET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$SET" -o build/icon.icns
node -e "const p=require('png-to-ico');(p.default||p)('build/icon.png').then(b=>require('fs').writeFileSync('build/icon.ico',b))"
rm -r "$SET"
