@echo off
chcp 65001 >nul
title 公网隧道 - 窗口里出现 https 网址就发给朋友
cd /d "%~dp0"

tasklist /fi "imagename eq node.exe" | find /i "node.exe" >nul
if errorlevel 1 (
  echo.
  echo   [!] 游戏服务还没启动，请先双击 start.bat
  echo.
  pause
  exit /b
)

echo.
echo   正在申请公网地址，一般 5-20 秒...
echo   看到 https://xxxx.trycloudflare.com 这一行就成功了，
echo   把它发给朋友，任何地方都能打开。
echo.
echo   这个窗口不能关。关掉网址就失效。
echo   每次重开网址都会变，变了重新发一次。
echo.

set /a n=1
:again
cloudflared.exe tunnel --url http://localhost:3000 --no-autoupdate
if %n% GEQ 6 goto giveup
set /a n+=1
echo.
echo   这次没连上（Cloudflare 免费通道限流 429 是常见的），
echo   20 秒后自动重试，第 %n% 次...
timeout /t 20 >nul
echo.
goto again

:giveup
echo.
echo   连续 6 次都没连上。
echo   说明 Cloudflare 免费通道此刻对你这条线路限流比较严。
echo   过几分钟再双击一次通常就好了；或者改用固定网址方案（见 README）。
echo.
pause