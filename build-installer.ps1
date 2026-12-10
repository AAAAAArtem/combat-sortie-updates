$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Set-Location -LiteralPath $PSScriptRoot

foreach ($req in @("package.json", "index.html", "vite.config.ts", "src")) {
  if (-not (Test-Path -LiteralPath $req)) {
    Write-Host "Помилка: у папці $PSScriptRoot відсутній обов'язковий файл/папка: $req" -ForegroundColor Red
    Write-Host "Розпакуйте архів ПОВНІСТЮ у нову порожню папку (наприклад C:\CombatSortieCenter) і запустіть знову." -ForegroundColor Yellow
    exit 1
  }
}

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Write-Host "Помилка: Node.js / npm не знайдено. Встановіть Node.js 20+ із https://nodejs.org/" -ForegroundColor Red
  exit 1
}

Write-Host "=== Збірка Windows-інсталятора (.exe) з автооновленням та підписом коду ===" -ForegroundColor Green
npm install
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm install --no-save electron electron-builder electron-updater
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node scripts/build-win-signed.cjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host "Готово! Інсталятор і портативний .zip збережено у папці ./release/" -ForegroundColor Cyan
