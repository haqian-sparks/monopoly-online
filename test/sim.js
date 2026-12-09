/* 自动对战测试：模拟 N 个玩家把一整局打到结束，检查服务端是否报错/卡死 */
'use strict';
const WebSocket = require('ws');

const N = Number(process.argv[2] || 4);
const MAX_STEPS = Number(process.argv[3] || 8000);
const PORT = process.env.PORT || 3000;

let roomCode = null;
const clients = [];
let steps = 0;
let finished = false;
let lastSig = '';
let sameSig = 0;

function mkClient(index, isHost) {
  return new Promise(resolve => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    const c = { index, ws, id: null, name: 'BOT' + index, game: null, lastAct: '' };
    clients.push(c);

    ws.on('message', raw => {
      const m = JSON.parse(raw.toString());
      if (m.t === 'board') return;
      if (m.t === 'joined') {
        c.id = m.you;
        roomCode = m.code;
        resolve();
        if (isHost) setTimeout(() => ws.send(JSON.stringify({ t: 'start' })), 400);
        return;
      }
      if (m.t === 'err') {
        console.log(`  [err] ${c.name} <${c.lastAct}>: ${m.msg}`);
        return;
      }
      if (m.t === 'state') {
        c.game = m.game;
        schedule();
      }
    });

    ws.on('open', () => {
      ws.send(JSON.stringify({ t: isHost ? 'create' : 'join', code: roomCode, name: c.name }));
    });
    ws.on('error', e => console.log('ws error', e.message));
  });
}

function act(c, a) {
  c.lastAct = a.type + (a.tile !== undefined ? '#' + a.tile : '') + (a.amount !== undefined ? '$' + a.amount : '');
  lastActionAt = Date.now();
  c.ws.send(JSON.stringify({ t: 'act', a }));
}

let timer = null;
let lastActionAt = 0;
function schedule() {
  if (timer) return;
  timer = setTimeout(tick, 15);
}

// 看门狗：长时间没有任何进展时继续推进，便于暴露卡死
setInterval(() => {
  if (!finished && !timer && Date.now() - lastActionAt > 600) tick();
}, 300);

function myProps(g, pid, filter) {
  return Object.keys(g.owner).map(Number).filter(i => g.owner[i] === pid && (!filter || filter(i)));
}

function tick() {
  timer = null;
  if (finished) return;

  const host = clients[0];
  const g = (clients.find(x => x.game && x.game.stage !== 'ended') || clients.find(x => x.game) || {}).game;
  if (!g) {
    if (Date.now() - startAt > 20000) return endGame(null, '游戏未能开始');
    schedule();
    return;
  }
  if (g.stage === 'ended') return endGame(g);

  const sig = [g.stage, g.turnId, g.pendingTile, g.debt && g.debt.playerId,
    g.auction && (g.auction.turn + ':' + g.auction.bid), (g.logs[g.logs.length - 1] || {}).i].join('|');
  if (sig === lastSig) sameSig++; else { sameSig = 0; lastSig = sig; }
  if (sameSig > 40) return endGame(g, `卡在状态 ${g.stage}（连续 ${sameSig} 次无变化）`);

  steps++;
  if (steps % 100 === 0) console.log(`  … 第 ${steps} 步，回合 ${g.turnCount}，阶段 ${g.stage}`);
  if (steps > MAX_STEPS) return endGame(g, '超过最大步数');

  // ① 债务
  if (g.debt) {
    const p = g.players.find(x => x.id === g.debt.playerId);
    const cc = clients.find(x => x.id === g.debt.playerId);
    if (!cc) return endGame(g, '债务玩家无连接');
    if (p.money >= g.debt.amount) return act(cc, { type: 'payDebt' });
    // 只能拆同组里房屋最多的一处
    const withHouses = myProps(g, p.id, i => (g.houses[i] || 0) > 0);
    let house;
    for (const i of withHouses) {
      const t = BOARD[i];
      const grp = BOARD.filter(x => x.type === 'prop' && x.group === t.group).map(x => x.i);
      const maxH = Math.max(...grp.map(x => g.houses[x] || 0));
      if ((g.houses[i] || 0) === maxH) { house = i; break; }
    }
    const free = myProps(g, p.id, i => !(g.houses[i] > 0) && !g.mortgaged[i])[0];
    if (house !== undefined) return act(cc, { type: 'sellHouse', tile: house });
    if (free !== undefined) return act(cc, { type: 'mortgage', tile: free });
    return act(cc, { type: 'bankrupt' });
  }

  // ③ 待处理交易
  if (g.trade && g.trade.to) {
    const tc = clients.find(x => x.id === g.trade.to);
    if (tc) {
      if (Math.random() < 0.5) return act(tc, { type: 'acceptTrade' });
      return act(tc, { type: 'declineTrade' });
    }
  }

  // ② 拍卖
  if (g.stage === 'awaitAuction' && g.auction) {
    const a = g.auction;
    const pid = a.active[a.turn];
    const cc = clients.find(x => x.id === pid);
    if (!cc) return endGame(g, '拍卖玩家无连接');
    const p = g.players.find(x => x.id === pid);
    if (p.money > a.bid + 40 && Math.random() < 0.55) {
      return act(cc, { type: 'bid', amount: Math.min(p.money, a.bid + 10 + Math.floor(Math.random() * 60)) });
    }
    return act(cc, { type: 'passBid' });
  }

  const cur = clients.find(x => x.id === g.turnId);
  if (!cur) return endGame(g, '当前玩家无连接（可能已破产）');
  const me = g.players.find(x => x.id === g.turnId);
  if (!me || !me.alive) return endGame(g, '当前玩家已出局');

  if (g.stage === 'awaitRoll') return act(cur, { type: 'roll' });

  if (g.stage === 'awaitBuy' && g.pendingTile != null) {
    const t = BOARD[g.pendingTile];
    if (me.money >= t.price && (me.money > 500 || Math.random() < 0.7)) return act(cur, { type: 'buy' });
    return act(cur, { type: 'auction' });
  }

  if (g.stage === 'awaitEnd') {
    // 偶尔发一笔交易
    if (Math.random() < 0.06 && !g.trade) {
      const others = g.players.filter(p => p.alive && p.id !== me.id);
      const other = others[Math.floor(Math.random() * others.length)];
      const want = Object.keys(g.owner).map(Number).filter(i => g.owner[i] === other.id && !(g.houses[i] > 0));
      if (want.length && me.money > 200) {
        return act(cur, {
          type: 'offerTrade', target: other.id,
          giveMoney: Math.min(me.money, 150), giveProps: [], wantMoney: 0,
          wantProps: [want[Math.floor(Math.random() * want.length)]]
        });
      }
    }
    if (Math.random() < 0.25) {
      const cand = findBuildable(g, me);
      if (cand !== undefined) return act(cur, { type: 'build', tile: cand });
    }
    return act(cur, { type: 'endTurn' });
  }

  // 其他未知状态
  return act(cur, { type: 'endTurn' });
}

