@echo off
title SCREEPS WORLD - Deploy MMO (Aksurim Lab)
cd /d "%~dp0"

echo ==================================================
echo   SCREEPS WORLD - Compilar e Enviar para o MMO
echo ==================================================
echo.

call npm run deploy:mmo
if errorlevel 1 goto err

echo.
echo Concluido! Abra o cliente do Screeps (aba Console) para acompanhar.
echo.
pause
exit /b 0

:err
echo.
echo [ERRO] Falha ao compilar ou copiar dist\main.js.
echo Verifique as mensagens acima.
echo.
pause
exit /b 1
