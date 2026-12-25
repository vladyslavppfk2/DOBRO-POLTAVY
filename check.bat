@echo off
rem Checks every source site and opens the report (check.txt).
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto nonode

if exist "node_modules\cheerio" goto run
echo Installing the parser library...
call npm install --omit=dev --no-audit --no-fund

:run
echo Reading the source sites, please wait...
node server\check.js > check.txt 2>&1
start "" notepad check.txt
exit /b

:nonode
echo Node.js is not installed. Run start.bat first.
pause
exit /b 1
