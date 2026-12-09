/* 陪练机器人：加入指定房间并自动出牌，用于界面联调
   用法：node test/joinbots.js ABCD 3 */
'use strict';
const WebSocket = require('ws');

const RAW = (process.argv[2] || '').toUpperCase();
const CREATE = RAW === 'NEW';
let CODE = CREATE ? '' : RAW;
const N = Number(process.argv[3] || 3);
const PORT = process.env.PORT || 3000;

if (!CODE && !CREATE) { console.log('用法: node test/joinbots.js 房间号 数量   或   node test/joinbots.js new 数量'); process.exit(1); }

let BOARD = [];
const clients = [];
let timer = null;
let lastActionAt = 0;

function boardReady() {
  return new Promise(resolve => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.on('message', raw => {
      const m = JSON.parse(raw.toString());
      if (m.t === 'board') { resolve(m.board); ws.close(); }
    });
  });
}

function act(c, a) {
  lastActionAt = Date.now();
  c.ws.send(JSON.stringify({ t: 'act', a }));
}

function tick() {
  timer = null;
  const g = (clients.find(x => x.game) || {}).game;
  if (!g || g.stage === 'ended') return;

  if (g.debt) {
    const p = g.players.find(x => x.id === g.debt.playerId);
    const cc = clients.find(x => x.id === g.debt.playerId);
    if (!cc) return;
    if (p.money >= g.debt.amount) return act(cc, { type: 'payDebt' });
    const owned = Object.keys(g.owner).map(Number).filter(i => g.owner[i] === p.id);
    const withH = owned.filter(i => (g.houses[i] || 0) > 0);
    let target;
    for (const i of withH) {
      const grp = BOARD.filter(x => x.type === 'prop' && x.group === BOARD[i].group).map(x => x.i);
      if ((g.houses[i] || 0) === Math.max(...grp.map(x => g.houses[x] || 0))) { target = i; break; }
    }
    if (target !== undefined) return act(cc, { type: 'sellHouse', tile: target });
    const free = owned.find(i => !(g.houses[i] > 0) && !g.mortgaged[i]);
    if (free !== undefined) return act(cc, { type: 'mortgage', tile: free });
    return act(cc, { type: 'bankrupt' });
  }

  if (g.stage === 'awaitAuction' && g.auction) {
    const a = g.auction;
    const pid = a.active[a.turn];
    const cc = clients.find(x => x.id === pid);
    if (!cc) return;
    const p = g.players.find(x => x.id === pid);
    if (p.money > a.bid + 60 && a.bid < BOARD[a.tile].price) return act(cc, { type: 'bid', amount: a.bid + 10 });
    return act(cc, { type: 'passBid' });
  }

  const cur = clients.find(x => x.id === g.turnId);
  if (!cur) return;
  const me = g.players.find(x => x.id === g.turnId);
  if (g.stage === 'awaitRoll') return act(cur, { type: 'roll' });
  if (g.stage === 'awaitBuy' && g.pendingTile != null) {
    const t = BOARD[g.pendingTile];
    if (me.money >= t.price) return act(cur, { type: 'buy' });
    return act(cur, { type: 'auction' });
  }
  if (g.stage === 'awaitEnd') return act(cur, { type: 'endTurn' });
}

function schedule() {
  if (timer) return;
  timer = setTimeout(tick, 400);
}

setInterval(() => {
  if (!timer && Date.now() - lastActionAt > 700) tick();
}, 500);

(async () => {
  BOARD = await boardReady();
  for (let i = 0; i < N; i++) {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    const c = { ws, id: null, game: null };
    clients.push(c);
    ws.on('message', raw => {
      const m = JSON.parse(raw.toString());
      if (m.t === 'joined') { c.id = m.you; CODE = m.code; console.log('机器人已加入:', m.code); }
      if (m.t === 'state') { c.game = m.game; if (m.game) schedule(); }
      if (m.t === 'err' && /内部/.test(m.msg)) console.log('服务器错误:', m.msg);
    });
    await new Promise(r => setTimeout(r, 150));
    if (i === 0 && CREATE) {
      ws.send(JSON.stringify({ t: 'create', name: '机器人1' }));
      await new Promise(r => setTimeout(r, 300));
    } else {
      ws.send(JSON.stringify({ t: 'join', code: CODE, name: '机器人' + (i + 1) }));
    }
  }
  if (CREATE) {
    await new Promise(r => setTimeout(r, 500));
    clients[0].ws.send(JSON.stringify({ t: 'start' }));
    console.log('已创建房间并开局，观战地址见上');
  }
  console.log('陪练机器人已就位');
})();