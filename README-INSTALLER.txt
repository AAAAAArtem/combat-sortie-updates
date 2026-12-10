КООРДИНАЦІЙНИЙ ЦЕНТР СУПРОВОДУ БОЮ — ПОВНИЙ ПАКЕТ ЗБІРКИ ІНСТАЛЯТОРА ПК (.EXE)

Цей архів вже містить увесь вихідний код програми (src/, index.html, package.json,
vite.config.ts, tsconfig.json, electron/, build/installer.nsh), скрипти підпису коду
(scripts/build-win-signed.cjs, .env.signing.example) та GitHub Actions (.github/workflows/release-win.yml).
Майстер встановлення (.exe) повністю перекладено зрозумілою українською мовою.

1. Встановіть Node.js 20+ (https://nodejs.org/) на ПК для збірки.
2. Розпакуйте архів ПОВНІСТЮ у нову порожню папку, наприклад: C:\CombatSortieCenter\
3. (ДЛЯ ПІДПИСУ КОДУ / ЗНЯТТЯ БЛОКУВАННЯ SMART APP CONTROL ТА ESET):
   - Скопіюйте файл .env.signing.example у .env.signing у корені папки збірки.
   - ВАРІАНТ A (Microsoft Trusted Signing): заповніть TRUSTED_SIGNING_* та AZURE_TENANT_ID,
     AZURE_CLIENT_ID, AZURE_CLIENT_SECRET.
   - ВАРІАНТ B (Файловий OV/EV сертифікат): заповніть CSC_LINK (шлях до .pfx) та CSC_KEY_PASSWORD.
   - АБО додайте ці змінні у GitHub Secrets репозиторію — workflow .github/workflows/release-win.yml
     автоматично збере і підпише .exe під час публікації тегу (наприклад v1.0.7).
4. Запустіть build-installer.bat (або виконайте npm run dist:win у терміналі).
5. У папці release/ з'являться:
   - CombatSortieCenter-Setup-1.0.6.exe (Windows-інсталятор NSIS українською мовою)
   - CombatSortieCenter-Setup-1.0.6.zip (портативний архів без інсталятора)
   - latest.yml (маніфест автооновлення)
6. Для роботи автооновлення розмістіть .exe та latest.yml на вашому сервері оновлень:
   https://github.com/AAAAAArtem/combat-sortie-updates/releases/latest/download/
