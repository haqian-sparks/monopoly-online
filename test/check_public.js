/* 校验公网 WebSocket 是否可用 */
'use strict';
const WebSocket = require('ws');
const url = process.argv[2];
const ws = new WebSocket(url);
const timer = setTimeout(() => { console.log('❌ 10 秒未收到 board'); process.exit(1); }, 10000);
ws.on('open', () => ws.send(JSON.stringify({ t: 'create', name: '公网测试' })));
ws.on('message', raw => {
  const m = JSON.parse(raw.toString());
  if (m.t === 'board') { console.log('✅ 收到棋盘 ' + m.board.length + ' 格'); return; }
  if (m.t === 'joined') { console.log('✅ 建房成功，房号 ' + m.code); clearTimeout(timer); process.exit(0); }
});
ws.on('error', e => { console.log('❌ ' + e.message); process.exit(1); });