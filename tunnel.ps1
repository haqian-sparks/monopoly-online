# 让异地朋友也能玩（临时公网隧道）
# 用 ssh -R 把本机 3000 端口暴露到公网，不需要装任何软件（Windows 10+ 自带 OpenSSH）。
# 用法：
#   1. 先启动 server.js
#   2. 运行本脚本（或 tunnel.bat）
#   3. 窗口里出现 https://xxxxxx.app.lhr.life 这个网址，发给朋友即可
#   4. 本窗口保持开启；关掉后网址失效，重开会拿到新网址

Write-Host "正在建立公网隧道..." -ForegroundColor Cyan
Write-Host "成功后请把窗口里 https://xxxxxx.app.lhr.life 这一行发给朋友`n" -ForegroundColor DarkGray

ssh -T -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes -R 80:localhost:3000 nokey@localhost.run