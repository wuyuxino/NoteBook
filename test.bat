@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo == NoteBook 服务端冒烟测试 ==
echo.
"%~dp0node.exe" --test "%~dp0tests\server.test.js"
echo.
echo 退出码：%ERRORLEVEL%  （0 = 全绿）
pause
