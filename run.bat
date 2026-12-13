@echo off
rem Installs dependencies on first run, builds the web app, and starts the server.
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies...
  call npm install || exit /b 1
)
call npm start
