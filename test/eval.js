/* 在无头 Chrome 里打开页面并执行一段 JS，打印结果
   用法：node test/eval.js <url> <width> <height> "<js表达式>" */
'use strict';
const { spawn } = require('child_process');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const URL_ = process.argv[2] || 'http://localhost:3000/';
const W = Number(process.argv[3] || 1440);
const H = Number(process.argv[4] || 900);
const EXPR = process.argv[5] || '1';
const SHOT = process.argv[6] || '';

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profile = path.join(os.tmpdir(), 'cdp-eval-' + Date.now());
const port = 9334;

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
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL_ });
  await sleep(3000);
  const r = await send('Runtime.evaluate', { expression: EXPR, returnByValue: true, awaitPromise: true });
  console.log(JSON.stringify(r.result.value, null, 2));
  if (r.exceptionDetails) console.log('EXCEPTION', JSON.stringify(r.exceptionDetails));
  if (SHOT) {
    await sleep(700);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    require('fs').writeFileSync(path.resolve(SHOT), Buffer.from(shot.data, 'base64'));
    console.log('saved', SHOT);
  }
  ws.close();
  chrome.kill();
  process.exit(0);
})().catch(e => { console.error(e); chrome.kill(); process.exit(1); });