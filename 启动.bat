@echo off
cd /d "%~dp0"
if exist "node_modules\electron\dist\electron.exe" (
  "node_modules\electron\dist\electron.exe" .
) else if exist "E:\JAVA\yukino-companion\node_modules\electron\dist\electron.exe" (
  "E:\JAVA\yukino-companion\node_modules\electron\dist\electron.exe" .
) else (
  echo Please run npm install first, then launch again.
  pause
)
