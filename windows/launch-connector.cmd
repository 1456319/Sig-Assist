@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem Sole connector launcher. Packaging installs this as Start-Iguana-Connector.bat.
set "SIG_HOME=%~dp0"
set "SIG_SOURCE="
if /i "%~nx0"=="launch-connector.cmd" (
    set "SIG_HOME=%~dp0..\windows-demo\"
    set "SIG_SOURCE=1"
)
title Sig-Assist Iguana Connector
pushd "%SIG_HOME%" || goto folder_error
set "SIG_NODE="
set "SIG_DOWNLOAD="
set "SIG_SETUP_LOG="
set "SIG_VERSION=22.23.3"
echo Windows architecture: "%PROCESSOR_ARCHITECTURE%"; native override: "%PROCESSOR_ARCHITEW6432%"
set "SIG_ARCH=%PROCESSOR_ARCHITECTURE%"
if not "%PROCESSOR_ARCHITEW6432%"=="" set "SIG_ARCH=%PROCESSOR_ARCHITEW6432%"
if /i "%SIG_ARCH%"=="AMD64" set "SIG_ARCH=x64"
if /i "%SIG_ARCH%"=="ARM64" set "SIG_ARCH=arm64"
if /i "%SIG_ARCH%"=="x86" set "SIG_ARCH=x86"
echo Selected runtime architecture: "%SIG_ARCH%"
set "SIG_SHA="
rem Official https://nodejs.org/dist/v22.23.3/SHASUMS256.txt
if "%SIG_ARCH%"=="x64" set "SIG_SHA=9c9245166b4a8e182e0b797da9c20136117ff24368eaff1fec8343a123c8db0e"
if "%SIG_ARCH%"=="arm64" set "SIG_SHA=b5a3165ec6f24c0b1fe2a10fed58e03f6c1d7d141beb3b225ff030ceac6c5eb5"
if "%SIG_ARCH%"=="x86" set "SIG_SHA=a8aa72dda43af5357d0a502548a54e402d4f7643be221662624a2cc876cd37bb"
echo Required runtime: Node.js %SIG_VERSION%; checksum: "%SIG_SHA%"
rem Check an optional offline copy beside the launcher, then all PATH entries.
call :try_node "%SIG_HOME%node.exe"
echo Checking PATH for a compatible Node.js executable...
for /f "delims=" %%N in ('where node.exe 2^>nul') do call :try_node "%%N"
if defined SIG_NODE goto node_ready
if "%LOCALAPPDATA%"=="" goto no_profile
if not defined SIG_SHA goto unsupported_arch
set "SIG_RUNTIME=%LOCALAPPDATA%\Sig-Assist\runtime\node-v%SIG_VERSION%-win-%SIG_ARCH%"
set "SIG_CACHED_NODE=%SIG_RUNTIME%\node.exe"
call :try_node "%SIG_CACHED_NODE%"
if defined SIG_NODE goto node_ready

