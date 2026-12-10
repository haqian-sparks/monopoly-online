/* 大富翁 · 多人联机 前端 */
(() => {
  'use strict';

  const $ = s => document.querySelector(s);
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  };

  const GROUPS = {
    brown: '#8b5a2b', lightblue: '#6dc0e0', pink: '#d6559c', orange: '#e8853a',
    red: '#d93b3b', yellow: '#e8c53a', green: '#2fa05a', darkblue: '#2b4fa2'
  };
  const CORNER_ICON = { 0: '🏁', 10: '🔒', 20: '🅿️', 30: '👮' };

  let BOARD = [];
  let ws = null, MYID = null, ROOM = null, GAME = null;
  let session = null;
  let built = false;
  let tileEls = [], tokenEls = {}, tokenState = {};
  let lastDice = '', lastCardKey = '', cardTimer = null;
  let tradeShownId = '';
  let pendingName = '';
  const WATCH = (() => {
    const q = new URLSearchParams(location.search).get('watch');
    return q ? { code: q.toUpperCase() } : null;
  })();

  /* ------------------------------------------------ 连接 */
  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(proto + '://' + location.host + '/ws');

    ws.onopen = () => {
      if (WATCH && WATCH.code) {
        send({ t: 'watch', code: WATCH.code });
        return;
      }
      if (session && session.code) {
        send({ t: 'join', code: session.code, name: session.name, token: session.token });
      }
    };

    ws.onmessage = ev => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      handle(m);
    };

    ws.onclose = () => {
      if (ROOM) setTimeout(connect, 1500);
    };
  }

  function send(obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  function handle(m) {
    if (m.t === 'board') {
      BOARD = m.board;
      buildBoard();
      return;
    }
    if (m.t === 'joined') {
      MYID = m.you;
      session = { code: m.code, token: m.you, name: (session && session.name) || pendingName || '玩家' };
      localStorage.setItem('mp_name', session.name);
      localStorage.setItem('mp_sess', JSON.stringify(session));
      try { history.replaceState(null, '', '?room=' + m.code); } catch { }
      return;
    }
    if (m.t === 'state') {
      ROOM = m.room;
      GAME = m.game;
      if (GAME && !built && BOARD.length) buildBoard();
      render();
      return;
    }
    if (m.t === 'err') {
      toast(m.msg);
      if (!ROOM) $('#lobbyMsg').textContent = m.msg;
      return;
    }
  }

  /* ------------------------------------------------ 提示 */
  let toastTimer = null;
  function toast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  /* ------------------------------------------------ 棋盘构建 */
  function cellOf(i) {
    if (i === 0) return [11, 11];
    if (i < 10) return [11 - i, 11];
    if (i === 10) return [1, 11];
    if (i < 20) return [1, 21 - i];
    if (i === 20) return [1, 1];
    if (i < 30) return [1 + (i - 20), 1];
    if (i === 30) return [11, 1];
    return [11, 1 + (i - 30)];
  }

  function sideOf(i) {
    if (i <= 10) return 'bottom';
    if (i <= 20) return 'left';
    if (i <= 30) return 'top';
    return 'right';
  }

  function tileHTML(t) {
    let ico = '', name = t.name, price = '';
    if (t.type === 'go' || t.type === 'jail' || t.type === 'parking' || t.type === 'gotojail') {
      ico = CORNER_ICON[t.i] || '';
    } else if (t.type === 'chance') ico = '❓';
    else if (t.type === 'chest') ico = '🎁';
    else if (t.type === 'tax') ico = '💸';
    else if (t.type === 'rail') ico = '🚄';
    else if (t.type === 'util') ico = t.name.indexOf('电') >= 0 ? '💡' : '🚰';

    if (t.price) price = '$' + t.price;

    const corner = ['go', 'jail', 'parking', 'gotojail'].includes(t.type);
    return (ico ? `<div class="tile-ico">${ico}</div>` : '') +
      `<div class="tile-name">${name}</div>` +
      (price ? `<div class="tile-price">${price}</div>` : '') +
      `<div class="tile-houses"></div>` +
      `<div class="tile-own"></div>`;
  }

  function buildBoard() {
    if (!BOARD.length) return;
    const board = $('#board');
    board.innerHTML = '';
    tileEls = [];

    BOARD.forEach(t => {
      const d = el('div', 'tile' + (['go', 'jail', 'parking', 'gotojail'].includes(t.type) ? ' tile-corner ' + t.type : '') +
        (t.type === 'chance' || t.type === 'chest' ? ' tile-card' : '') +
        (t.type === 'tax' ? ' tile-tax' : '') +
        (t.type === 'rail' || t.type === 'util' ? ' tile-' + t.type : ''), tileHTML(t));
      const [c, r] = cellOf(t.i);
      d.style.gridColumn = c;
      d.style.gridRow = r;
      d.dataset.side = sideOf(t.i);
      d.dataset.i = t.i;
      if (GROUPS[t.group]) d.style.setProperty('--gc', GROUPS[t.group]);
      d.addEventListener('click', () => showTile(t.i));
      board.appendChild(d);
      tileEls[t.i] = d;
    });

    const center = el('div', 'center');
    center.id = 'center';
    center.innerHTML = `
      <div class="center-sub">MONOPOLY · 联机版</div>
      <div class="dice-row"><div class="die" id="die1">?</div><div class="die" id="die2">?</div></div>
      <div id="turnLine" class="turn-line">准备中…</div>
      <div id="cardPop" class="card-pop hidden"></div>`;
    board.appendChild(center);

    const tokens = el('div', 'tokens');
    tokens.id = 'tokens';
    board.appendChild(tokens);

    tokenEls = {};
    tokenState = {};
    built = true;
    fitBoard();
  }

  /* 棋盘按可用空间放大。手机竖屏时做成长方形：宽度吃满屏宽，
     多出来的竖直空间全给地格高度，地格从「小方块」变成「竖长方形」，字号能放大一大截 */
  function fitBoard() {
    const game = document.getElementById('game');
    const b = $('#board');
    if (!game || !b || game.classList.contains('hidden')) {
      const wrap = document.querySelector('.board-wrap');
      if (!wrap || !b) return;
      const s0 = Math.max(220, Math.floor(Math.min(wrap.clientWidth - 8, wrap.clientHeight - 8)));
      b.style.width = s0 + 'px';
      b.style.height = s0 + 'px';
      document.documentElement.style.setProperty('--bs', s0 + 'px');
      return;
    }
    const dock = document.querySelector('.dock');
    const portrait = window.innerWidth <= 900 && window.innerHeight > window.innerWidth;
    let w, h;
    if (portrait) {
      const dockH = dock ? dock.getBoundingClientRect().height : 0;
      const sideEl = document.querySelector('.side');
      const logShown = !sideEl || getComputedStyle(sideEl).display !== 'none';
      const logMin = !logShown ? 0 : (window.innerHeight < 720 ? 62 : 88);  // 给「对局记录」留的高度
      w = game.clientWidth;                                // 屏宽吃满
      const availH = game.clientHeight - dockH - logMin;
      h = Math.min(w * 1.45, Math.max(w, availH));         // 长方形：高最多是宽的 1.45 倍
    } else {
      const wrap = document.querySelector('.board-wrap');
      w = h = Math.min(wrap.clientWidth - 8, wrap.clientHeight - 8);
    }
    w = Math.max(220, Math.floor(w));
    h = Math.max(w, Math.floor(h));
    b.style.width = w + 'px';
    b.style.height = h + 'px';
    b.dataset.rect = h > w ? '1' : '';
    document.documentElement.style.setProperty('--bs', w + 'px');
  }

  const measure = fitBoard;
  let fitRaf = 0;
  const scheduleFit = () => {
    cancelAnimationFrame(fitRaf);
    fitRaf = requestAnimationFrame(fitBoard);
  };
  window.addEventListener('resize', scheduleFit);
  window.addEventListener('orientationchange', () => setTimeout(fitBoard, 200));
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(scheduleFit);
    ro.observe(document.documentElement);
    const wrap = document.querySelector('.board-wrap');
    if (wrap) ro.observe(wrap);
    const dockEl = document.querySelector('.dock');   // 操作按钮出现/消失时也要重算棋盘
    if (dockEl) ro.observe(dockEl);
  }

  /* ------------------------------------------------ 渲染 */
  function render() {
    if (!ROOM) { showScreen('lobby'); return; }
    if (!GAME) { showScreen('waiting'); renderWaiting(); return; }
    showScreen('game');
    if (!built) buildBoard();
    measure();
    const rc = $('#roomCode');
    if (rc) rc.textContent = ROOM.code;
    renderTiles();
    renderTokens();
    renderPlayers();
    renderLog();
    renderCenter();
    maybeTrade();
  }

  function showScreen(name) {
    ['lobby', 'waiting', 'game'].forEach(n => {
      const s = document.getElementById(n);
      if (s) s.classList.toggle('hidden', n !== name);
    });
  }

  function renderWaiting() {
    $('#waitCode').textContent = ROOM.code;
    const box = $('#waitPlayers');
    box.innerHTML = '';
    ROOM.players.forEach((p, i) => {
      const d = el('div', 'wait-player' + (p.connected ? '' : ' offline'));
      d.innerHTML = `<span class="dot" style="background:${colorOf(p.id)}"></span>
        <span>${escapeHTML(p.name)}${p.id === ROOM.hostId ? '<span class="badge-host">房主</span>' : ''}</span>`;
      box.appendChild(d);
    });
    for (let i = ROOM.players.length; i < 6; i++) {
      const d = el('div', 'wait-player offline');
      d.innerHTML = `<span class="dot" style="background:#3a4a42"></span><span>等待加入…</span>`;
      box.appendChild(d);
    }
    const isHost = ROOM.hostId === MYID;
    const btn = $('#startBtn');
    btn.classList.toggle('hidden', !isHost);
    btn.disabled = ROOM.players.length < 2;
    $('#waitMsg').textContent = isHost
      ? (ROOM.players.length < 2 ? '至少需要 2 名玩家才能开始' : `已就绪 ${ROOM.players.length} 人，可以开始`)
      : '等待房主开始游戏…';
    $('#roomCode').textContent = ROOM.code;

    // 起始资金
    const OPTIONS = [[800, '紧张'], [1000, '标准'], [1500, '宽松'], [2000, '富裕']];
    const cash = ROOM.startingCash || 1000;
    const chips = $('#cashChips');
    chips.innerHTML = OPTIONS.map(([v, label]) =>
      `<span class="chip${cash === v ? ' on' : ''}${isHost ? '' : ' locked'}" data-cash="${v}"><b>$${v}</b><br>${label}</span>`
    ).join('');
    $('#cashHint').textContent = isHost
      ? '起始资金越少，前两圈越紧张、破产越快，一局更短'
      : '由房主设置起始资金';
  }

  function colorOf(pid) {
    const idx = ROOM.players.findIndex(p => p.id === pid);
    return ['#e4572e', '#2e86de', '#27ae60', '#e0a800', '#8e44ad', '#00b8a9'][idx] || '#888';
  }

  function renderTiles() {
    BOARD.forEach(t => {
      const d = tileEls[t.i];
      if (!d) return;
      const ownerId = GAME.owner[t.i];
      const owner = ownerId ? GAME.players.find(p => p.id === ownerId) : null;
      d.classList.toggle('owned', !!owner);
      const own = d.querySelector('.tile-own');
      if (owner) {
        d.style.setProperty('--oc', owner.color);
        d.style.setProperty('--ocT', hexA(owner.color, .22));
        if (own) own.style.borderTopColor = owner.color;
      } else if (own) { own.style.borderTopColor = 'transparent'; }
      d.classList.toggle('mortgaged', !!GAME.mortgaged[t.i]);
      d.classList.toggle('active-tile', ownerId === GAME.turnId);

      const h = GAME.houses[t.i] || 0;
      const hbox = d.querySelector('.tile-houses');
      if (hbox) {
        if (h >= 5) hbox.innerHTML = '<div class="hotel">🏨</div>';
        else hbox.innerHTML = new Array(h).fill('<div class="house"></div>').join('');
      }
    });
  }

  function hexA(hex, a) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function renderTokens() {
    const layer = $('#tokens');
    if (!layer) return;
    GAME.players.forEach(p => {
      let tok = tokenEls[p.id];
      if (!tok) {
        tok = el('div', 'token');
        tok.innerHTML = '<span class="tk-name"></span>';
        layer.appendChild(tok);
        tokenEls[p.id] = tok;
      }
      const nameEl = tok.querySelector('.tk-name');
      if (nameEl) nameEl.textContent = p.name.slice(0, 1);
      tok.style.background = p.color;
      tok.classList.toggle('me', p.id === MYID);
      tok.classList.toggle('current', p.id === GAME.turnId && p.alive);
      tok.style.display = p.alive ? 'flex' : 'none';
      if (!p.alive) return;
      tok.title = p.name;

      let st = tokenState[p.id];
      if (!st) st = tokenState[p.id] = { pos: p.pos, moving: false };
      if (p.pos !== st.pos && !st.moving) {
        const fwd = (p.pos - st.pos + 40) % 40;
        const back = (40 - fwd) % 40;
        if (fwd > 0 && fwd <= back) walk(p.id, fwd, 1);
        else if (back > 0) walk(p.id, back, -1);
        else st.pos = p.pos;
      }
    });
    placeAllTokens();
  }

  function walk(pid, steps, dir) {
    const st = tokenState[pid];
    if (!st) return;
    st.moving = true;
    const per = steps > 12 ? 60 : steps > 7 ? 125 : 170;
    let left = steps;
    const step = () => {
      const g = GAME;
      const p = g && g.players.find(x => x.id === pid);
      if (!p || !g) { st.moving = false; return; }
      st.pos = (st.pos + dir + 40) % 40;
      left--;
      placeAllTokens();
      if (left > 0) {
        st.timer = setTimeout(step, per);
      } else {
        st.moving = false;
        st.pos = p.pos;
        placeAllTokens();
      }
    };
    clearTimeout(st.timer);
    st.timer = setTimeout(step, 90);
  }

  function placeAllTokens() {
    const alive = (GAME ? GAME.players : []).filter(p => p.alive);
    alive.forEach(p => {
      const tok = tokenEls[p.id];
      if (!tok) return;
      const st = tokenState[p.id] || { pos: p.pos };
      const [c, r] = cellOf(st.pos);
      const same = alive.filter(x => (tokenState[x.id] || { pos: x.pos }).pos === st.pos);
      const k = Math.max(0, same.findIndex(x => x.id === p.id));
      const n = same.length;
      let dx = 0, dy = 0;
      if (n > 1) {
        const cols = Math.min(3, n);
        dx = ((k % cols) - (cols - 1) / 2) * 3.1;
        dy = (Math.floor(k / cols) - 0.5) * 2.6;
      }
      tok.style.left = ((((c - 1) + 0.5) / 11) * 100 + dx) + '%';
      tok.style.top = ((((r - 1) + 0.5) / 11) * 100 + dy) + '%';
    });
  }

  function renderPlayers() {
    const box = $('#players');
    box.innerHTML = '';
    GAME.players.forEach(p => {
      const d = el('div', 'pcard' + (p.id === GAME.turnId && p.alive ? ' turn' : '') + (p.alive ? '' : ' out') + (p.id === MYID ? ' mine' : ''));
      d.dataset.pid = p.id;
      const owner = GAME.owner || {};
      const cnt = Object.keys(owner).filter(k => owner[k] === p.id).length;
      const tags = [];
      if (!p.alive) tags.push('破产');
      else if (p.jail) tags.push('🔒' + p.jailTurns + '/3');
      tags.push(cnt + '块地');
      d.innerHTML = `<div class="pavatar" style="background:${p.color}">${escapeHTML(p.name.slice(0, 1))}</div>
        <div class="pbody">
          <div class="pname">${escapeHTML(p.name)}${p.id === MYID ? '<span class="you">你</span>' : ''}</div>
          <div class="pmeta">${tags.join(' · ')}</div>
        </div>
        <div class="pright">
          <div class="pmoney">$${p.money}</div>
          ${p.jailCards > 0 ? `<div class="jcard" title="持有出狱许可证">🎫×${p.jailCards}</div>` : ''}
        </div>`;
      box.appendChild(d);
    });
  }

  function renderLog() {
    const box = $('#log');
    if (!box) return;
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    box.innerHTML = GAME.logs.map(l => `<p class="${l.type}">${escapeHTML(l.text)}</p>`).join('');
    if (nearBottom) box.scrollTop = box.scrollHeight;

    const last = $('#lastLog');
    if (last) {
      const l = GAME.logs[GAME.logs.length - 1];
      last.textContent = l ? l.text : '';
      last.style.opacity = l && l.type === 'chat' ? 1 : 0.92;
    }
  }

  function renderCenter() {
    const me = GAME.players.find(p => p.id === MYID);
    const dkey = GAME.dice.join(',');
    if (dkey !== lastDice) {
      lastDice = dkey;
      const d1 = $('#die1'), d2 = $('#die2');
      if (d1 && d2) {
        d1.textContent = GAME.dice[0];
        d2.textContent = GAME.dice[1];
        d1.classList.remove('rolling'); d2.classList.remove('rolling');
        void d1.offsetWidth;
        d1.classList.add('rolling'); d2.classList.add('rolling');
      }
    }

    const turnP = GAME.players.find(p => p.id === GAME.turnId);
    const tl = $('#turnLine');
    if (tl) {
      if (GAME.stage === 'ended') {
        const w = GAME.players.find(p => p.id === GAME.winner);
        tl.innerHTML = `🏆 <b>${w ? escapeHTML(w.name) : '无人'}</b> 成为最后的大富翁`;
      } else if (GAME.stage === 'awaitBuy' && GAME.pendingTile != null) {
        const t = BOARD[GAME.pendingTile];
        tl.innerHTML = `<b>${escapeHTML(turnP.name)}</b> 是否购买「${t.name}」`;
      } else if (GAME.stage === 'awaitDebt' && GAME.debt) {
        const dp = GAME.players.find(p => p.id === GAME.debt.playerId);
        tl.innerHTML = `<b>${escapeHTML(dp ? dp.name : '')}</b> 需支付 <b>$${GAME.debt.amount}</b>`;
      } else {
        tl.innerHTML = `轮到 <b>${turnP ? escapeHTML(turnP.name) : '-'}</b>` +
          (turnP && turnP.jail ? ' · 监狱中' : '') +
          (GAME.turnCount ? `<span style="opacity:.5;margin-left:6px">第 ${GAME.turnCount} 回合</span>` : '');
      }
    }

    const box = $('#actions');
    if (box) {
      box.innerHTML = actionsHTML(me);
    }

    // 卡片：只在真正抽到新卡时弹出（按序号判断，不再随日志刷新重复弹）
    const cp = $('#cardPop');
    if (cp) {
      const seq = GAME.lastCard ? GAME.lastCard.seq : null;
      if (seq && seq !== lastCardKey) {
        lastCardKey = seq;
        cp.classList.remove('hidden');
        cp.innerHTML = `<div class="card-kind">${GAME.lastCard.deck}</div><div class="card-text">${escapeHTML(GAME.lastCard.text)}</div>`;
        clearTimeout(cardTimer);
        cardTimer = setTimeout(() => cp.classList.add('hidden'), 4200);
      }
    }
  }

  function actionsHTML(me) {
    if (!me) {
      return `<span style="opacity:.7;font-size:14px">👀 观战中 · 房间 ${ROOM ? ROOM.code : ''}</span>`;
    }
    if (GAME.stage === 'ended') {
      return `<button class="btn" data-a="reload">再来一局</button>`;
    }
    // 债务
    if (GAME.debt && GAME.debt.playerId === MYID) {
      const d = GAME.debt;
      return `<button class="btn primary" data-a="payDebt" ${me.money < d.amount ? 'disabled' : ''}>支付 $${d.amount}</button>
        <button class="btn" data-a="assets">变卖资产</button>
        <button class="btn danger" data-a="bankrupt">宣告破产</button>`;
    }
    // 拍卖已取消
    if (GAME.turnId !== MYID) {
      const cur = GAME.players.find(p => p.id === GAME.turnId);
      return `<span style="opacity:.6;font-size:calc(var(--bs)*.015)">等待 ${cur ? escapeHTML(cur.name) : ''} 行动…</span>`;
    }

    // 自己的回合
    const parts = [];
    if (GAME.stage === 'awaitRoll') {
      if (me.jail) {
        parts.push(`<button class="btn primary" data-a="roll">掷骰子（求双数）</button>`);
        if (me.money >= 50) parts.push(`<button class="btn" data-a="payJail">付 $50 保释</button>`);
        if (me.jailCards > 0) parts.push(`<button class="btn" data-a="useJailCard">用出狱卡</button>`);
      } else {
        parts.push(`<button class="btn primary" data-a="roll">掷骰子</button>`);
      }
    } else if (GAME.stage === 'awaitBuy' && GAME.pendingTile != null) {
      const t = BOARD[GAME.pendingTile];
      parts.push(`<button class="btn primary" data-a="buy" ${me.money < t.price ? 'disabled' : ''}>买下 $${t.price}</button>`);
      parts.push(`<button class="btn" data-a="skipBuy">不买</button>`);
    } else if (GAME.stage === 'awaitEnd') {
      parts.push(`<button class="btn primary" data-a="endTurn">结束回合</button>`);
      const t = BOARD[me.pos];
      const hs = GAME.houses[me.pos] || 0;
      if (t && t.type === 'prop' && GAME.owner[me.pos] === MYID && !GAME.mortgaged[me.pos] &&
        hs < 5 && me.money >= t.houseCost) {
        parts.push(`<button class="btn" data-a="buildHere">${hs === 4 ? '建旅馆' : '建房'} $${t.houseCost}</button>`);
      }
    }

    if (GAME.stage !== 'awaitBuy') {
      parts.push(`<button class="btn" data-a="assets">资产</button>`);
      parts.push(`<button class="btn" data-a="trade">交易</button>`);
    }
    return parts.join('');
  }

  /* ------------------------------------------------ 动作 */
  document.addEventListener('click', ev => {
    const btn = ev.target.closest('[data-a]');
    if (!btn) return;
    const a = btn.dataset.a;
    if (a === 'reload') { localStorage.removeItem('mp_sess'); location.href = '/'; return; }
    if (a === 'assets') return showAssets(MYID);
    if (a === 'trade') return showTrade();
    if (a === 'buildHere') {
      const me = GAME.players.find(p => p.id === MYID);
      return send({ t: 'act', a: { type: 'build', tile: me.pos } });
    }
    if (a === 'skipBuy') return send({ t: 'act', a: { type: 'skipBuy' } });
    send({ t: 'act', a: { type: a } });
  });

  /* ------------------------------------------------ 弹窗基础 */
  function openModal(html) {
    $('#modalBox').innerHTML = html;
    $('#modal').classList.remove('hidden');
  }
  function closeModal() {
    $('#modal').classList.add('hidden');
    $('#modalBox').innerHTML = '';
  }
  $('#modal').addEventListener('click', e => {
    if (e.target.id === 'modal') closeModal();
  });
  $('#modal').addEventListener('click', e => {
    const b = e.target.closest('[data-m]');
    if (!b) {
      const card = e.target.closest('.asset-card');
      if (card) showTile(Number(card.dataset.tile));
      return;
    }
    const cmd = b.dataset.m;
    if (cmd === 'close') return closeModal();
    if (cmd === 'build') doAct({ type: 'build', tile: Number(b.dataset.i) });
    if (cmd === 'sellHouse') doAct({ type: 'sellHouse', tile: Number(b.dataset.i) });
    if (cmd === 'mortgage') doAct({ type: 'mortgage', tile: Number(b.dataset.i) });
    if (cmd === 'unmortgage') doAct({ type: 'unmortgage', tile: Number(b.dataset.i) });
    if (cmd === 'tradeSend') sendTrade();
    if (cmd === 'acceptTrade') { doAct({ type: 'acceptTrade' }); closeModal(); }
    if (cmd === 'declineTrade') { doAct({ type: 'declineTrade' }); closeModal(); }
  });

  function doAct(a) {
    send({ t: 'act', a });
  }

  /* ------------------------------------------------ 地产详情 */
  function showTile(i) {
    if (!GAME) return;
    const t = BOARD[i];
    const ownerId = GAME.owner[i];
    const owner = ownerId ? GAME.players.find(p => p.id === ownerId) : null;
    const isMine = ownerId === MYID;
    const me = GAME.players.find(p => p.id === MYID);
    const canManage = isMine && GAME.turnId === MYID && GAME.stage !== 'ended';
    const canBuild = canManage && GAME.stage === 'awaitEnd' && me.pos === i;

    let html = `<h3>${escapeHTML(t.name)}</h3>`;
    let sub = [];
    if (t.type === 'prop') sub.push('城市地产');
    if (t.type === 'rail') sub.push('交通枢纽');
    if (t.type === 'util') sub.push('公用事业');
    if (t.type === 'chance') sub.push('机会卡');
    if (t.type === 'chest') sub.push('命运卡');
    if (t.type === 'tax') sub.push('税费');
    if (t.type === 'go') sub.push('经过或停留可领 $200');
    if (t.type === 'jail') sub.push('探监');
    if (t.type === 'parking') sub.push('安全地带');
    if (t.type === 'gotojail') sub.push('直接送入监狱');
    html += `<p class="m-sub">${sub.join(' · ')}${owner ? ' · 持有者：' + escapeHTML(owner.name) : ''}${GAME.mortgaged[i] ? ' · 已抵押' : ''}</p>`;

    if (t.type === 'prop') {
      const hs = GAME.houses[i] || 0;
      const rows = [
        ['基本租金', t.rent[0]],
        ['同色系齐全', t.rent[0] * 2],
        ['1 栋房屋', t.rent[1]],
        ['2 栋房屋', t.rent[2]],
        ['3 栋房屋', t.rent[3]],
        ['4 栋房屋', t.rent[4]],
        ['旅馆', t.rent[5]]
      ];
      html += `<table class="rent-table">`;
      rows.forEach((r, idx) => {
        const hl = (idx === 0 && hs === 0) || (idx >= 2 && hs === idx - 1);
        html += `<tr class="${hl ? 'hl' : ''}"><td>${r[0]}</td><td>$${r[1]}</td></tr>`;
      });
      html += `</table>`;
      html += `<p class="m-sub">售价 $${t.price} · 每栋房屋造价 $${t.houseCost} · 抵押价 $${Math.floor(t.price / 2)}</p>`;
      if (canManage) {
        html += `<div class="modal-actions">`;
        if (canBuild && hs < 5 && me.money >= t.houseCost && !GAME.mortgaged[i]) {
          html += `<button class="btn primary" data-m="build" data-i="${i}">${hs === 4 ? '建旅馆' : '建房'}（$${t.houseCost}）</button>`;
        }
        if (hs > 0) {
          html += `<button class="btn" data-m="sellHouse" data-i="${i}">拆屋（+$${Math.floor(t.houseCost / 2)}）</button>`;
        }
        if (hs === 0) {
          if (!GAME.mortgaged[i]) html += `<button class="btn" data-m="mortgage" data-i="${i}">抵押（+$${Math.floor(t.price / 2)}）</button>`;
          else html += `<button class="btn" data-m="unmortgage" data-i="${i}">赎回（-$${Math.ceil(t.price * 0.55)}）</button>`;
        }
        html += `</div>`;
        if (!canBuild && hs < 5) html += `<p class="m-sub" style="margin-top:8px">下次踩到这块地时才能建房</p>`;
      }
    } else if (t.type === 'rail') {
      html += `<table class="rent-table">
        <tr><td>拥有 1 座</td><td>$50</td></tr>
        <tr><td>拥有 2 座</td><td>$100</td></tr>
        <tr><td>拥有 3 座</td><td>$200</td></tr>
        <tr><td>拥有 4 座</td><td>$400</td></tr></table>
        <p class="m-sub">售价 $200 · 抵押价 $100</p>`;
      if (canManage) {
        html += `<div class="modal-actions">` + (GAME.mortgaged[i]
          ? `<button class="btn" data-m="unmortgage" data-i="${i}">赎回（-$${Math.ceil(200 * 0.55)}）</button>`
          : `<button class="btn" data-m="mortgage" data-i="${i}">抵押（+$100）</button>`) + `</div>`;
      }
    } else if (t.type === 'util') {
      html += `<table class="rent-table">
        <tr><td>拥有 1 家（骰子点数 ×5）</td><td>$5–30</td></tr>
        <tr><td>拥有 2 家（骰子点数 ×12）</td><td>$12–72</td></tr></table>
        <p class="m-sub">售价 $150 · 抵押价 $75</p>`;
      if (canManage) {
        html += `<div class="modal-actions">` + (GAME.mortgaged[i]
          ? `<button class="btn" data-m="unmortgage" data-i="${i}">赎回（-$${Math.ceil(150 * 0.55)}）</button>`
          : `<button class="btn" data-m="mortgage" data-i="${i}">抵押（+$75）</button>`) + `</div>`;
      }
    }

    html += `<div class="modal-actions"><button class="btn" data-m="close">关闭</button></div>`;
    openModal(html);
  }

  /* ------------------------------------------------ 资产面板（自己 / 别人） */
  const GROUP_NAME = {
    brown: '棕色系', lightblue: '浅蓝系', pink: '粉色系', orange: '橙色系',
    red: '红色系', yellow: '黄色系', green: '绿色系', darkblue: '深蓝系'
  };

  function showAssets(pid) {
    const who = GAME.players.find(p => p.id === (pid || MYID));
    if (!who) return;
    const isMe = who.id === MYID;
    const props = Object.keys(GAME.owner).filter(k => GAME.owner[k] === who.id).map(Number);
    const myTurn = GAME.turnId === MYID && GAME.stage !== 'ended';
    const myPos = (GAME.players.find(p => p.id === MYID) || {}).pos;

    let html = `<h3>${isMe ? '我的资产' : escapeHTML(who.name) + ' 的资产'}</h3>
      <p class="m-sub">现金 $${who.money} · 净值 $${who.netWorth || 0} · ${props.length} 处地产${who.jailCards ? ' · 🎫 出狱许可证 ×' + who.jailCards : ''}</p>`;
    if (!props.length) html += `<p class="m-sub">还没有任何地产</p>`;

    const groups = {};
    props.forEach(i => {
      const t = BOARD[i];
      const g = t.group || t.type;
      (groups[g] = groups[g] || []).push(i);
    });

    Object.keys(groups).forEach(g => {
      const color = GROUPS[g] || '#6b7f75';
      const title = GROUP_NAME[g] || (g === 'rail' ? '交通枢纽' : '公用事业');
      html += `<div class="sec-title"><i style="background:${color}"></i>${title}<span>${groups[g].length}</span></div>`;
      html += `<div class="asset-grid">`;
      groups[g].forEach(i => {
        const t = BOARD[i];
        const hs = GAME.houses[i] || 0;
        const mort = !!GAME.mortgaged[i];
        let ops = '';
        if (isMe && myTurn) {
          if (t.type === 'prop' && myPos === i && GAME.stage === 'awaitEnd' && !mort && hs < 5 && who.money >= t.houseCost) {
            ops += `<button data-m="build" data-i="${i}">建房</button>`;
          }
          if (t.type === 'prop' && hs > 0) ops += `<button data-m="sellHouse" data-i="${i}">拆屋</button>`;
          if (hs === 0) {
            ops += mort
              ? `<button data-m="unmortgage" data-i="${i}">赎回</button>`
              : `<button data-m="mortgage" data-i="${i}">抵押</button>`;
          }
        }
        const ico = hs >= 5 ? '🏨' : hs > 0 ? '🏠'.repeat(hs) : '';
        html += `<div class="asset-card${mort ? ' mort' : ''}" style="--gc:${color}" data-tile="${i}">
            <div class="ac-name">${escapeHTML(t.name)}</div>
            <div class="ac-sub">${mort ? '已抵押' : (hs >= 5 ? '旅馆' : hs > 0 ? hs + ' 栋房屋' : '空地')}</div>
            <div class="ac-ico">${ico}</div>
            ${ops ? `<div class="ac-ops">${ops}</div>` : ''}
          </div>`;
      });
      html += `</div>`;
    });

    html += `<div class="modal-actions"><button class="btn" data-m="close">关闭</button></div>`;
    openModal(html);
  }

  /* ------------------------------------------------ 交易 */
  function showTrade() {
    const others = GAME.players.filter(p => p.id !== MYID && p.alive);
    if (!others.length) return toast('没有可交易的玩家');
    const me = GAME.players.find(p => p.id === MYID);
    const mine = Object.keys(GAME.owner).filter(k => GAME.owner[k] === MYID && !(GAME.houses[k] > 0)).map(Number);
    const target = others[0].id;
    const theirs = Object.keys(GAME.owner).filter(k => GAME.owner[k] === target && !(GAME.houses[k] > 0)).map(Number);

    let html = `<h3>发起交易</h3><p class="m-sub">只能交换没有房屋的地产</p>
      <select id="tradeTarget">${others.map(p => `<option value="${p.id}">${escapeHTML(p.name)}（$${p.money}）</option>`).join('')}</select>
      <div class="section-title">我给出</div>
      <div class="chips" id="giveChips">${mine.map(i => `<span class="chip" data-i="${i}"><i class="c" style="background:${GROUPS[BOARD[i].group] || '#666'}"></i>${escapeHTML(BOARD[i].name)}</span>`).join('') || '<span style="font-size:12px;color:#8fa296">无可用地产</span>'}</div>
      <div class="money-row"><span>现金</span><input id="giveMoney" type="number" min="0" value="0"><span>最多 $${me.money}</span></div>
      <div class="section-title">我要得到</div>
      <div class="chips" id="wantChips"></div>
      <div class="money-row"><span>现金</span><input id="wantMoney" type="number" min="0" value="0"></div>
      <div class="modal-actions">
        <button class="btn" data-m="close">取消</button>
        <button class="btn primary" data-m="tradeSend">发送交易</button>
      </div>`;
    openModal(html);

    const chips = $('#giveChips');
    if (chips) chips.addEventListener('click', e => {
      const c = e.target.closest('.chip');
      if (c) c.classList.toggle('on');
    });

    const renderWant = () => {
      const tid = $('#tradeTarget').value;
      const list = Object.keys(GAME.owner).filter(k => GAME.owner[k] === tid && !(GAME.houses[k] > 0)).map(Number);
      const box = $('#wantChips');
      box.innerHTML = list.map(i => `<span class="chip" data-i="${i}"><i class="c" style="background:${GROUPS[BOARD[i].group] || '#666'}"></i>${escapeHTML(BOARD[i].name)}</span>`).join('') || '<span style="font-size:12px;color:#8fa296">对方没有可交易的地产</span>';
      box.onclick = e => {
        const c = e.target.closest('.chip');
        if (c) c.classList.toggle('on');
      };
    };
    renderWant();
    $('#tradeTarget').addEventListener('change', renderWant);
  }

  function sendTrade() {
    const target = $('#tradeTarget').value;
    const giveProps = [...document.querySelectorAll('#giveChips .chip.on')].map(c => Number(c.dataset.i));
    const wantProps = [...document.querySelectorAll('#wantChips .chip.on')].map(c => Number(c.dataset.i));
    const giveMoney = Number($('#giveMoney').value) || 0;
    const wantMoney = Number($('#wantMoney').value) || 0;
    doAct({ type: 'offerTrade', target, giveProps, wantProps, giveMoney, wantMoney });
    closeModal();
  }

  function maybeTrade() {
    if (!GAME || !GAME.trade) return;
    const tr = GAME.trade;
    if (tr.to !== MYID) return;
    if (tradeShownId === tr.id) return;
    tradeShownId = tr.id;
    const from = GAME.players.find(p => p.id === tr.from);
    const nameOf = i => BOARD[i].name;
    let html = `<h3>收到交易请求</h3><p class="m-sub">来自 ${escapeHTML(from ? from.name : '对手')}</p>
      <div class="section-title">对方给出</div>
      <div style="font-size:13px;color:#c8d6cd;line-height:1.8">
        ${tr.giveMoney ? `现金 $${tr.giveMoney}<br>` : ''}
        ${tr.giveProps.map(i => '「' + escapeHTML(nameOf(i)) + '」').join(' ') || ''}
        ${!tr.giveMoney && !tr.giveProps.length ? '（无）' : ''}
      </div>
      <div class="section-title">对方想要</div>
      <div style="font-size:13px;color:#c8d6cd;line-height:1.8">
        ${tr.wantMoney ? `现金 $${tr.wantMoney}<br>` : ''}
        ${tr.wantProps.map(i => '「' + escapeHTML(nameOf(i)) + '」').join(' ') || ''}
        ${!tr.wantMoney && !tr.wantProps.length ? '（无）' : ''}
      </div>
      <div class="modal-actions">
        <button class="btn" data-m="declineTrade">拒绝</button>
        <button class="btn primary" data-m="acceptTrade">同意</button>
      </div>`;
    openModal(html);
  }

  $('#players').addEventListener('click', e => {
    const card = e.target.closest('.pcard');
    if (!card || !GAME) return;
    showAssets(card.dataset.pid);
  });

  /* ------------------------------------------------ 记录（移动端） */
  $('#logBtn').addEventListener('click', () => {
    const html = `<h3>对局记录</h3>` + (GAME ? GAME.logs.map(l => `<p class="${l.type}" style="margin:3px 0;font-size:13px">${escapeHTML(l.text)}</p>`).join('') : '') +
      `<div class="modal-actions"><button class="btn" data-m="close">关闭</button></div>`;
    openModal(html);
  });

  /* ------------------------------------------------ 聊天 */
  function sendChat() {
    const inp = $('#chatInput');
    const text = inp.value.trim();
    if (!text) return;
    send({ t: 'chat', text });
    inp.value = '';
  }
  $('#chatSend').addEventListener('click', sendChat);
  $('#chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); });

  /* ------------------------------------------------ 大厅交互 */
  $('#createBtn').addEventListener('click', () => {
    const name = ($('#nameInput').value || '').trim() || '玩家' + Math.floor(Math.random() * 900 + 100);
    pendingName = name;
    session = { name };
    send({ t: 'create', name });
  });

  $('#joinBtn').addEventListener('click', () => {
    const code = ($('#codeInput').value || '').trim().toUpperCase();
    if (code.length !== 4) return toast('请输入 4 位房间号');
    const name = ($('#nameInput').value || '').trim() || '玩家' + Math.floor(Math.random() * 900 + 100);
    pendingName = name;
    session = { name };
    send({ t: 'join', code, name });
  });

  $('#startBtn').addEventListener('click', () => send({ t: 'start' }));

  $('#cashChips').addEventListener('click', e => {
    const chip = e.target.closest('[data-cash]');
    if (!chip || chip.classList.contains('locked')) return;
    send({ t: 'setting', startingCash: Number(chip.dataset.cash) });
  });

  $('#codeInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('#joinBtn').click(); });
  $('#nameInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('#createBtn').click(); });

  function escapeHTML(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* ------------------------------------------------ 启动 */
  $('#nameInput').value = localStorage.getItem('mp_name') || '';
  const urlRoom = new URLSearchParams(location.search).get('room');
  if (urlRoom) $('#codeInput').value = urlRoom.toUpperCase();

  // 断线重进：同一房间直接带着凭证重连
  try {
    const saved = JSON.parse(localStorage.getItem('mp_sess') || 'null');
    if (saved && saved.code && (!urlRoom || urlRoom.toUpperCase() === saved.code)) {
      session = saved;
      pendingName = saved.name;
    }
  } catch { }

  /* 调试/排查用的小接口（不影响玩法） */
  window.__mp = {
    get room() { return ROOM; },
    get game() { return GAME; },
    get me() { return MYID; },
    showAssets, showTile
  };

  connect();
})();