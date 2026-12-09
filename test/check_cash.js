/* 校验：起始资金设置是否生效 */
'use strict';
const WebSocket = require('ws');
const E = 'ws://127.0.0.1:3000/ws';

function mk(onState) {
  const ws = new WebSocket(E);
  const c = { ws, state: null };
  ws.on('message', r => {
    const m = JSON.parse(r.toString());
    if (m.t === 'state') { c.state = m; onState && onState(c); }
  });
  return new Promise(r => ws.on('open', () => r(c)));
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  let started = false;
  const A = await mk(c => { if (c.state.game && !started) { started = true; done(c); } });
  A.ws.send(JSON.stringify({ t: 'create', name: '甲' }));
  await sleep(300);
  const code = A.state.room.code;
  A.ws.send(JSON.stringify({ t: 'setting', startingCash: 800 }));
  await sleep(200);
  console.log('设置后 room.startingCash =', A.state.room.startingCash);

  const B = await mk();
  B.ws.send(JSON.stringify({ t: 'join', code, name: '乙' }));
  await sleep(300);
  A.ws.send(JSON.stringify({ t: 'start' }));
  await sleep(500);

  function done(c) {
    const g = c.state.game;
    console.log('开局日志:', g.logs[0].text);
    console.log('玩家资金:', g.players.map(p => p.name + '=$' + p.money).join('  '));
    process.exit(0);
  }
  await sleep(1500);
  console.log('未收到开局状态');
  process.exit(1);
})();