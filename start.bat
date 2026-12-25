@echo off
rem Dobro Poltavy: installs the parser library on the first start, then runs the server and opens the browser.
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto nonode

if exist "node_modules\cheerio" goto run
echo First start: installing the parser library, this takes about a minute...
call npm install --omit=dev --no-audit --no-fund
if errorlevel 1 goto noinstall

:run
node server\index.js --open
pause
exit /b

:nonode
echo Node.js is not installed. Download the LTS version from https://nodejs.org, install it and run this file again.
start "" https://nodejs.org
pause
exit /b 1

:noinstall
echo Installation failed. Check the internet connection and run this file again.
pause
exit /b 1
