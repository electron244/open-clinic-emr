@echo off
setlocal
cd /d "%~dp0"
if not exist "backend\.venv\Scripts\python.exe" ( echo Run setup.bat first. & pause & exit /b 1 )
if not exist "frontend\node_modules" ( echo Run setup.bat first. & pause & exit /b 1 )
rem First run: the "Clinic API" window shows the setup code you need for creating the clinic owner.
echo Starting the API on port 8000 and the app on port 8081. Close the two new windows to stop.
start "Clinic API" /d "%~dp0backend" cmd /k ".venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000"
start "Clinic app" /d "%~dp0frontend" cmd /k "npm run web"
