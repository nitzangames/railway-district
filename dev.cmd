@echo off
rem Start the local server with the project's own Node if there is one, otherwise the installed one, then open http://localhost:5199/
setlocal
cd /d "%~dp0"
set "NODE=.tools\node\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" node_modules\vite\bin\vite.js %*