echo No compatible Node.js found. Setting up Node.js %SIG_VERSION% for your user.
echo No administrator access, PowerShell or system PATH changes are required.
echo Destination: "%SIG_CACHED_NODE%"
if not exist "%SIG_RUNTIME%" mkdir "%SIG_RUNTIME%"
if not exist "%SIG_RUNTIME%" goto profile_error
set "SIG_SETUP_LOG=%SIG_RUNTIME%\node-setup.log"
>"%SIG_SETUP_LOG%" echo Sig-Assist Node setup %DATE% %TIME%
if errorlevel 1 goto profile_error
>>"%SIG_SETUP_LOG%" echo Version=%SIG_VERSION% Architecture=%SIG_ARCH%
set "SIG_CURL=%SystemRoot%\System32\curl.exe"
set "SIG_CERTUTIL=%SystemRoot%\System32\certutil.exe"
if not exist "%SIG_CURL%" goto missing_curl
if not exist "%SIG_CERTUTIL%" goto missing_certutil
set "SIG_DOWNLOAD=%SIG_RUNTIME%\node-%RANDOM%-%RANDOM%.download"
set "SIG_URL=https://nodejs.org/dist/v%SIG_VERSION%/win-%SIG_ARCH%/node.exe"
echo Downloading from %SIG_URL% - the first run may take a few minutes.
>>"%SIG_SETUP_LOG%" echo Download=%SIG_URL%
"%SIG_CURL%" --fail --location --proto "=https" --proto-redir "=https" --connect-timeout 15 --max-time 300 --retry 2 --retry-max-time 300 --show-error --silent --output "%SIG_DOWNLOAD%" "%SIG_URL%" >>"%SIG_SETUP_LOG%" 2>&1
if errorlevel 1 goto download_error
echo Verifying the official SHA-256 checksum...
"%SIG_CERTUTIL%" -hashfile "%SIG_DOWNLOAD%" SHA256 >"%SIG_DOWNLOAD%.hash" 2>&1
if errorlevel 1 goto hash_error
type "%SIG_DOWNLOAD%.hash" >>"%SIG_SETUP_LOG%"
"%SystemRoot%\System32\findstr.exe" /i /x /c:"%SIG_SHA%" "%SIG_DOWNLOAD%.hash" >nul
if errorlevel 1 goto hash_error
rem Only publish a complete, verified download to the reusable cache.
move /y "%SIG_DOWNLOAD%" "%SIG_CACHED_NODE%" >>"%SIG_SETUP_LOG%" 2>&1
if errorlevel 1 goto install_error
del "%SIG_DOWNLOAD%.hash" >nul 2>nul
call :try_node "%SIG_CACHED_NODE%"
if not defined SIG_NODE goto runtime_error
>>"%SIG_SETUP_LOG%" echo Setup completed %DATE% %TIME%

:node_ready
echo Using Node.js: "%SIG_NODE%"
"%SIG_NODE%" --version
if /i "%~1"=="--check" goto check_ok
rem Preserve site-private config beside the shared launcher before any local cache launch.
if not defined SIG_ASSIST_IGUANA_PROFILE if exist "%SIG_HOME%iguana-site.json" set "SIG_ASSIST_IGUANA_PROFILE=%SIG_HOME%iguana-site.json"
if not defined SIG_ASSIST_IGUANA_PROFILE if exist "%SIG_HOME%..\config\iguana-site.json" set "SIG_ASSIST_IGUANA_PROFILE=%SIG_HOME%..\config\iguana-site.json"
if not defined SIG_ASSIST_PILOT_LOG_LOCATION if exist "%SIG_HOME%pilot-log-location.json" set "SIG_ASSIST_PILOT_LOG_LOCATION=%SIG_HOME%pilot-log-location.json"
if not defined SIG_ASSIST_PILOT_LOG_LOCATION if exist "%SIG_HOME%..\config\pilot-log-location.json" set "SIG_ASSIST_PILOT_LOG_LOCATION=%SIG_HOME%..\config\pilot-log-location.json"
set "SIG_ASSIST_HTML_PATH=%SIG_HOME%index.html"
set "SIG_UPDATED="
set "SIG_RECOVERY="
set "SIG_SOURCE_PACKAGE="
if defined SIG_SOURCE goto source_build
set "SIG_BRIDGE=%SIG_HOME%iguana-bridge.mjs"
if not "%SIG_ASSIST_NO_UPDATE%"=="1" call :sync_app_update
if not defined SIG_UPDATED if not exist "%SIG_HOME%index.html" if exist "%SIG_HOME%Sig-Assist-Windows-Demo.zip" call :restore_local_index
goto launch

