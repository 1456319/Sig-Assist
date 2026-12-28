@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "sig_assist_connector=%~dp0Start-Iguana-Connector.bat"
if exist "%sig_assist_connector%" goto resolved
set "sig_assist_connector=%~dp0..\windows-demo\Start-Iguana-Connector.bat"
if exist "%sig_assist_connector%" goto resolved

echo [ERROR] Start-Iguana-Connector.bat was not found.
echo Extract all files from Sig-Assist-Windows-Demo.zip into this folder.
if /I not "%~1"=="--check" pause
exit /b 1

:resolved
rem Keep check/support invocations synchronous so callers get their exit code.
if not "%~1"=="" goto support
rem The live launcher handles UNC itself; do not pass it a temporary mapped drive.
set "SIG_ASSIST_BACKGROUND=1"
start "Sig-Assist order connector" /min "%ComSpec%" /d /c call "%sig_assist_connector%"
exit /b %errorlevel%
:support
call "%sig_assist_connector%" %*
exit /b %errorlevel%
