@echo off
setlocal
cd /d "%~dp0"
echo Setting up Open Clinic EMR. This takes a few minutes the first time.

set "PY=python"
where py >nul 2>nul && set "PY=py -3"
%PY% -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" 2>nul
if errorlevel 1 (
  echo.
  echo Python 3.10 or newer was not found. Install it from https://www.python.org/downloads/
  echo and tick "Add python.exe to PATH", then run this file again.
  pause & exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js was not found. Install the LTS version from https://nodejs.org/ then run this file again.
  pause & exit /b 1
)

if not exist "backend\.venv\Scripts\python.exe" %PY% -m venv backend\.venv
if errorlevel 1 goto failed
"backend\.venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r backend\requirements-dev.txt
if errorlevel 1 goto failed
pushd frontend
call npm install --no-fund --no-audit
if errorlevel 1 ( popd & goto failed )
popd
echo.
echo Setup finished. Run start-demo.bat to look around, or start.bat to use it for real.
pause
exit /b 0

:failed
echo.
echo Setup did not finish. The message above says why. Check your internet connection and try again.
pause
exit /b 1
