@echo off
chcp 65001 >nul
title Drum Air - servidor local
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo No encuentro Node.js. Instalalo desde https://nodejs.org y vuelve a abrir este archivo.
  pause
  exit /b 1
)
echo.
echo  Drum Air en http://localhost:5173   (cierra esta ventana para apagar el servidor)
echo.
start "" cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:5173"
call npx --yes serve --no-clipboard -l 5173 .
pause