:source_build
set "SIG_SOURCE_PACKAGE=%SIG_HOME%..\package.json"
set "SIG_BRIDGE=%SIG_HOME%..\scripts\iguana-bridge.mjs"
if not "%SIG_ASSIST_NO_UPDATE%"=="1" call :sync_app_update
if defined SIG_UPDATED goto launch
call :ensure_source_build
"%SIG_NODE%" "%SIG_HOME%..\scripts\build-identity.mjs"
if not errorlevel 1 goto launch
rem Never combine an unverified page with checkout helpers or force a downgrade.
rem Local recovery does not contact the network, even when updates are enabled.
if not defined TEMP goto no_matching_page
set "SIG_RECOVERY=%TEMP%\sig-assist-recovery-%RANDOM%-%RANDOM%"
"%SIG_NODE%" "%SIG_HOME%..\scripts\build-identity.mjs" --extract-checkout "%SIG_RECOVERY%"
if errorlevel 1 goto no_matching_page
if not exist "%SIG_RECOVERY%\iguana-bridge.mjs" goto no_matching_page
set "SIG_ASSIST_HTML_PATH=%SIG_RECOVERY%\index.html"
set "SIG_BRIDGE=%SIG_RECOVERY%\iguana-bridge.mjs"
echo [WARN] Checkout differs from prebuilt files. Using the complete local ZIP for this session.
goto launch
:no_matching_page
echo [ERROR] This checkout has no matching page. Run npm run prototype:package from its root.
goto failed
:launch
if not exist "%SIG_BRIDGE%" goto missing_bridge
"%SIG_NODE%" "%SIG_BRIDGE%" %*
set "SIG_EXIT=%ERRORLEVEL%"
if defined SIG_RECOVERY rmdir /s /q "%SIG_RECOVERY%" >nul 2>nul
popd
echo.
if "%SIG_ASSIST_BACKGROUND%"=="1" if "%SIG_EXIT%"=="0" exit /b 0
echo Connector command finished. See the address or error above.
pause
exit /b %SIG_EXIT%

