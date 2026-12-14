@echo off
setlocal
cd /d "%~dp0"
title Usman Gold - XM local paper scanner
echo Open XM MT5 and keep this window running. Ctrl+C stops the scanner.
python -u "%~dp0UsmanGold.py"
pause
