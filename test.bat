@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo == NoteBook 服务端冒烟测试 ==
echo.
"%~dp0node.exe" --test "%~dp0tests\server.test.js"
set SERVER_RC=%ERRORLEVEL%
echo.
echo == NoteBook 排版纯函数测试 ==
echo.
"%~dp0node.exe" --test "%~dp0tests\tidy.test.js"
set TIDY_RC=%ERRORLEVEL%
echo.
echo == NoteBook 前端 UI 冒烟测试（会用系统 Chrome/Edge 开一个无头窗口，约 20 秒）==
echo.
"%~dp0node.exe" --test "%~dp0tests\ui.test.js"
set UI_RC=%ERRORLEVEL%
echo.
echo 服务端退出码：%SERVER_RC%   排版退出码：%TIDY_RC%   前端退出码：%UI_RC%   （0 = 全绿）
pause