:sync_app_update
if "%LOCALAPPDATA%"=="" exit /b 0
set "SIG_UPD_CURL=%SystemRoot%\System32\curl.exe"
set "SIG_UPD_TAR=%SystemRoot%\System32\tar.exe"
if not exist "%SIG_UPD_CURL%" exit /b 0
if not exist "%SIG_UPD_TAR%" exit /b 0
set "SIG_APP_CACHE=%LOCALAPPDATA%\Sig-Assist\app"
if not exist "%SIG_APP_CACHE%" mkdir "%SIG_APP_CACHE%" >nul 2>nul
if not exist "%SIG_APP_CACHE%" exit /b 0
set "SIG_UPDATE_PROTO==https"
set "SIG_UPDATE_BASE=https://raw.githubusercontent.com/1456319/Sig-Assist/Prototype-FullAuto/windows-demo"
if defined SIG_ASSIST_UPDATE_URL set "SIG_UPDATE_BASE=%SIG_ASSIST_UPDATE_URL%"
if defined SIG_ASSIST_UPDATE_URL set "SIG_UPDATE_PROTO==http,https"
set "SIG_UPD_NONCE=%RANDOM%-%RANDOM%"
rem A review ZIP may be ahead of the published branch. Compare numeric versions
rem before using either the online manifest or an offline cache.
set "SIG_LOCAL_MANIFEST=%SIG_HOME%BUILD.json"
set "SIG_REMOTE_MANIFEST=%SIG_APP_CACHE%\manifest-%SIG_UPD_NONCE%.json"
set "SIG_REMOTE_BUILD_FILE=%SIG_APP_CACHE%\build-%SIG_UPD_NONCE%.txt"
set "SIG_REMOTE_VER_FILE=%SIG_APP_CACHE%\ver-%SIG_UPD_NONCE%.txt"
set "SIG_REMOTE_BUILD="
set "SIG_REMOTE_VER="
"%SIG_UPD_CURL%" --fail --location --proto "%SIG_UPDATE_PROTO%" --proto-redir "%SIG_UPDATE_PROTO%" --connect-timeout 4 --max-time 8 --silent --output "%SIG_REMOTE_MANIFEST%" "%SIG_UPDATE_BASE%/BUILD.json" >nul 2>nul
if errorlevel 1 goto sync_offline
"%SIG_NODE%" -e "const fs=require('fs');const d=JSON.parse(fs.readFileSync(process.env.SIG_REMOTE_MANIFEST,'utf8'));if(!/^[a-f0-9]{64}$/i.test(d.buildId||'')||!/^\d+\.\d+\.\d+$/.test(d.version||''))process.exit(1);for(const f of [process.env.SIG_LOCAL_MANIFEST,process.env.SIG_SOURCE_PACKAGE].filter(Boolean)){if(!fs.existsSync(f))continue;const local=JSON.parse(fs.readFileSync(f,'utf8')).version.split('.').map(Number);const diff=d.version.split('.').map((v,i)=>Number(v)-local[i]).find(n=>n!==0);if(!(diff>0))process.exit(1);}fs.writeFileSync(process.env.SIG_REMOTE_BUILD_FILE,d.buildId.toLowerCase());fs.writeFileSync(process.env.SIG_REMOTE_VER_FILE,d.version);" >nul 2>nul
if errorlevel 1 goto sync_offline
set /p SIG_REMOTE_BUILD=<"%SIG_REMOTE_BUILD_FILE%"
set /p SIG_REMOTE_VER=<"%SIG_REMOTE_VER_FILE%"
del "%SIG_REMOTE_MANIFEST%" "%SIG_REMOTE_BUILD_FILE%" "%SIG_REMOTE_VER_FILE%" >nul 2>nul
if not defined SIG_REMOTE_BUILD goto sync_offline
set "SIG_TARGET_DIR=%SIG_APP_CACHE%\%SIG_REMOTE_BUILD%"
if exist "%SIG_TARGET_DIR%\iguana-bridge.mjs" if exist "%SIG_TARGET_DIR%\index.html" if exist "%SIG_TARGET_DIR%\BUILD.json" goto sync_activate
echo Updating Sig-Assist to v%SIG_REMOTE_VER% (%SIG_REMOTE_BUILD:~0,8%)...
set "SIG_ZIP_DL=%SIG_APP_CACHE%\update-%SIG_UPD_NONCE%.zip"
set "SIG_STAGE_DIR=%SIG_APP_CACHE%\stage-%SIG_UPD_NONCE%"
"%SIG_UPD_CURL%" --fail --location --proto "%SIG_UPDATE_PROTO%" --proto-redir "%SIG_UPDATE_PROTO%" --connect-timeout 8 --max-time 60 --retry 1 --silent --output "%SIG_ZIP_DL%" "%SIG_UPDATE_BASE%/Sig-Assist-Windows-Demo.zip" >nul 2>nul
if errorlevel 1 goto sync_download_failed
mkdir "%SIG_STAGE_DIR%" >nul 2>nul
"%SIG_UPD_TAR%" -xf "%SIG_ZIP_DL%" -C "%SIG_STAGE_DIR%" >nul 2>nul
if errorlevel 1 goto sync_download_failed
call :validate_bundle "%SIG_STAGE_DIR%" "%SIG_REMOTE_BUILD%" "%SIG_REMOTE_VER%"
if errorlevel 1 goto sync_download_failed
move "%SIG_STAGE_DIR%" "%SIG_TARGET_DIR%" >nul 2>nul
del "%SIG_ZIP_DL%" >nul 2>nul
if exist "%SIG_STAGE_DIR%" rmdir /s /q "%SIG_STAGE_DIR%" >nul 2>nul
if exist "%SIG_TARGET_DIR%\iguana-bridge.mjs" if exist "%SIG_TARGET_DIR%\index.html" goto sync_activate
goto sync_offline

:sync_download_failed
del "%SIG_ZIP_DL%" >nul 2>nul
if exist "%SIG_STAGE_DIR%" rmdir /s /q "%SIG_STAGE_DIR%" >nul 2>nul
echo Update download unavailable. Continuing with cached or local version.
goto sync_offline

:validate_bundle
set "SIG_VALIDATE_DIR=%~1"
set "SIG_VALIDATE_BUILD=%~2"
set "SIG_VALIDATE_VERSION=%~3"
"%SIG_NODE%" -e "const fs=require('fs'),p=require('path'),dir=process.env.SIG_VALIDATE_DIR,exp=process.env.SIG_VALIDATE_BUILD,q=String.fromCharCode(34);const m=JSON.parse(fs.readFileSync(p.join(dir,'BUILD.json'),'utf8'));const h=fs.readFileSync(p.join(dir,'index.html'),'utf8');for(const f of ['iguana-bridge.mjs','framework-desktop.mjs','framework-erx-context.mjs','pilot-journal.mjs','pilot-deidentification.mjs','framework-observer.mjs','FrameworkDesktop.cs'])fs.accessSync(p.join(dir,f));if((m.buildId||'').toLowerCase()!==exp)process.exit(1);if((process.env.SIG_VALIDATE_VERSION&&m.version!==process.env.SIG_VALIDATE_VERSION)||!h.includes('name='+q+'sig-assist-build'+q+' content='+q+exp+q)||!h.includes('name='+q+'sig-assist-version'+q+' content='+q+m.version+q))process.exit(1);" >nul 2>nul
exit /b %ERRORLEVEL%

