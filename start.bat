@echo off
chcp 65001 >nul
title 大富翁联机版
cd /d "%~dp0"

set "NODE=%~dp0runtime\node\node.exe"
if exist "%NODE%" goto run
where node >nul 2>nul
if errorlevel 1 goto nonode
set "NODE=node"

:run
echo.
echo   大富翁联机版启动中...
echo   本机地址 http://localhost:3000
echo   关掉这个窗口就等于关掉游戏服务。
echo.
start "" cmd /c "timeout /t 2 >nul & start "" http://localhost:3000"
"%NODE%" server.js
echo.
echo 服务已停止。按任意键关闭。
pause >nul
exit /b

:nonode
echo.
echo   找不到运行环境。
echo   正常情况下 runtime\node\node.exe 就是运行环境，
echo   如果它不见了，说明文件夹没拷全，请整份拷贝 monopoly 目录。
echo.
pause