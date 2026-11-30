@echo off
chcp 936 >nul 2>nul
setlocal EnableExtensions
cd /d "%~dp0"
title 圣诞魔法 · 手势圣诞树

rem ================================================================
rem  重要：本文件必须保存为 GBK 编码。
rem  存成 UTF-8 再 chcp 65001，cmd 读批处理会行错位，把注释尾段当命令执行，
rem  在别人电脑上表现为「双击后窗口闪一下就没了，浏览器也没起来」。
rem ================================================================
rem  自检：start.bat --noopen   只打印将要执行的命令，不开浏览器
rem ================================================================
set "NOOPEN="
if /i "%~1"=="--noopen" set "NOOPEN=1"

set "LOG=%~dp0start.log"
>"%LOG%" echo [%DATE% %TIME%] 启动
>>"%LOG%" echo 目录=%CD%

if not exist "index.html" (
  echo.
  echo [X] 没找到 index.html
  echo     请把 start.bat 放回圣诞树文件夹，和 index.html 放在一起再双击。
  echo.
  pause
  exit /b 1
)

rem 这三个变量在部分系统上不存在。必须先兜底成字面值，否则下面的 for 列表里
rem 会出现一个裸的右括号，整段脚本语法报错，窗口一闪就没。
set "PF=%ProgramFiles%"
if not defined PF set "PF=C:\Program Files"
set "PF86=%ProgramFiles(x86)%"
if not defined PF86 set "PF86=C:\Program Files (x86)"
set "LAD=%LocalAppData%"
if not defined LAD set "LAD=%USERPROFILE%\AppData\Local"

call :find_browser
>>"%LOG%" echo 浏览器=%BROWSER%
if not defined BROWSER goto :no_browser

rem 地址：反斜杠换正斜杠，再拼随机串防缓存。用 %RANDOM% 而不是日期，
rem 免得不同地区日期格式里的空格和斜杠把地址拼坏。
set "FP=%~dp0index.html"
set "FP=%FP:\=/%"
set "URL=file:///%FP%?fresh&v=%RANDOM%%RANDOM%%RANDOM%"

rem 浏览器配置目录必须是纯 ASCII 路径。中文用户名下 %TEMP% 形如
rem C:\Users\张三\AppData\Local\Temp，这个路径塞进命令行后会被参数解析弄坏。
set "PROF=%PUBLIC%\xmastree-browser"
if not defined PUBLIC set "PROF=%TEMP%\xmastree-browser"
if not exist "%PROF%" mkdir "%PROF%" >nul 2>nul
if not exist "%PROF%" set "PROF=%TEMP%\xmastree-browser"
if not exist "%PROF%" mkdir "%PROF%" >nul 2>nul
>>"%LOG%" echo 配置目录=%PROF%

echo.
echo   正在打开圣诞树，请稍等 ...
echo.

if defined NOOPEN goto :dry

call :count_browser
set "N0=%CNT%"

rem ---------- 方案 1：cmd 直接调用浏览器，不经过 PowerShell ----------
start "" "%BROWSER%" --allow-file-access-from-files --new-window --no-first-run --no-default-browser-check --window-size=1440,900 "--user-data-dir=%PROF%" "%URL%"
>>"%LOG%" echo 方案1 已发出 start
call :wait_count
if %CNT% GTR %N0% goto :opened

rem ---------- 方案 2：交给 PowerShell，换一个全新配置目录 ----------
echo   [!] 第一下没起来，换个方式再试 ...
>>"%LOG%" echo 方案2 启动
set "PS1=%TEMP%\xmastree_open.ps1"
set "XB_PROF=%TEMP%\xmastree-%RANDOM%"
> "%PS1%" echo $ErrorActionPreference = 'Stop'
>>"%PS1%" echo try {
>>"%PS1%" echo   $a = '--allow-file-access-from-files --new-window --no-first-run --no-default-browser-check --window-size=1440,900'
>>"%PS1%" echo   $a = $a + ' --user-data-dir="' + $env:XB_PROF + '"'
>>"%PS1%" echo   $a = $a + ' "' + $env:XB_URL + '"'
>>"%PS1%" echo   Start-Process -FilePath $env:XB_BROWSER -ArgumentList $a -ErrorAction Stop
>>"%PS1%" echo   exit 0
>>"%PS1%" echo } catch {
>>"%PS1%" echo   Write-Host $_.Exception.Message
>>"%PS1%" echo   exit 1
>>"%PS1%" echo }
set "XB_BROWSER=%BROWSER%"
set "XB_URL=%URL%"
powershell -NoProfile -ExecutionPolicy Bypass -File "%PS1%" >>"%LOG%" 2>&1
if errorlevel 1 (>>"%LOG%" echo 方案2 返回失败)
call :wait_count
if %CNT% GTR %N0% goto :opened