:sync_activate
call :validate_bundle "%SIG_TARGET_DIR%" "%SIG_REMOTE_BUILD%" "%SIG_REMOTE_VER%"
if errorlevel 1 goto sync_offline
"%SIG_NODE%" -e "const fs=require('fs'),p=require('path'),root=process.env.SIG_APP_CACHE,cur=process.env.SIG_REMOTE_BUILD;fs.writeFileSync(p.join(root,'current.txt'),cur);const dirs=fs.readdirSync(root,{withFileTypes:true}).filter(e=>e.isDirectory()&&/^[a-f0-9]{64}$/.test(e.name)&&e.name!==cur).map(e=>({name:e.name,t:fs.statSync(p.join(root,e.name)).mtimeMs})).sort((a,b)=>b.t-a.t);for(const old of dirs.slice(2)){try{fs.rmSync(p.join(root,old.name),{recursive:true,force:true});}catch{}}" >nul 2>nul
set "SIG_ASSIST_HTML_PATH=%SIG_TARGET_DIR%\index.html"
set "SIG_BRIDGE=%SIG_TARGET_DIR%\iguana-bridge.mjs"
set "SIG_UPDATED=1"
echo Using Sig-Assist v%SIG_REMOTE_VER% (%SIG_REMOTE_BUILD:~0,8%).
exit /b 0

:sync_offline
del "%SIG_REMOTE_MANIFEST%" "%SIG_REMOTE_BUILD_FILE%" "%SIG_REMOTE_VER_FILE%" >nul 2>nul
if not exist "%SIG_APP_CACHE%\current.txt" exit /b 0
set "SIG_CACHED_BUILD="
set /p SIG_CACHED_BUILD=<"%SIG_APP_CACHE%\current.txt"
if not defined SIG_CACHED_BUILD exit /b 0
set "SIG_CACHED_DIR=%SIG_APP_CACHE%\%SIG_CACHED_BUILD%"
if not exist "%SIG_CACHED_DIR%\iguana-bridge.mjs" exit /b 0
if not exist "%SIG_CACHED_DIR%\index.html" exit /b 0
"%SIG_NODE%" -e "const fs=require('fs'),p=require('path');if(!/^[a-f0-9]{64}$/.test(process.env.SIG_CACHED_BUILD||''))process.exit(1);const c=JSON.parse(fs.readFileSync(p.join(process.env.SIG_CACHED_DIR,'BUILD.json'),'utf8'));const sv=v=>String(v||'0.0.0').split('.').map(Number);const cmp=(a,b)=>{for(let i=0;i<3;i++)if((a[i]||0)!==(b[i]||0))return(a[i]||0)-(b[i]||0);return 0;};if(c.buildId!==process.env.SIG_CACHED_BUILD||!/^\d+\.\d+\.\d+$/.test(c.version))process.exit(1);for(const f of [process.env.SIG_LOCAL_MANIFEST,process.env.SIG_SOURCE_PACKAGE].filter(Boolean)){if(!fs.existsSync(f))continue;const l=JSON.parse(fs.readFileSync(f,'utf8'));if(cmp(sv(c.version),sv(l.version))<=0)process.exit(1);}" >nul 2>nul
if errorlevel 1 exit /b 0
call :validate_bundle "%SIG_CACHED_DIR%" "%SIG_CACHED_BUILD%" ""
if errorlevel 1 exit /b 0
set "SIG_ASSIST_HTML_PATH=%SIG_CACHED_DIR%\index.html"
set "SIG_BRIDGE=%SIG_CACHED_DIR%\iguana-bridge.mjs"
set "SIG_UPDATED=1"
echo Using cached Sig-Assist build (%SIG_CACHED_BUILD:~0,8%).
exit /b 0

