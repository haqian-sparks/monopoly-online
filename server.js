'use strict';

/**
 * 大富翁 · 多人联机版
 * 服务端：静态资源 + WebSocket 房间 + 权威游戏逻辑
 * 启动：node server.js   或   npm start
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_PLAYERS = 6;

/* ============================ 棋盘数据 ============================ */

const P = (i, name, group, price, houseCost, rent) => ({ i, name, type: 'prop', group, price, houseCost, rent });
const R = (i, name) => ({ i, name, type: 'rail', price: 200 });
const U = (i, name) => ({ i, name, type: 'util', price: 150 });

const BOARD = [
  { i: 0, name: '起点', type: 'go' },
  P(1, '台北', 'brown', 60, 50, [2, 10, 30, 90, 160, 250]),
  { i: 2, name: '命运', type: 'chest' },
  P(3, '高雄', 'brown', 60, 50, [4, 20, 60, 180, 320, 450]),
  { i: 4, name: '所得税', type: 'tax', amount: 200 },
  R(5, '京沪高铁'),
  P(6, '香港', 'lightblue', 100, 50, [6, 30, 90, 270, 400, 550]),
  { i: 7, name: '机会', type: 'chance' },
  P(8, '澳门', 'lightblue', 100, 50, [6, 30, 90, 270, 400, 550]),
  P(9, '丽江', 'lightblue', 120, 50, [8, 40, 100, 300, 450, 600]),
  { i: 10, name: '监狱', type: 'jail' },
  P(11, '成都', 'pink', 140, 100, [10, 50, 150, 450, 625, 750]),
  U(12, '电力公司'),
  P(13, '重庆', 'pink', 140, 100, [10, 50, 150, 450, 625, 750]),
  P(14, '西安', 'pink', 160, 100, [12, 60, 180, 500, 700, 900]),
  R(15, '京广铁路'),
  P(16, '长沙', 'orange', 180, 100, [14, 70, 200, 550, 750, 950]),
  { i: 17, name: '命运', type: 'chest' },
  P(18, '武汉', 'orange', 180, 100, [14, 70, 200, 550, 750, 950]),
  P(19, '南京', 'orange', 200, 100, [16, 80, 220, 600, 800, 1000]),
  { i: 20, name: '免费停车', type: 'parking' },
  P(21, '苏州', 'red', 220, 150, [18, 90, 250, 700, 875, 1050]),
  { i: 22, name: '机会', type: 'chance' },
  P(23, '杭州', 'red', 220, 150, [18, 90, 250, 700, 875, 1050]),
  P(24, '上海', 'red', 240, 150, [20, 100, 300, 750, 925, 1100]),
  R(25, '沪昆高铁'),
  P(26, '青岛', 'yellow', 260, 150, [22, 110, 330, 800, 975, 1150]),
  P(27, '大连', 'yellow', 260, 150, [22, 110, 330, 800, 975, 1150]),
  U(28, '自来水厂'),
  P(29, '天津', 'yellow', 280, 150, [24, 120, 360, 850, 1025, 1200]),
  { i: 30, name: '入狱', type: 'gotojail' },
  P(31, '广州', 'green', 300, 200, [26, 130, 390, 900, 1100, 1275]),
  P(32, '深圳', 'green', 300, 200, [26, 130, 390, 900, 1100, 1275]),
  { i: 33, name: '命运', type: 'chest' },
  P(34, '厦门', 'green', 320, 200, [28, 150, 450, 1000, 1200, 1400]),
  R(35, '京哈铁路'),
  { i: 36, name: '机会', type: 'chance' },
  P(37, '北京', 'darkblue', 350, 200, [35, 175, 500, 1100, 1300, 1500]),
  { i: 38, name: '奢侈税', type: 'tax', amount: 100 },
  P(39, '陆家嘴', 'darkblue', 400, 200, [50, 200, 600, 1400, 1700, 2000])
];

const GROUP_TILES = {};
BOARD.forEach(t => {
  if (t.type === 'prop') (GROUP_TILES[t.group] = GROUP_TILES[t.group] || []).push(t.i);
});

/* ============================ 卡片 ============================ */

const CARDS = {
  chance: [
    { text: '前进到「起点」，领取 $200', act: 'goto', to: 0 },
    { text: '前进到「北京」，途中经过起点可领 $200', act: 'goto', to: 37 },
    { text: '前进到「成都」，途中经过起点可领 $200', act: 'goto', to: 11 },
    { text: '前进到「上海」，途中经过起点可领 $200', act: 'goto', to: 24 },
    { text: '前进到「苏州」，途中经过起点可领 $200', act: 'goto', to: 21 },
    { text: '前进到最近的铁路，若已被他人占有需付双倍租金', act: 'nearestRail' },
    { text: '前进到最近的水电公司，若已被他人占有需付骰子点数 ×10', act: 'nearestUtil' },
    { text: '银行支付股息，收 $50', act: 'money', amount: 50 },
    { text: '获得一张「出狱许可证」', act: 'jailcard' },
    { text: '后退三格', act: 'back', n: 3 },
    { text: '违规停车，直接进监狱', act: 'jail' },
    { text: '房屋大修：每栋房屋 $25，每座旅馆 $100', act: 'repair', house: 25, hotel: 100 },
    { text: '超速罚款 $15', act: 'money', amount: -15 },
    { text: '当选商会会长，向每位玩家收取 $50', act: 'collectAll', amount: 50 },
    { text: '宴请全体玩家，向每人支付 $50', act: 'payAll', amount: 50 }
  ],
  chest: [
    { text: '前进到「起点」，领取 $200', act: 'goto', to: 0 },
    { text: '银行结算失误，收 $200', act: 'money', amount: 200 },
    { text: '支付医药费 $50', act: 'money', amount: -50 },
    { text: '卖出股票获利 $50', act: 'money', amount: 50 },
    { text: '获得一张「出狱许可证」', act: 'jailcard' },
    { text: '涉税违规，直接进监狱', act: 'jail' },
    { text: '假期基金到期，收 $100', act: 'money', amount: 100 },
    { text: '年度退税，收 $20', act: 'money', amount: 20 },
    { text: '今天是你生日，每位玩家送你 $10', act: 'collectAll', amount: 10 },
    { text: '人寿保险到期，收 $100', act: 'money', amount: 100 },
    { text: '住院治疗，支付 $100', act: 'money', amount: -100 },
    { text: '子女学费，支付 $50', act: 'money', amount: -50 },
    { text: '咨询服务费 $25', act: 'money', amount: -25 },
    { text: '街道翻修：每栋房屋 $40，每座旅馆 $115', act: 'repair', house: 40, hotel: 115 },
    { text: '继承遗产，收 $150', act: 'money', amount: 150 }
  ]
};

