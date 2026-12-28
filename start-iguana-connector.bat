@echo off
setlocal EnableExtensions DisableDelayedExpansion
call "%~dp0windows\launch-connector.cmd" %*
exit /b %errorlevel%