:restore_local_index
echo Restoring prebuilt index.html from Sig-Assist-Windows-Demo.zip...
"%SystemRoot%\System32\tar.exe" -xf "%SIG_HOME%Sig-Assist-Windows-Demo.zip" index.html >nul 2>nul
exit /b 0

:ensure_source_build
"%SIG_NODE%" "%SIG_HOME%..\scripts\build-identity.mjs" >nul 2>nul
if not errorlevel 1 exit /b 0
rem Skip rebuilding if the shared folder is read-only to this user.
set "SIG_WRITE_TEST=%SIG_HOME%.sig-write-test-%RANDOM%-%RANDOM%"
(type nul >"%SIG_WRITE_TEST%") 2>nul
if errorlevel 1 exit /b 0
del "%SIG_WRITE_TEST%" >nul 2>nul
set "SIG_NPM="
for %%I in ("%SIG_NODE%") do if exist "%%~dpInpm.cmd" set "SIG_NPM=%%~dpInpm.cmd"
if not defined SIG_NPM for /f "delims=" %%N in ('where npm.cmd 2^>nul') do if not defined SIG_NPM set "SIG_NPM=%%N"
if not defined SIG_NPM exit /b 0
echo Source changes detected. Rebuilding offline Sig-Assist page...
pushd "%SIG_HOME%.." || exit /b 0
if not exist "node_modules\.package-lock.json" (
    echo Installing locked dependencies...
    call "%SIG_NPM%" ci
    if errorlevel 1 goto rebuild_done
)
call "%SIG_NPM%" run build:demo
:rebuild_done
popd
exit /b 0

:try_node
if defined SIG_NODE exit /b 0
if not exist "%~1" exit /b 1
"%~1" -e "const v=process.versions.node.split('.').map(Number);process.exit(v[0]>22||(v[0]===22&&v[1]>=12)?0:1)" >nul 2>nul
if errorlevel 1 exit /b 1
set "SIG_NODE=%~1"
exit /b 0

:check_ok
popd
exit /b 0
:download_error
echo [ERROR] Node.js download failed. Check the internet connection or proxy.
goto setup_failed
:hash_error
echo [ERROR] Node.js checksum could not be verified. The download was not installed.
if exist "%SIG_DOWNLOAD%.hash" type "%SIG_DOWNLOAD%.hash" >>"%SIG_SETUP_LOG%"
goto setup_failed
:install_error
echo [ERROR] Cannot save Node.js in the user runtime folder.
goto setup_failed
:runtime_error
echo [ERROR] Downloaded Node.js cannot run. Check Windows support or application policy.
goto setup_failed
:missing_curl
echo [ERROR] Windows curl.exe is unavailable. Automatic download cannot run.
goto setup_failed
:missing_certutil
echo [ERROR] Windows certutil.exe is unavailable. The download cannot be verified.
goto setup_failed
:setup_failed
if defined SIG_DOWNLOAD del "%SIG_DOWNLOAD%" "%SIG_DOWNLOAD%.hash" >nul 2>nul
echo Setup log: "%SIG_SETUP_LOG%"
type "%SIG_SETUP_LOG%"
echo You can place a compatible official node.exe beside this launcher and retry.
goto failed
:no_profile
echo [ERROR] LOCALAPPDATA is unavailable. Cannot find your user runtime folder.
goto failed
:profile_error
echo [ERROR] Cannot write the user runtime folder: "%SIG_RUNTIME%"
goto failed
:unsupported_arch
echo [ERROR] Unsupported Windows architecture: %SIG_ARCH%
goto failed
:missing_bridge
echo [ERROR] Connector script missing. Extract the entire ZIP and try again.
:failed
echo You can still open index.html and import a HAR without Node.js.
popd
if /i not "%~1"=="--check" pause
exit /b 1
:folder_error
echo [ERROR] Cannot open the extracted connector folder. Extract the entire ZIP and try again.
if /i not "%~1"=="--check" pause
exit /b 1