const COLORS = ['#e4572e', '#2e86de', '#27ae60', '#e0a800', '#8e44ad', '#00b8a9'];

/* ============================ 游戏逻辑 ============================ */

class Game {
  constructor(room) {
    this.room = room;
    this.startingCash = room.startingCash || 1000;
    this.players = room.players.map((p, i) => ({
      id: p.id, name: p.name, color: COLORS[i % COLORS.length], index: i,
      money: this.startingCash, pos: 0, jail: false, jailTurns: 0, jailCards: 0,
      alive: true, bankrupt: false, doubleCount: 0, rolledDoubles: false, hasRolled: false
    }));
    this.owner = {};
    this.houses = {};
    this.mortgaged = {};
    this.turnIdx = 0;
    this.stage = 'awaitRoll';
    this.dice = [1, 1];
    this.debt = null;
    this.debtThen = null;
    this.pendingTile = null;
    this.auction = null;
    this.trade = null;
    this.lastCard = null;
    this.winner = null;
    this.turnCount = 1;
    this.logs = [];
    this.log(`游戏开始，每位玩家初始资金 $${this.startingCash}`, 'good');
    this.log(`${this.cur().name} 先手`, 'turn');
  }

  /* ---------- 基础工具 ---------- */
  cur() { return this.players[this.turnIdx]; }
  byId(id) { return this.players.find(p => p.id === id) || null; }
  alive() { return this.players.filter(p => p.alive); }
  tile(i) { return BOARD[i]; }

  log(text, type = 'info') {
    const last = this.logs[this.logs.length - 1];
    this.logs.push({ i: last ? last.i + 1 : 1, text, type });
    if (this.logs.length > 300) this.logs.shift();
  }

  netWorth(p) {
    let v = p.money;
    for (const idx of Object.keys(this.owner)) {
      if (this.owner[idx] !== p.id) continue;
      const t = BOARD[idx];
      v += this.mortgaged[idx] ? Math.floor(t.price / 2) : t.price;
      v += (this.houses[idx] || 0) * (t.houseCost || 0);
    }
    return v;
  }

  ownedTiles(p) {
    return Object.keys(this.owner).filter(k => this.owner[k] === p.id).map(Number);
  }

  groupCount(group) { return GROUP_TILES[group].length; }
  ownsGroup(p, group) {
    return GROUP_TILES[group].every(i => this.owner[i] === p.id);
  }

  /* ---------- 状态序列化 ---------- */
  toJSON() {
    return {
      players: this.players.map(p => ({
        id: p.id, name: p.name, color: p.color, index: p.index,
        money: p.money, pos: p.pos, jail: p.jail, jailTurns: p.jailTurns,
        jailCards: p.jailCards, alive: p.alive, bankrupt: p.bankrupt,
        hasRolled: p.hasRolled, rolledDoubles: p.rolledDoubles,
        netWorth: p.alive ? this.netWorth(p) : 0
      })),
      owner: this.owner,
      houses: this.houses,
      mortgaged: this.mortgaged,
      turnId: this.cur() ? this.cur().id : null,
      stage: this.stage,
      dice: this.dice,
      debt: this.debt,
      pendingTile: this.pendingTile,
      auction: this.auction,
      trade: this.trade,
      lastCard: this.lastCard,
      winner: this.winner,
      turnCount: this.turnCount,
      logs: this.logs.slice(-80)
    };
  }

  /* ---------- 支付 ---------- */
  charge(p, amount, creditorId, reason, then) {
    if (amount <= 0) { if (then) then(); else this.stage = 'awaitEnd'; return; }
    if (p.money >= amount) {
      p.money -= amount;
      if (creditorId) { const c = this.byId(creditorId); if (c) c.money += amount; }
      if (then) then(); else this.stage = 'awaitEnd';
    } else {
      this.debt = { playerId: p.id, amount, creditorId: creditorId || null, reason };
      this.debtThen = then || null;
      this.stage = 'awaitDebt';
      this.log(`${p.name} 现金不足，还需支付 $${amount}（${reason}），可变卖资产或宣告破产`, 'bad');
    }
  }

  afterDebt() {
    const f = this.debtThen;
    this.debt = null;
    this.debtThen = null;
    if (f) f(); else this.stage = 'awaitEnd';
  }