rem ---------- 方案 3：交给系统默认浏览器 ----------
rem 手势多半用不了，但页面一定打得开，比什么都不发生强
>>"%LOG%" echo 方案3 改用默认浏览器
echo.
echo   [!] 没能在 Edge / Chrome 里打开，改用系统默认浏览器。
echo       页面能正常看，但手势可能不可用。
echo       想用手势，请先修好 Edge（Windows 自带）或 Chrome，再双击 start.bat。
echo.
start "" "%~dp0index.html"
pause
exit /b 1

:opened
>>"%LOG%" echo 成功
echo.
echo   已打开。
echo   * 第一次会问摄像头权限，点「允许」就能用手势
echo   * 这个黑窗口可以直接关掉，不影响页面
echo.
ping -n 4 127.0.0.1 >nul
exit /b 0

:no_browser
>>"%LOG%" echo 未找到 Edge / Chrome
echo.
echo [X] 没找到 Edge 或 Chrome。
echo     手势需要 Edge（Windows 自带）或 Chrome 才能运行。
echo     现在改用默认浏览器打开：页面能看，但手势不可用。
echo.
start "" "%~dp0index.html"
pause
exit /b 1

:dry
echo   [dry] 浏览器   = "%BROWSER%"
echo   [dry] 配置目录 = "%PROF%"
echo   [dry] 地址     = "%URL%"
exit /b 0

rem ================================================================
rem  子过程
rem ================================================================

:find_browser
set "BROWSER="
rem 先查注册表登记的安装路径，能覆盖装到非默认目录的情况
for %%K in (
  "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe"
  "HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe"
  "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe"
  "HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe"
) do if not defined BROWSER call :reg_lookup %%K
if defined BROWSER goto :eof
rem 再按常见安装位置找
for %%P in (
  "%PF86%\Microsoft\Edge\Application\msedge.exe"
  "%PF%\Microsoft\Edge\Application\msedge.exe"
  "%LAD%\Microsoft\Edge\Application\msedge.exe"
  "%PF%\Google\Chrome\Application\chrome.exe"
  "%PF86%\Google\Chrome\Application\chrome.exe"
  "%LAD%\Google\Chrome\Application\chrome.exe"
) do if not defined BROWSER if exist "%%~P" set "BROWSER=%%~P"
if defined BROWSER goto :eof
rem 最后从 PATH 里找
for %%A in (msedge.exe chrome.exe) do if not defined BROWSER call :path_lookup %%A
goto :eof

:reg_lookup
for /f "tokens=2,*" %%A in ('reg query "%~1" /ve 2^>nul ^| findstr /i "REG_"') do (
  if not defined BROWSER set "CAND=%%B"
)
if not defined CAND goto :eof
set "CAND=%CAND:"=%"
if exist "%CAND%" set "BROWSER=%CAND%"
set "CAND="
goto :eof

:path_lookup
for /f "delims=" %%B in ('where %~1 2^>nul') do if not defined BROWSER if exist "%%~B" set "BROWSER=%%~B"
goto :eof

:count_browser
set "CNT=0"
for /f %%C in ('tasklist /fi "IMAGENAME eq msedge.exe" /nh 2^>nul ^| findstr /i /c:"msedge.exe"') do set /a CNT+=1
for /f %%C in ('tasklist /fi "IMAGENAME eq chrome.exe" /nh 2^>nul ^| findstr /i /c:"chrome.exe"') do set /a CNT+=1
goto :eof

:wait_count
ping -n 4 127.0.0.1 >nul
call :count_browser
goto :eof
