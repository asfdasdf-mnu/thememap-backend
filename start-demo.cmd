@echo off
setlocal
cd /d "%~dp0"
where npm.cmd >nul 2>&1
if errorlevel 1 goto node_missing
call npm.cmd --prefix frontend ci
if errorlevel 1 goto frontend_fail
call npm.cmd --prefix frontend run build
if errorlevel 1 goto frontend_fail
if not exist ".venv\Scripts\python.exe" (
  python -m venv .venv
  if errorlevel 1 goto fail
)
.venv\Scripts\python.exe -m pip install -r requirements.lock.txt
if errorlevel 1 goto fail
if /i "%~1"=="semiconductor" goto semiconductor
.venv\Scripts\python.exe -m app.migrate
if errorlevel 1 goto fail
.venv\Scripts\python.exe -m app.seed
if errorlevel 1 goto fail
goto serve
:semiconductor
.venv\Scripts\python.exe -m app.semiconductor_demo
if errorlevel 1 goto fail
set "DATABASE_URL=sqlite:///./.local/semiconductor-demo.db"
:serve
echo ThemeMap: http://127.0.0.1:8000/explore/
echo API docs: http://127.0.0.1:8000/docs
.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
goto end
:node_missing
echo Node.js 22.12 or newer is required. Install it and open start-demo.cmd again.
pause
exit /b 1
:frontend_fail
echo Frontend build failed. See the npm error above.
pause
exit /b 1
:fail
echo Setup failed. See error above. Python 3.11 and internet access are required.
pause
:end