  /* ---------- 移动与落地 ---------- */
  move(p, steps) {
    let pos = p.pos, passed = false;
    for (let k = 0; k < steps; k++) {
      pos = (pos + 1) % 40;
      if (pos === 0) passed = true;
    }
    p.pos = pos;
    if (passed) { p.money += 200; this.log(`${p.name} 经过起点，领取 $200`, 'good'); }
    this.landOn(p);
  }

  moveTo(p, target) {
    const steps = (target - p.pos + 40) % 40;
    if (steps === 0) { this.landOn(p); return; }
    this.move(p, steps);
  }

  gotoJail(p) {
    p.pos = 10;
    p.jail = true;
    p.jailTurns = 0;
    p.doubleCount = 0;
    p.rolledDoubles = false;
    this.stage = 'awaitEnd';
    this.log(`${p.name} 被送进监狱`, 'bad');
  }

  calcRent(t, payer, owner, opts) {
    if (this.mortgaged[t.i]) return 0;
    if (t.type === 'prop') {
      const hs = this.houses[t.i] || 0;
      if (hs > 0) return t.rent[Math.min(hs, 5)];
      const all = this.ownsGroup(owner, t.group);
      return t.rent[0] * (all ? 2 : 1);
    }
    if (t.type === 'rail') {
      const cnt = BOARD.filter(x => x.type === 'rail' && this.owner[x.i] === owner.id).length || 1;
      const r = 25 * Math.pow(2, cnt - 1);
      return opts && opts.rentMul ? r * opts.rentMul : r;
    }
    if (t.type === 'util') {
      const cnt = BOARD.filter(x => x.type === 'util' && this.owner[x.i] === owner.id).length;
      const mult = (opts && opts.utilMult) || (cnt >= 2 ? 10 : 4);
      const dice = this.dice[0] + this.dice[1];
      return dice * mult;
    }
    return 0;
  }

  landOn(p, opts) {
    const t = BOARD[p.pos];
    const ownerId = this.owner[t.i];
    switch (t.type) {
      case 'go':
        this.log(`${p.name} 停在起点`, 'info');
        this.stage = 'awaitEnd';
        break;
      case 'parking':
        this.log(`${p.name} 在免费停车场休息`, 'info');
        this.stage = 'awaitEnd';
        break;
      case 'jail':
        this.log(`${p.name} 只是来探监`, 'info');
        this.stage = 'awaitEnd';
        break;
      case 'gotojail':
        this.log(`${p.name} 踩中「入狱」格`, 'bad');
        this.gotoJail(p);
        break;
      case 'tax':
        this.log(`${p.name} 缴纳${t.name} $${t.amount}`, 'bad');
        this.charge(p, t.amount, null, t.name);
        break;
      case 'chance':
      case 'chest':
        this.drawCard(p, t.type);
        break;
      case 'prop':
      case 'rail':
      case 'util': {
        if (ownerId === undefined) {
          this.pendingTile = t.i;
          this.stage = 'awaitBuy';
          this.log(`「${t.name}」无人拥有，售价 $${t.price}`, 'info');
        } else if (ownerId === p.id) {
          this.log(`${p.name} 回到自己的「${t.name}」`, 'info');
          this.stage = 'awaitEnd';
        } else {
          const owner = this.byId(ownerId);
          if (!owner || !owner.alive) { this.stage = 'awaitEnd'; break; }
          const rent = this.calcRent(t, p, owner, opts);
          if (rent <= 0) {
            this.log(`「${t.name}」处于抵押状态，无需付租`, 'info');
            this.stage = 'awaitEnd';
            break;
          }
          this.log(`${p.name} 向 ${owner.name} 支付「${t.name}」租金 $${rent}`, 'bad');
          this.charge(p, rent, ownerId, `租金·${t.name}`);
        }
        break;
      }
      default:
        this.stage = 'awaitEnd';
    }
  }

  drawCard(p, deck) {
    const pool = CARDS[deck];
    const card = pool[Math.floor(Math.random() * pool.length)];
    this.lastCard = { deck: deck === 'chance' ? '机会' : '命运', text: card.text };
    this.log(`${deck === 'chance' ? '机会' : '命运'}：${card.text}`, deck);
    this.applyCard(p, card);
  }