let BOARD = [];
function boardOf() { return BOARD; }

function findBuildable(g, me) {
  const props = myProps(g, me.id);
  const groups = {};
  props.forEach(i => {
    const t = BOARD[i];
    if (!t || t.type !== 'prop') return;
    (groups[t.group] = groups[t.group] || []).push(i);
  });
  for (const grp of Object.keys(groups)) {
    const list = groups[grp];
    const all = BOARD.filter(x => x.type === 'prop' && x.group === grp).map(x => x.i);
    if (list.length !== all.length) continue;
    const hs = all.map(i => g.houses[i] || 0);
    const min = Math.min(...hs);
    if (min >= 5) continue;
    if (all.some(i => g.mortgaged[i])) continue;
    const idx = all[hs.indexOf(min)];
    if (me.money >= BOARD[idx].houseCost) return idx;
  }
  return undefined;
}

function endGame(g, reason) {
  if (finished) return;
  finished = true;
  if (reason) {
    console.log('❌ 测试失败：' + reason);
    if (g) {
      console.log('   stage=' + g.stage + ' turn=' + (g.players.find(p => p.id === g.turnId) || {}).name);
      console.log('   debt=' + JSON.stringify(g.debt));
      console.log('   auction=' + JSON.stringify(g.auction));
      console.log('   最近日志：');
      g.logs.slice(-8).forEach(l => console.log('     · ' + l.text));
    }
    process.exit(1);
  }
  const w = g.players.find(p => p.id === g.winner);
  console.log('✅ 对局正常结束');
  console.log('   操作步数：' + steps + '  回合数：' + g.turnCount);
  console.log('   胜者：' + (w ? w.name : '无') + '  存活：' + g.players.filter(p => p.alive).length);
  console.log('   最近日志：');
  g.logs.slice(-6).forEach(l => console.log('     · ' + l.text));
  process.exit(0);
}

const startAt = Date.now();

(async () => {
  // 先拿棋盘
  BOARD = await new Promise(resolve => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.on('message', raw => {
      const m = JSON.parse(raw.toString());
      if (m.t === 'board') { resolve(m.board); ws.close(); }
    });
  });

  console.log(`启动 ${N} 个机器人…`);
  await mkClient(0, true);
  for (let i = 1; i < N; i++) {
    await new Promise(r => setTimeout(r, 100));
    await mkClient(i, false);
  }
  console.log('房间 ' + roomCode + ' 已创建，等待开局…');
  setTimeout(() => { if (!finished) endGame(clients.find(c => c.game) ? clients.find(c => c.game).game : null, '整体超时 90s'); }, 90000);
})();