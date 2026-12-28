@echo off
rem Build assets with the project's own Node if there is one, otherwise the installed one. Usage: .\assets   .\assets hopper pipes_*   .\assets my_hopper=hopper_wagon load=empty
setlocal
cd /d "%~dp0"
set "NODE=.tools\node\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" tools\assets.mjs %*