  applyCard(p, card) {
    const done = () => { this.stage = 'awaitEnd'; };
    switch (card.act) {
      case 'goto':
        this.moveTo(p, card.to);
        break;
      case 'back': {
        p.pos = (p.pos - card.n + 40) % 40;
        this.log(`${p.name} 后退到「${BOARD[p.pos].name}」`, 'info');
        this.landOn(p);
        break;
      }
      case 'nearestRail': {
        const rails = [5, 15, 25, 35];
        let target = rails.find(r => r > p.pos);
        if (target === undefined) target = 5;
        let steps = (target - p.pos + 40) % 40;
        if (steps === 0) steps = 40;
        let pos = p.pos, passed = false;
        for (let k = 0; k < steps; k++) { pos = (pos + 1) % 40; if (pos === 0) passed = true; }
        p.pos = pos;
        if (passed) { p.money += 200; this.log(`${p.name} 经过起点，领取 $200`, 'good'); }
        this.landOn(p, { rentMul: 2 });
        break;
      }
      case 'nearestUtil': {
        const utils = [12, 28];
        let target = utils.find(u => u > p.pos);
        if (target === undefined) target = 12;
        // 走到目标并结算经过起点
        let steps = (target - p.pos + 40) % 40;
        if (steps === 0) steps = 40;
        let pos = p.pos, passed = false;
        for (let k = 0; k < steps; k++) { pos = (pos + 1) % 40; if (pos === 0) passed = true; }
        p.pos = pos;
        if (passed) { p.money += 200; this.log(`${p.name} 经过起点，领取 $200`, 'good'); }
        this.landOn(p, { utilMult: 10 });
        break;
      }
      case 'money': {
        const amt = card.amount;
        if (amt >= 0) { p.money += amt; this.log(`${p.name} 收 $${amt}`, 'good'); done(); }
        else this.charge(p, -amt, null, '卡片');
        break;
      }
      case 'jailcard':
        p.jailCards++;
        this.log(`${p.name} 获得出狱许可证`, 'good');
        done();
        break;
      case 'jail':
        this.gotoJail(p);
        break;
      case 'repair': {
        let houses = 0, hotels = 0;
        for (const idx of Object.keys(this.houses)) {
          if (this.owner[idx] !== p.id) continue;
          const h = this.houses[idx];
          if (h >= 5) hotels++; else houses += h;
        }
        const cost = houses * card.house + hotels * card.hotel;
        this.log(`维修费用：${houses} 栋房屋 + ${hotels} 座旅馆 = $${cost}`, 'bad');
        this.charge(p, cost, null, '维修费');
        break;
      }
      case 'collectAll': {
        let total = 0;
        for (const o of this.alive()) {
          if (o.id === p.id) continue;
          const take = Math.min(o.money, card.amount);
          o.money -= take; total += take;
        }
        p.money += total;
        this.log(`${p.name} 共收到 $${total}`, 'good');
        done();
        break;
      }
      case 'payAll': {
        const others = this.alive().filter(o => o.id !== p.id);
        const total = others.length * card.amount;
        this.charge(p, total, null, '支付全体玩家', () => {
          for (const o of others) o.money += card.amount;
          this.log(`${p.name} 向 ${others.length} 位玩家各付 $${card.amount}`, 'bad');
          this.stage = 'awaitEnd';
        });
        break;
      }
      default:
        done();
    }
  }

  /* ---------- 掷骰与回合 ---------- */
  roll() {
    const p = this.cur();
    if (this.stage !== 'awaitRoll') return { err: '现在不能掷骰子' };
    if (p.jail) return this.jailRoll(p);

    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    this.dice = [d1, d2];
    const total = d1 + d2;

    if (d1 === d2) {
      p.doubleCount++;
      if (p.doubleCount >= 3) {
        this.log(`${p.name} 连掷三次双数，直接被送进监狱`, 'bad');
        this.gotoJail(p);
        return null;
      }
    } else {
      p.doubleCount = 0;
    }

    p.rolledDoubles = d1 === d2;
    p.hasRolled = true;
    this.log(`${p.name} 掷出 ${d1} + ${d2} = ${total}${d1 === d2 ? '（双数）' : ''}`, 'roll');
    this.move(p, total);
    return null;
  }

  jailRoll(p) {
    p.jailTurns++;
    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    this.dice = [d1, d2];
    const total = d1 + d2;
    p.hasRolled = true;

    if (d1 === d2) {
      p.jail = false; p.jailTurns = 0; p.doubleCount = 0; p.rolledDoubles = false;
      this.log(`${p.name} 掷出双数 ${d1}+${d2}，出狱并前进 ${total} 步`, 'good');
      this.move(p, total);
      return null;
    }
    if (p.jailTurns >= 3) {
      this.log(`${p.name} 三次未掷出双数，缴纳 $50 后出狱`, 'bad');
      this.charge(p, 50, null, '出狱罚金', () => {
        p.jail = false; p.jailTurns = 0; p.rolledDoubles = false;
        this.move(p, total);
      });
      return null;
    }
    this.log(`${p.name} 未掷出双数（第 ${p.jailTurns}/3 次），继续留在监狱`, 'info');
    p.rolledDoubles = false;
    this.stage = 'awaitEnd';
    return null;
  }

  payJail() {
    const p = this.cur();
    if (!p.jail) return { err: '你不在监狱' };
    if (p.money < 50) return { err: '现金不足 $50' };
    p.money -= 50;
    p.jail = false; p.jailTurns = 0;
    this.stage = 'awaitRoll';
    this.log(`${p.name} 支付 $50 保释出狱`, 'info');
    return null;
  }

  useJailCard() {
    const p = this.cur();
    if (!p.jail) return { err: '你不在监狱' };
    if (p.jailCards <= 0) return { err: '没有出狱许可证' };
    p.jailCards--;
    p.jail = false; p.jailTurns = 0;
    this.stage = 'awaitRoll';
    this.log(`${p.name} 使用出狱许可证，重获自由`, 'good');
    return null;
  }

  endTurn() {
    if (this.stage !== 'awaitEnd') return { err: '还有未完成的操作' };
    const p = this.cur();
    if (p.rolledDoubles && p.alive) {
      p.rolledDoubles = false;
      this.stage = 'awaitRoll';
      this.log(`${p.name} 掷出双数，再掷一次`, 'turn');
      return null;
    }
    this.nextPlayer();
    return null;
  }

  nextPlayer() {
    const n = this.players.length;
    for (let k = 1; k <= n; k++) {
      const idx = (this.turnIdx + k) % n;
      if (this.players[idx].alive) { this.turnIdx = idx; break; }
    }
    const p = this.cur();
    p.hasRolled = false;
    p.rolledDoubles = false;
    p.doubleCount = 0;
    this.pendingTile = null;
    this.trade = null;
    this.stage = 'awaitRoll';
    this.turnCount++;
    this.log(`轮到 ${p.name}`, 'turn');
  }

