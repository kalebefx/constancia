@echo off
rem Chama o comando constancia a partir desta pasta. O instalar.ps1 cria uma copia
rem deste arquivo em %LOCALAPPDATA%\Constancia\bin apontando para esta pasta.
node "%~dp0constancia.js" %*
