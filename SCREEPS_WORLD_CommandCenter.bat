@echo off
setlocal
title SCREEPS WORLD - Centro de Comando Evolutivo

set "ROOT=%~dp0"
set "SERVER_DIR=%ROOT%apps\lab-server"

echo ============================================================
echo   SCREEPS WORLD - Centro de Comando Evolutivo (Standalone)
echo ============================================================
echo.

echo [1/3] Verificando PostgreSQL local em Docker...
docker ps --filter "name=screeps-world-postgres-1" --filter "status=running" --format "{{.Names}}" | findstr /I "screeps-world-postgres-1" >nul 2>&1
if not errorlevel 1 goto PG_OK

echo Iniciando container PostgreSQL...
docker compose -f "%ROOT%infra\compose.yaml" up -d
if errorlevel 1 goto ERR_PG
timeout /t 4 /nobreak >nul
goto CHECK_BUILD

:PG_OK
echo PostgreSQL ja esta em execucao.

:CHECK_BUILD
echo [2/3] Verificando build do backend local...
if exist "%SERVER_DIR%\dist\index.js" goto START_SERVER
cd /d "%SERVER_DIR%"
call npm run build
if errorlevel 1 goto ERR_BUILD

:START_SERVER
echo [3/3] Iniciando servidor em http://127.0.0.1:4810 ...
echo Mantenha esta janela aberta enquanto usar o sistema. Pressione Ctrl+C para encerrar.
echo.

start "" /min cmd /c "timeout /t 3 /nobreak >nul && start http://127.0.0.1:4810"

cd /d "%SERVER_DIR%"
node dist\index.js
if errorlevel 1 goto ERR_NODE
goto END

:ERR_PG
echo [ERRO] Nao foi possivel iniciar o PostgreSQL. Verifique se o Docker Desktop esta aberto.
pause
exit /b 1

:ERR_BUILD
echo [ERRO] Falha ao compilar apps\lab-server.
pause
exit /b 1

:ERR_NODE
echo [ERRO] O servidor encerrou com erro. Veja a mensagem acima.
pause
exit /b 1

:END
endlocal