  /* ---------- 买地与拍卖 ---------- */
  buy() {
    const p = this.cur();
    if (this.stage !== 'awaitBuy' || this.pendingTile === null) return { err: '现在没有可购买的地产' };
    const t = BOARD[this.pendingTile];
    if (p.money < t.price) return { err: '现金不足' };
    p.money -= t.price;
    this.owner[t.i] = p.id;
    this.houses[t.i] = 0;
    this.log(`${p.name} 以 $${t.price} 买下「${t.name}」`, 'good');
    this.pendingTile = null;
    this.stage = 'awaitEnd';
    return null;
  }

  startAuction() {
    const p = this.cur();
    if (this.stage !== 'awaitBuy' || this.pendingTile === null) return { err: '现在没有可拍卖的地产' };
    const tile = this.pendingTile;
    const order = [];
    const n = this.players.length;
    for (let k = 1; k <= n; k++) {
      const pl = this.players[(this.turnIdx + k) % n];
      if (pl.alive) order.push(pl.id);
    }
    if (order.length === 0) { this.pendingTile = null; this.stage = 'awaitEnd'; return null; }
    this.auction = { tile, bid: 0, leader: null, active: order, turn: 0 };
    this.pendingTile = null;
    this.stage = 'awaitAuction';
    this.log(`「${BOARD[tile].name}」进入拍卖，起拍价 $10`, 'turn');
    return null;
  }

  nextBidder(a, fromIdx) {
    const n = a.active.length;
    if (n === 0) { this.settleAuction(a.leader); return; }
    for (let k = 1; k <= n; k++) {
      const j = (fromIdx + k) % n;
      if (a.active[j] !== a.leader) { a.turn = j; return; }
    }
    this.settleAuction(a.leader);
  }

  settleAuction(winnerId) {
    const a = this.auction;
    if (!a) return;
    const t = BOARD[a.tile];
    if (winnerId && a.bid > 0) {
      const w = this.byId(winnerId);
      if (w && w.money >= a.bid) {
        w.money -= a.bid;
        this.owner[a.tile] = w.id;
        this.houses[a.tile] = 0;
        this.log(`${w.name} 以 $${a.bid} 拍得「${t.name}」`, 'good');
      } else {
        this.log(`拍卖作废，「${t.name}」流拍`, 'bad');
      }
    } else {
      this.log(`无人出价，「${t.name}」流拍`, 'info');
    }
    this.auction = null;
    this.stage = 'awaitEnd';
  }

  bid(pid, amount) {
    const a = this.auction;
    if (!a) return { err: '当前没有拍卖' };
    if (a.active[a.turn] !== pid) return { err: '还没轮到你出价' };
    const p = this.byId(pid);
    const min = a.bid + 10;
    if (!Number.isFinite(amount) || amount < min) return { err: `出价至少 $${min}` };
    if (amount > p.money) return { err: '出价不能超过你的现金' };
    a.bid = Math.round(amount);
    a.leader = pid;
    this.log(`${p.name} 出价 $${a.bid}`, 'turn');
    this.nextBidder(a, a.turn);
    return null;
  }

  passBid(pid) {
    const a = this.auction;
    if (!a) return { err: '当前没有拍卖' };
    if (a.active[a.turn] !== pid) return { err: '还没轮到你' };
    const p = this.byId(pid);
    this.log(`${p.name} 放弃出价`, 'info');
    const idx = a.active.indexOf(pid);
    a.active.splice(idx, 1);
    if (a.active.length === 0) { this.settleAuction(a.leader); return null; }
    this.nextBidder(a, (idx - 1 + a.active.length) % a.active.length);
    return null;
  }

  /* ---------- 建造 / 抵押 ---------- */
  canActOnProperty(p) {
    return this.stage === 'awaitRoll' || this.stage === 'awaitEnd' || this.stage === 'awaitDebt';
  }

  build(tileIdx) {
    const p = this.cur();
    if (!this.canActOnProperty(p)) return { err: '现在不能建造' };
    const t = BOARD[tileIdx];
    if (!t || t.type !== 'prop') return { err: '该地块不能建造' };
    if (this.owner[tileIdx] !== p.id) return { err: '这不是你的地产' };
    if (this.mortgaged[tileIdx]) return { err: '抵押中的地产不能建造' };
    if (!this.ownsGroup(p, t.group)) return { err: '需要拥有同色系全部地产' };
    if (GROUP_TILES[t.group].some(i => this.mortgaged[i])) return { err: '同色系有地产处于抵押状态' };
    const curHouse = this.houses[tileIdx] || 0;
    if (curHouse >= 5) return { err: '已建成旅馆' };
    const minH = Math.min(...GROUP_TILES[t.group].map(i => this.houses[i] || 0));
    if (curHouse > minH) return { err: '需要先在同色系其他地产上建造' };
    if (p.money < t.houseCost) return { err: '现金不足' };
    p.money -= t.houseCost;
    this.houses[tileIdx] = curHouse + 1;
    this.log(`${p.name} 在「${t.name}」${curHouse + 1 === 5 ? '建成旅馆' : `建造第 ${curHouse + 1} 栋房屋`}，花费 $${t.houseCost}`, 'good');
    return null;
  }

  sellHouse(tileIdx) {
    const p = this.cur();
    if (!this.canActOnProperty(p)) return { err: '现在不能操作' };
    const t = BOARD[tileIdx];
    if (!t || t.type !== 'prop') return { err: '该地块没有房屋' };
    if (this.owner[tileIdx] !== p.id) return { err: '这不是你的地产' };
    const curHouse = this.houses[tileIdx] || 0;
    if (curHouse <= 0) return { err: '没有房屋可卖' };
    const maxH = Math.max(...GROUP_TILES[t.group].map(i => this.houses[i] || 0));
    if (curHouse < maxH) return { err: '需要先拆同色系其他地产的房屋' };
    this.houses[tileIdx] = curHouse - 1;
    p.money += Math.floor(t.houseCost / 2);
    this.log(`${p.name} 拆除「${t.name}」一栋房屋，收回 $${Math.floor(t.houseCost / 2)}`, 'info');
    return null;
  }

