@echo off
setlocal
cd /d "%~dp0"
if not exist "backend\.venv\Scripts\python.exe" ( echo Run setup.bat first. & pause & exit /b 1 )
if not exist "frontend\node_modules" ( echo Run setup.bat first. & pause & exit /b 1 )
rem Uses its own database (backend\data\demo.db). Your real records are never touched.
set "DATABASE_URL=sqlite:///./data/demo.db"
set "DEMO_MODE=true"
pushd backend
.venv\Scripts\python.exe manage.py seed-demo
popd
echo Starting the API on port 8000 and the app on port 8081. Close the two new windows to stop.
start "Clinic API" /d "%~dp0backend" cmd /k ".venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000"
start "Clinic app" /d "%~dp0frontend" cmd /k "npm run web"
