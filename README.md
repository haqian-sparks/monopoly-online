# 大富翁 · 联机版 Monopoly Online

一个跑在浏览器里、支持最多 6 人实时联机的大富翁。服务端是权威裁判（防作弊），客户端纯 HTML/CSS/JS，无需构建。

**永久在线地址：https://monopoly-online-7b4r.onrender.com**（部署在 Render 免费实例，电脑关机也能玩；闲置 15 分钟后首位访问者需等约 50 秒唤醒）

## 一、本机启动

**不需要安装 Node.js。** 运行环境已经打包在 `runtime\node\` 里，双击 `start.bat` 就行：

1. 双击 `start.bat`
2. 浏览器自动打开 `http://localhost:3000`
3. 一位玩家点「创建房间」，拿到 4 位房号（例如 `HYDP`）
4. 其他人在同一网址输入房号、填昵称加入，房主点「开始游戏」（2–6 人）

`start.bat` 会优先用自带的 `runtime\node\node.exe`，找不到才回落到系统安装的 node。

## 二、朋友怎么进来

**同一 WiFi（最稳，什么都不用配）**

把本机内网地址发给对方，例如 `http://192.168.1.119:3000`。想看自己的内网 IP，在游戏窗口里执行 `ipconfig` 找「IPv4 地址」。前提是你的网络配置文件是「专用网络」（Windows 默认可能已经把专用网络的防火墙关了，能通就直接用）。

**异地（走公网隧道）**

双击 `tunnel.bat`，等约 10 秒，窗口里会出现一行

```
https://xxxx-xxxx.trycloudflare.com
```

把这个网址发给朋友。要点：

- 必须先 `start.bat` 把游戏开着，`tunnel.bat` 会检查
- 两个窗口都别关，关掉隧道就断
- 每次重启网址会变，变了重新发一次
- 如果出现 `429`，是 Cloudflare 对免费快速隧道的限流，等 1–2 分钟再双击一次；连续失败会自动切到备用 ssh 通道（速度较慢，但能连）

**长期固定网址**

想让朋友随时能进、不依赖你的电脑开机，用下面方案 B 或 C。

**方案 B：云服务器长期部署（网址固定，24 小时可用）**

任意一台有公网 IP 的服务器（阿里云 / 腾讯云轻量都行）：

```bash
# 装 Node 20+
git clone / scp 整个 monopoly 目录上去
cd monopoly
npm install --omit=dev
PORT=3000 node server.js        # 先跑起来，确认 curl localhost:3000/health
```

用 pm2 守护，再套一层 nginx 反代（WebSocket 需要 upgrade 头）：

```nginx
server {
  listen 80;
  server_name your.domain.com;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
  }
}
```

或者直接用 Docker：

```bash
docker build -t monopoly .
docker run -d -p 3000:3000 --name monopoly monopoly
```

**方案 C：免费 PaaS（Render / Railway）**

仓库里已放 `render.yaml`，推到 GitHub 后在 Render 里选 "New → Blueprint"，指向这个仓库即可，自动 `npm install` + `node server.js`，并分配一个 `https://xxx.onrender.com` 地址。免费实例闲置会休眠，第一位访问者唤醒需要等十几秒。

## 三、规则实现

- **棋盘**：40 格中国城市主题。22 块地产分 8 个色系、4 条高铁、2 家公用事业、4 个角（起点 / 监狱 / 免费停车 / 入狱）、6 张卡格、2 个税格
- **起始资金**：房主在等待室可选 `$800 紧张 / $1000 标准 / $1500 宽松 / $2000 富裕`，默认 $1000。全盘地产总价 $5690，选 $1000 时 4 人合计 $4000 是买不下全盘的，会形成真实争夺；想速战速决选 $800，想慢慢经营选 $1500+
- **移动**：双骰，掷出双数可再走一次，连续三次双数直接入狱
- **买地**：落在无主地产可选择买下，或者「不买」直接结束（**已取消空地拍卖**）
- **租金**：基础租金较高（约为经典值的 2.6 倍），同色系集齐时再翻倍；高铁按持有条数 50/100/200/400；公用事业按骰子点数 ×5 或 ×12
- **盖房**：**不再要求同色系齐全**，只要在自己回合里**踩到自己买下的地块**就能建一栋，最多 4 房 + 1 旅馆；卖房按半价回收，随时可以拆
- **抵押**：可抵押换现金（地价的 50%），赎回需付 10% 利息；抵押中的地产不收租
- **机会 / 命运**：各 15 张，含前进、后退、直接入狱、出狱卡、收付款、按人头收付、维修费
- **监狱**：交 $50 罚金、用出狱卡、或掷双数出狱，第三次失败强制交钱出狱
- **交易**：玩家之间可现金 + 地产互换，带房屋的地产不能交易
- **破产**：现金不足时自动进入偿债流程，可卖房、抵押、向对手变卖；资不抵债则破产，资产转给债权方（或收归银行），最后存活者获胜
- **观战**：链接后加 `?watch=房号` 即可围观，不占玩家位

## 三·五、界面上做过的事

- 所有玩家固定排在最下方一条，谁在回合中被金色高亮；点任意玩家卡片可查看他的全部地产
- 出狱许可证在玩家条上用 🎫 标出来，谁有几张一眼可见
- 已买地块整块染上主人的颜色（右上角还有小旗），同色系仍用内边一侧的色条区分
- 棋子放大、回合中的棋子会脉动；掷完骰子会一格一格走过去（不是瞬移）
- 手机端棋盘铺满屏幕宽度，支持双指放大；对局记录移到棋盘下方
- 资产面板按色系分组，用整张彩色卡片展示，房屋/旅馆和抵押状态直接标在卡片上

## 四、目录结构

```
monopoly/
├── server.js              服务端：棋盘数据、规则引擎、房间与 WebSocket
├── public/
│   ├── index.html         大厅 / 等待室 / 对局三屏
│   ├── style.css          全部样式（含移动端适配）
│   └── game.js            前端逻辑：连接、渲染、棋子动画、弹窗
├── runtime\node\          随包附带的 Node 运行环境（不用另装）
├── cloudflared.exe        Cloudflare 隧道工具
├── test/
│   ├── sim.js             自动对战机器人（node test/sim.js 4 1500）
│   ├── joinbots.js        陪练机器人（node test/joinbots.js new 4）
│   ├── shot.js            无头 Chrome 截图（node test/shot.js <url> <w> <h> <out>）
│   ├── check_cash.js      起始资金设置校验
│   └── check_public.js    公网 WebSocket 连通校验
├── start.bat              本机启动
├── tunnel.bat             临时公网隧道（ssh，免安装）
├── tunnel.ps1             同上，PowerShell 版
├── Dockerfile
└── render.yaml
```

## 五、常见问题

**朋友打不开 / 一直转圈**
先确认隧道窗口还开着，网址是不是重启后变了。局域网内可以试 `http://<你的内网IP>:3000`，如果这个能通、公网隧道不通，说明是隧道进程掉了。

**中途刷新页面会掉线吗**
不会。昵称和房号存在 localStorage，刷新后自动重连回原座位，棋盘和资产都在。

**能不能改地价 / 加格数**
棋盘数据在 `server.js` 顶部的 `BOARD` 数组里，一格一个对象（`type`、`name`、`price`、`rent`、`color`、`house`）。改完重启服务即可，前端会跟着棋盘数据自动重绘。