  mortgage(tileIdx) {
    const p = this.cur();
    if (!this.canActOnProperty(p)) return { err: '现在不能抵押' };
    const t = BOARD[tileIdx];
    if (!t || t.price === undefined) return { err: '该地块不能抵押' };
    if (this.owner[tileIdx] !== p.id) return { err: '这不是你的地产' };
    if (this.mortgaged[tileIdx]) return { err: '已经抵押了' };
    if ((this.houses[tileIdx] || 0) > 0) return { err: '请先拆除房屋' };
    this.mortgaged[tileIdx] = true;
    const gain = Math.floor(t.price / 2);
    p.money += gain;
    this.log(`${p.name} 抵押「${t.name}」，获得 $${gain}`, 'info');
    return null;
  }

  unmortgage(tileIdx) {
    const p = this.cur();
    if (!this.canActOnProperty(p)) return { err: '现在不能操作' };
    const t = BOARD[tileIdx];
    if (!t || !this.mortgaged[tileIdx]) return { err: '该地产没有抵押' };
    if (this.owner[tileIdx] !== p.id) return { err: '这不是你的地产' };
    const cost = Math.ceil(t.price * 0.55);
    if (p.money < cost) return { err: '现金不足' };
    p.money -= cost;
    this.mortgaged[tileIdx] = false;
    this.log(`${p.name} 赎回「${t.name}」，支付 $${cost}`, 'info');
    return null;
  }

  /* ---------- 交易 ---------- */
  tradeOffer(targetId, giveMoney, giveProps, wantMoney, wantProps) {
    const p = this.cur();
    const target = this.byId(targetId);
    if (!target) return { err: '请选择交易对象' };
    if (target.id === p.id) return { err: '不能和自己交易' };
    if (!target.alive) return { err: '对方已出局' };
    const allGive = [...new Set(giveProps)];
    const allWant = [...new Set(wantProps)];
    if (!allGive.length && !allWant.length && !giveMoney && !wantMoney) return { err: '交易内容为空' };
    for (const i of allGive) {
      if (this.owner[i] !== p.id) return { err: '你并不拥有该地产' };
      if ((this.houses[i] || 0) > 0) return { err: '有房屋的地产不能交易' };
    }
    for (const i of allWant) {
      if (this.owner[i] !== target.id) return { err: '对方并不拥有该地产' };
      if ((this.houses[i] || 0) > 0) return { err: '有房屋的地产不能交易' };
    }
    if (giveMoney > p.money) return { err: '你现金不足' };
    if (wantMoney > target.money) return { err: '对方现金不足' };
    this.trade = {
      id: crypto.randomBytes(3).toString('hex'),
      from: p.id, to: target.id,
      giveMoney: Math.max(0, Math.floor(giveMoney)),
      wantMoney: Math.max(0, Math.floor(wantMoney)),
      giveProps: allGive, wantProps: allWant
    };
    this.log(`${p.name} 向 ${target.name} 发起交易`, 'turn');
    return null;
  }

  tradeAccept(pid) {
    const tr = this.trade;
    if (!tr) return { err: '没有待处理的交易' };
    if (tr.to !== pid) return { err: '这不是发给你的交易' };
    const from = this.byId(tr.from), to = this.byId(tr.to);
    if (!from || !to || !from.alive || !to.alive) { this.trade = null; return { err: '交易一方已出局' }; }
    if (from.money < tr.giveMoney || to.money < tr.wantMoney) { this.trade = null; return { err: '现金不足，交易取消' }; }
    from.money += tr.wantMoney - tr.giveMoney;
    to.money += tr.giveMoney - tr.wantMoney;
    for (const i of tr.giveProps) this.owner[i] = to.id;
    for (const i of tr.wantProps) this.owner[i] = from.id;
    this.log(`交易达成：${from.name} 与 ${to.name} 完成资产交换`, 'good');
    this.trade = null;
    return null;
  }

  tradeDecline(pid) {
    const tr = this.trade;
    if (!tr) return { err: '没有待处理的交易' };
    if (tr.to !== pid && tr.from !== pid) return { err: '无权处理该交易' };
    this.log('交易被拒绝', 'info');
    this.trade = null;
    return null;
  }

  /* ---------- 债务 / 破产 ---------- */
  payDebt() {
    const d = this.debt;
    if (!d) return { err: '没有待支付的款项' };
    const p = this.byId(d.playerId);
    if (p.money < d.amount) return { err: `还差 $${d.amount - p.money}` };
    p.money -= d.amount;
    if (d.creditorId) { const c = this.byId(d.creditorId); if (c) c.money += d.amount; }
    this.log(`${p.name} 支付 $${d.amount}（${d.reason}）`, 'info');
    this.afterDebt();
    return null;
  }

