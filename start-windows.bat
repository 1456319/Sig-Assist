@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "SIG_VITE_MODE=dev"
call "%~dp0windows\launch-vite.cmd" %*
exit /b %errorlevel%
