@echo off
chcp 65001 >nul
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0INSTALLA_NUOVO_PC.ps1"
if errorlevel 1 (
  echo.
  echo Installazione non completata. Leggi il messaggio di errore sopra.
) else (
  echo.
  echo Installazione dei file riuscita. Configura Supabase con le istruzioni nel README.
)
pause