  bankrupt() {
    const current = this.cur();
    const d = this.debt;
    const p = d ? this.byId(d.playerId) : current;
    if (!p || !p.alive) return { err: '无效操作' };
    const creditorId = d ? d.creditorId : null;
    const creditor = creditorId ? this.byId(creditorId) : null;
    this.debt = null;
    this.debtThen = null;

    for (const idx of this.ownedTiles(p)) {
      if ((this.houses[idx] || 0) > 0) { this.houses[idx] = 0; }
      if (creditor) { this.owner[idx] = creditor.id; }
      else { delete this.owner[idx]; delete this.houses[idx]; delete this.mortgaged[idx]; }
    }
    if (creditor) creditor.money += p.money;
    p.money = 0;
    p.alive = false;
    p.bankrupt = true;
    this.log(`${p.name} 宣告破产${creditor ? `，资产归 ${creditor.name}` : '，资产收归银行'}`, 'bad');

    if (this.trade && (this.trade.from === p.id || this.trade.to === p.id)) this.trade = null;
    if (this.auction) { this.auction = null; }
    this.pendingTile = null;

    const survivors = this.alive();
    if (survivors.length <= 1) {
      this.winner = survivors[0] ? survivors[0].id : null;
      this.stage = 'ended';
      if (survivors[0]) this.log(`🏆 ${survivors[0].name} 成为最后的大富翁！`, 'good');
      return null;
    }
    if (p.id === current.id || (d && d.playerId === current.id)) {
      this.stage = 'awaitEnd';
      this.nextPlayer();
    } else {
      this.stage = 'awaitEnd';
    }
    return null;
  }

  /* ---------- 动作总入口 ---------- */
  act(pid, a) {
    if (!a || typeof a.type !== 'string') return { err: '无效指令' };
    const me = this.byId(pid);
    if (!me) return { err: '你不在本局游戏中' };
    if (this.stage === 'ended') return { err: '游戏已结束' };

    if (a.type === 'acceptTrade') return this.tradeAccept(pid);
    if (a.type === 'declineTrade') return this.tradeDecline(pid);
    if (a.type === 'bid') return this.bid(pid, Number(a.amount));
    if (a.type === 'passBid') return this.passBid(pid);

    if (!me.alive) return { err: '你已出局，可以观战' };
    const cur = this.cur();
    if (cur.id !== pid) return { err: '还没轮到你' };
    if (this.stage === 'awaitAuction') return { err: '拍卖进行中' };

    const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

    switch (a.type) {
      case 'roll': return this.roll();
      case 'buy': return this.buy();
      case 'auction': return this.startAuction();
      case 'endTurn': return this.endTurn();
      case 'payJail': return this.payJail();
      case 'useJailCard': return this.useJailCard();
      case 'build': return this.build(num(a.tile));
      case 'sellHouse': return this.sellHouse(num(a.tile));
      case 'mortgage': return this.mortgage(num(a.tile));
      case 'unmortgage': return this.unmortgage(num(a.tile));
      case 'payDebt': return this.payDebt();
      case 'bankrupt': return this.bankrupt();
      case 'offerTrade':
        return this.tradeOffer(a.target, num(a.giveMoney), a.giveProps || [], num(a.wantMoney), a.wantProps || []);
      case 'cancelTrade':
        if (!this.trade) return { err: '没有待处理的交易' };
        if (this.trade.from !== pid) return { err: '只有发起者可以取消' };
        this.trade = null;
        this.log('交易已被取消', 'info');
        return null;
      default:
        return { err: '未知操作' };
    }
  }
}

/* ============================ 房间与网络 ============================ */

const rooms = new Map();

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  } while (rooms.has(code));
  return code;
}

class Room {
  constructor(code) {
    this.code = code;
    this.players = [];          // {id, name, connected}
    this.sockets = new Map();   // playerId -> ws
    this.watchers = new Set();
    this.game = null;
    this.hostId = null;
    this.startingCash = 1000;
    this.createdAt = Date.now();
    this.lastActive = Date.now();
  }

  payload(playerId) {
    return {
      t: 'state',
      you: playerId,
      room: {
        code: this.code,
        hostId: this.hostId,
        startingCash: this.startingCash,
        players: this.players.map(p => ({ id: p.id, name: p.name, connected: p.connected }))
      },
      game: this.game ? this.game.toJSON() : null
    };
  }

  broadcast() {
    for (const [pid, ws] of this.sockets) {
      if (ws.readyState === 1) ws.send(JSON.stringify(this.payload(pid)));
    }
    for (const ws of this.watchers) {
      if (ws.readyState === 1) ws.send(JSON.stringify(this.payload(null)));
    }
    this.lastActive = Date.now();
  }

  sendTo(pid, obj) {
    const ws = this.sockets.get(pid);
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }
}

function cleanupRooms() {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const empty = [...room.sockets.values()].every(ws => ws.readyState !== 1);
    if (empty && now - room.lastActive > 1000 * 60 * 60) rooms.delete(code);
    else if (room.players.length === 0 && now - room.createdAt > 1000 * 60 * 30) rooms.delete(code);
  }
}
setInterval(cleanupRooms, 1000 * 60 * 5).unref();

