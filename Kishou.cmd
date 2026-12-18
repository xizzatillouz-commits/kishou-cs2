@echo off
cd /d "%~dp0"
echo Kishou CS2 Studio
echo Admin key: %LOCALAPPDATA%\OrbitFrag\admin.txt
node -e "fetch('http://127.0.0.1:4317/health').then(r=>r.json()).then(x=>process.exit(x.service==='Kishou CS2'?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
 start "" http://127.0.0.1:4317
 exit /b
)
if not exist node_modules\express call npm.cmd ci
if not exist node_modules\express (
 pause
 exit /b 1
)
start "" http://127.0.0.1:4317
call npm.cmd start
pause
