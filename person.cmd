@echo off
rem Build a person with the project's own Node if there is one, otherwise the installed one. Usage: .\person   .\person --list   .\person courier stature=1.68 shoulders=.92
setlocal
cd /d "%~dp0"
set "NODE=.tools\node\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" tools\person.mjs %*