/* ============================ HTTP 服务 ============================ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/health' || urlPath === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: [...rooms.values()].reduce((a, r) => a + r.players.length, 0) }));
  }
  let rel = urlPath === '/' ? '/index.html' : urlPath;
  const filePath = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403); return res.end('403');
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', ws => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.playerId = null;
  ws.roomCode = null;
  send(ws, { t: 'board', board: BOARD });

  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    try { handleMessage(ws, msg); } catch (e) {
      console.error('处理消息出错', e);
      send(ws, { t: 'err', msg: '服务器内部错误' });
    }
  });

  ws.on('close', () => {
    const room = rooms.get(ws.roomCode);
    if (!room) return;
    if (ws.isWatcher) { room.watchers.delete(ws); return; }
    const pid = ws.playerId;
    if (!pid) return;
    if (room.sockets.get(pid) === ws) room.sockets.delete(pid);
    const p = room.players.find(x => x.id === pid);
    if (p) p.connected = false;
    if (!room.game) {
      // 未开局：3 分钟后移除离线玩家
      setTimeout(() => {
        const r = rooms.get(room.code);
        if (!r || r.game) return;
        const pl = r.players.find(x => x.id === pid);
        if (pl && !pl.connected) {
          r.players = r.players.filter(x => x.id !== pid);
          if (r.hostId === pid) r.hostId = r.players[0] ? r.players[0].id : null;
          r.broadcast();
        }
      }, 1000 * 180);
    }
    room.broadcast();
  });
});

function send(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function handleMessage(ws, msg) {
  switch (msg.t) {
    case 'create': return handleCreate(ws, msg);
    case 'join': return handleJoin(ws, msg);
    case 'watch': return handleWatch(ws, msg);
    case 'start': return handleStart(ws);
    case 'setting': return handleSetting(ws, msg);
    case 'act': return handleAct(ws, msg);
    case 'chat': return handleChat(ws, msg);
    case 'ping': return send(ws, { t: 'pong' });
    default: return send(ws, { t: 'err', msg: '未知消息类型' });
  }
}

function handleWatch(ws, msg) {
  const room = rooms.get(String(msg.code || '').toUpperCase().trim());
  if (!room) return send(ws, { t: 'err', msg: '房间不存在' });
  ws.roomCode = room.code;
  room.watchers.add(ws);
  ws.isWatcher = true;
  send(ws, { t: 'watching', code: room.code });
  room.broadcast();
}

function cleanName(name) {
  const n = String(name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 10);
  return n || '玩家';
}

function handleCreate(ws, msg) {
  if (ws.roomCode) return send(ws, { t: 'err', msg: '你已经在房间中' });
  const code = makeCode();
  const room = new Room(code);
  const id = crypto.randomBytes(8).toString('hex');
  room.players.push({ id, name: cleanName(msg.name), connected: true });
  room.hostId = id;
  room.sockets.set(id, ws);
  rooms.set(code, room);
  ws.playerId = id;
  ws.roomCode = code;
  send(ws, { t: 'joined', you: id, code });
  room.broadcast();
}

function handleJoin(ws, msg) {
  const code = String(msg.code || '').toUpperCase().trim();
  const room = rooms.get(code);
  if (!room) return send(ws, { t: 'err', msg: '房间不存在，请检查房间号' });

  // 断线重连
  const token = msg.token ? String(msg.token) : '';
  if (token) {
    const existing = room.players.find(p => p.id === token);
    if (existing) {
      existing.connected = true;
      if (msg.name) existing.name = cleanName(msg.name);
      room.sockets.set(existing.id, ws);
      ws.playerId = existing.id;
      ws.roomCode = code;
      send(ws, { t: 'joined', you: existing.id, code });
      room.broadcast();
      return;
    }
  }

  if (room.game) return send(ws, { t: 'err', msg: '该房间已经开局，无法加入' });
  if (room.players.length >= MAX_PLAYERS) return send(ws, { t: 'err', msg: '房间已满（最多 6 人）' });

  const id = crypto.randomBytes(8).toString('hex');
  room.players.push({ id, name: cleanName(msg.name), connected: true });
  room.sockets.set(id, ws);
  ws.playerId = id;
  ws.roomCode = code;
  if (!room.hostId) room.hostId = id;
  send(ws, { t: 'joined', you: id, code });
  room.broadcast();
}

function handleStart(ws) {
  const room = rooms.get(ws.roomCode);
  if (!room) return send(ws, { t: 'err', msg: '你不在房间中' });
  if (room.game) return send(ws, { t: 'err', msg: '游戏已经开始了' });
  if (room.hostId !== ws.playerId) return send(ws, { t: 'err', msg: '只有房主可以开始游戏' });
  if (room.players.length < 2) return send(ws, { t: 'err', msg: '至少需要 2 名玩家' });
  room.game = new Game(room);
  room.broadcast();
}

const CASH_OPTIONS = [800, 1000, 1500, 2000];

function handleSetting(ws, msg) {
  const room = rooms.get(ws.roomCode);
  if (!room || room.game) return;
  if (room.hostId !== ws.playerId) return send(ws, { t: 'err', msg: '只有房主可以修改设置' });
  const cash = Number(msg.startingCash);
  if (!CASH_OPTIONS.includes(cash)) return send(ws, { t: 'err', msg: '起始资金取值无效' });
  room.startingCash = cash;
  room.broadcast();
}

function handleAct(ws, msg) {
  const room = rooms.get(ws.roomCode);
  if (!room || !room.game) return send(ws, { t: 'err', msg: '游戏尚未开始' });
  const res = room.game.act(ws.playerId, msg.a);
  if (res && res.err) return send(ws, { t: 'err', msg: res.err });
  room.broadcast();
}

function handleChat(ws, msg) {
  const room = rooms.get(ws.roomCode);
  if (!room) return;
  const p = room.players.find(x => x.id === ws.playerId);
  if (!p) return;
  const text = String(msg.text || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 120);
  if (!text) return;
  if (room.game) room.game.log(`💬 ${p.name}：${text}`, 'chat');
  room.broadcast();
}

/* 心跳 */
setInterval(() => {
  wss.clients.forEach(ws => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    try { ws.ping(); } catch { }
  });
}, 30000).unref();

server.listen(PORT, () => {
  const nets = require('os').networkInterfaces();
  const lan = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) lan.push(net.address);
    }
  }
  console.log('');
  console.log('  🎲 大富翁 · 多人联机版 已启动');
  console.log(`  本机访问：http://localhost:${PORT}`);
  lan.forEach(ip => console.log(`  局域网访问：http://${ip}:${PORT}`));
  console.log('');
});