// Electron 없이 수집기만 돌려 결과를 JSON 으로 찍는다: npm run probe
'use strict';
const { collectAll } = require('../src/collectors');
collectAll({ log: (m) => console.error('[probe]', m) }).then((items) => {
  console.log(JSON.stringify(items, null, 2));
  process.exit(0);
});
