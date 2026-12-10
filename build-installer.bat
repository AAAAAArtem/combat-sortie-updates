@echo off
chcp 65001 >nul
pushd "%~dp0"
if not exist "package.json" (
  echo Pomylka: rozpakuyte arkhiv povnistyu u porognu papku.
  popd
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo Pomylka: vstanovit Node.js 20+ z https://nodejs.org/
  popd
  pause
  exit /b 1
)
call npm install
if errorlevel 1 goto :err
call npm install --no-save electron electron-builder electron-updater
if errorlevel 1 goto :err
call npm run build
if errorlevel 1 goto :err
call node scripts/build-win-signed.cjs
if errorlevel 1 goto :err
echo.
echo Gotovo! Fayly zberezheno u papci ./release/
popd
pause
exit /b 0
:err
echo.
echo Pomylka zbirky.
popd
pause
exit /b 1
