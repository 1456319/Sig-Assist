@echo off
setlocal EnableExtensions DisableDelayedExpansion
call "%~dp0..\windows\launch-connector.cmd" %*
exit /b %errorlevel%
