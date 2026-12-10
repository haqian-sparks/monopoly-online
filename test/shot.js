/* 用 CDP 在无头 Chrome 里量布局并截图
   用法：node test/shot.js <url> <width> <height> <outfile> */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const URL_ = process.argv[2] || 'http://localhost:3000/';
const W = Number(process.argv[3] || 1440);
const H = Number(process.argv[4] || 900);
const OUT = process.argv[5] || 'shot.png';
const SCALE = Number(process.argv[6] || 1);

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profile = path.join(os.tmpdir(), 'cdp-prof-' + Date.now());
const port = 9333;

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  `--window-size=${W},${H}`, 'about:blank'
], { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find(t => t.type === 'page');
      if (page) return page;
    } catch { }
    await sleep(250);
  }
  throw new Error('无法连接 Chrome 调试端口');
}

(async () => {
  const target = await getTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  ws.on('message', d => {
    const m = JSON.parse(d.toString());
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
    }
  });
  await new Promise(r => ws.on('open', r));

  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: SCALE, mobile: false });
  await send('Page.navigate', { url: URL_ });
  await sleep(2500);

  const evalJS = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    return r.result.value;
  };

  const metrics = await evalJS(`(() => {
    const q = s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return {x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height)}; };
    return {
      vw: innerWidth, vh: innerHeight,
      docH: document.documentElement.scrollHeight,
      bodyH: document.body.scrollHeight,
      scrollY: window.scrollY,
      app: q('#app'), game: q('.game'), wrap: q('.board-wrap'), board: q('#board'), side: q('.side'), center: q('#center'),
      gameStyle: (() => { const e = document.querySelector('.game'); if(!e) return null; const c = getComputedStyle(e); return {pos: c.position, display: c.display, cols: c.gridTemplateColumns, rows: c.gridTemplateRows, h: c.height, align: c.alignItems, overflow: c.overflow}; })()
    };
  })()`);
  console.log(JSON.stringify(metrics, null, 2));

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.resolve(OUT), Buffer.from(shot.data, 'base64'));
  console.log('saved', OUT);

  ws.close();
  chrome.kill();
  process.exit(0);
})().catch(e => { console.error(e); chrome.kill(); process.exit(1); });