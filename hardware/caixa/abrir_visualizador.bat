@echo off
rem Abre a caixa da pulseira em 3D no navegador. A página precisa de um servidorzinho local
rem (o navegador não carrega os arquivos direto do disco); se ele já estiver rodando, este segundo só sai.
cd /d "%~dp0"
start "visualizador da pulseira" /min python -m http.server 8792 --bind 127.0.0.1
timeout /t 1 /nobreak >nul
start "" http://127.0.0.1:8792/visualizador/
