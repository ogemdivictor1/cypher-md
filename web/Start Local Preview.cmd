@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not exist "node_modules\vite\bin\vite.js" (
  call npm.cmd ci || goto :failed
)
call npm.cmd run review || goto :failed
start "" "http://127.0.0.1:3000/"
popd
exit /b 0
:failed
echo The local preview did not start. See the error above.
pause
popd
exit /b 1
