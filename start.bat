@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"
title 圣诞魔法 · 手势圣诞树

if not exist "index.html" (
  echo.
  echo [X] 没找到 index.html
  echo     请把 start.bat 放回圣诞树文件夹，和 index.html 放在一起再双击。
  echo.
  pause
  exit /b 1
)

rem ---- 1. find browser: Edge first, then Chrome ----
set "BROWSER="
for %%P in (
  "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
  "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
  "%LocalAppData%\Microsoft\Edge\Application\msedge.exe"
  "%ProgramFiles%\Google\Chrome\Application\chrome.exe"
  "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
  "%LocalAppData%\Google\Chrome\Application\chrome.exe"
) do (
  if not defined BROWSER if exist "%%~P" set "BROWSER=%%~P"
)
if not defined BROWSER for /f "delims=" %%B in ('where msedge 2^>nul') do if not defined BROWSER set "BROWSER=%%B"
if not defined BROWSER for /f "delims=" %%B in ('where chrome 2^>nul') do if not defined BROWSER set "BROWSER=%%B"

if not defined BROWSER (
  echo.
  echo [X] 没找到 Edge 或 Chrome。
  echo     手势需要 Edge ^(Windows 自带^) 或 Chrome 才能运行。
  echo     现在改用默认浏览器打开：页面能看，但手势不可用。
  echo.
  start "" "index.html"
  pause
  exit /b 1
)

echo.
echo   正在打开圣诞树，请稍等 ...
echo.

set "PROFILE=%TEMP%\xmastree-browser"
if not exist "%PROFILE%" mkdir "%PROFILE%" >nul 2>nul

rem ---- 2. launch via PowerShell with a file:/// URI ----
rem A non-ASCII folder path can be mangled by the console code page, so the
rem browser receives a broken address and silently exits. Building a proper
rem percent-encoded file URI avoids that and fixes the silent-close problem.
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$page = Join-Path (Get-Location).Path 'index.html';" ^
  "$uri  = ([uri]::new($page)).AbsoluteUri;" ^
  "$b    = $env:BROWSER;" ^
  "$prof = $env:PROFILE;" ^
  "try {" ^
  "  Start-Process -FilePath $b -ArgumentList @('--allow-file-access-from-files','--new-window','--no-first-run','--no-default-browser-check','--window-size=1440,900',('--user-data-dir=' + $prof),$uri) -ErrorAction Stop;" ^
  "  Start-Sleep -Milliseconds 1800;" ^
  "  exit 0" ^
  "} catch {" ^
  "  Write-Host ('[!] ' + $_.Exception.Message);" ^
  "  exit 1" ^
  "}"

if errorlevel 1 (
  echo.
  echo [!] 用原来的配置没打开成功，换一个干净的浏览器配置重试 ...
  powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "$page = Join-Path (Get-Location).Path 'index.html';" ^
    "$uri  = ([uri]::new($page)).AbsoluteUri;" ^
    "$prof = Join-Path $env:TEMP ('xmastree-' + [guid]::NewGuid().ToString('N').Substring(0,8));" ^
    "$b    = $env:BROWSER;" ^
    "Start-Process -FilePath $b -ArgumentList @('--allow-file-access-from-files','--new-window','--no-first-run',('--user-data-dir=' + $prof),$uri)"
  if errorlevel 1 (
    echo.
    echo [X] 自动打开失败，改用系统默认方式打开 ...
    start "" "index.html"
    echo     页面应该能打开了，但没有手势。
    echo     想用手势请安装或修复 Edge / Chrome 后，再双击 start.bat。
    echo.
    pause
    exit /b 1
  )
)

echo   已发出打开指令。
echo.
echo   * 第一次会问摄像头权限，点「允许」就能用手势
echo   * 这个黑窗口可以直接关掉，不影响页面
echo.
ping -n 4 127.0.0.1 >nul
exit /b 0
