const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const crypto = require('crypto');
const http = require('http');
const fs = require('fs');
const path = require('path');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  autoUpdater = null;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
};

const PREFERRED_PORT = 17420;
const MAX_AUTH_BODY_BYTES = 32 * 1024;
let localServer = null;
let localAppUrl = null;
let mainWindow = null;
let pendingExternalAuth = null;

function timingSafeStateMatch(expected, actual) {
  if (typeof expected !== 'string' || typeof actual !== 'string') return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function clearPendingExternalAuth() {
  if (pendingExternalAuth && pendingExternalAuth.timer) {
    clearTimeout(pendingExternalAuth.timer);
  }
  pendingExternalAuth = null;
}

function getCleanChromeUserAgent() {
  return (app.userAgentFallback || '')
    .replace(/\s*Electron\/\S+/gi, '')
    .replace(/\s*combat-sortie-center\/\S+/gi, '')
    .trim();
}

function startLocalStaticServer(distDir) {
  const normalizedRoot = path.resolve(distDir);
  const listenOn = (port) =>
    new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        try {
          const reqUrl = new URL(req.url || '/', 'http://localhost');

          if (req.method === 'POST' && reqUrl.pathname === '/__auth_callback') {
            const chunks = [];
            let totalBytes = 0;
            req.on('data', (chunk) => {
              totalBytes += chunk.length;
              if (totalBytes <= MAX_AUTH_BODY_BYTES) {
                chunks.push(chunk);
              } else {
                res.writeHead(413, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('Payload too large');
                req.destroy();
              }
            });
            req.on('end', () => {
              if (totalBytes > MAX_AUTH_BODY_BYTES) return;
              try {
                const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                if (!pendingExternalAuth || !timingSafeStateMatch(pendingExternalAuth.state, body.state)) {
                  res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
                  res.end('Недійсний або прострочений ключ авторизації. Спробуйте увійти з програми ще раз.');
                  return;
                }
                const hasAccessToken = typeof body.accessToken === 'string' && body.accessToken.length > 0;
                const hasIdToken = typeof body.idToken === 'string' && body.idToken.length > 0;
                if (!hasAccessToken && !hasIdToken) {
                  res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
                  res.end('Відсутній токен підтвердження Google.');
                  return;
                }
                const resolveAuth = pendingExternalAuth.resolve;
                clearPendingExternalAuth();
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ ok: true }));
                resolveAuth({
                  accessToken: hasAccessToken ? body.accessToken : '',
                  idToken: hasIdToken ? body.idToken : null,
                  email: typeof body.email === 'string' ? body.email : null,
                  displayName: typeof body.displayName === 'string' ? body.displayName : null,
                  photoURL: typeof body.photoURL === 'string' ? body.photoURL : null,
                  uid: typeof body.uid === 'string' ? body.uid : null,
                });
                if (mainWindow && !mainWindow.isDestroyed()) {
                  if (mainWindow.isMinimized()) mainWindow.restore();
                  mainWindow.show();
                  mainWindow.focus();
                }
              } catch {
                res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('Некоректний формат відповіді авторизації.');
              }
            });
            return;
          }

          let pathname = decodeURIComponent(reqUrl.pathname || '/');
          if (pathname === '/') pathname = '/index.html';
          const candidate = path.resolve(normalizedRoot, '.' + pathname);
          const safePath =
            candidate === normalizedRoot || candidate.startsWith(normalizedRoot + path.sep)
              ? candidate
              : path.join(normalizedRoot, 'index.html');

          const targetFile =
            fs.existsSync(safePath) && fs.statSync(safePath).isFile()
              ? safePath
              : path.join(normalizedRoot, 'index.html');

          const ext = path.extname(targetFile).toLowerCase();
          res.writeHead(200, {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
            'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
          });
          fs.createReadStream(targetFile).pipe(res);
        } catch {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Internal server error');
        }
      });

      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        const addr = server.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve({ server, url: 'http://localhost:' + boundPort });
      });
    });

  return listenOn(PREFERRED_PORT).catch(() => listenOn(0));
}

function isAuthPopupUrl(rawUrl) {
  if (!rawUrl || rawUrl === 'about:blank') return true;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === 'accounts.google.com' ||
      host.endsWith('.google.com') ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.web.app') ||
      host.endsWith('.gstatic.com') ||
      host.endsWith('.googleapis.com')
    );
  } catch {
    return false;
  }
}

function createWindow(startUrl) {
  const cleanUA = getCleanChromeUserAgent();
  if (cleanUA) app.userAgentFallback = cleanUA;

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    frame: false,
    movable: true,
    resizable: true,
    minimizable: true,
    maximizable: true,
    backgroundColor: '#161b20',
    title: 'Координаційний центр супроводу бою',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          frame: true,
          autoHideMenuBar: true,
          backgroundColor: '#ffffff',
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  if (startUrl) {
    mainWindow.loadURL(startUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
  mainWindow.on('closed', () => { mainWindow = null; });
}

function sendUpdaterStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:status', payload);
  }
}

function formatUpdaterError(err) {
  const raw = err ? (err.message || String(err)) : 'Невідома помилка';
  const lower = raw.toLowerCase();
  if (lower.includes('cookie check') || lower.includes('<!doctype html') || lower.includes('<html')) {
    return 'Сервер повернув HTML-сторінку замість latest.yml (приватний preview-URL AI Studio не підтримує автооновлення). Вкажіть публічний URL (наприклад, GitHub Releases або власний сервер із latest.yml та .exe) або натисніть «Оновити з файлу (.exe)».';
  }
  if (lower.includes('yamlexception') || lower.includes('cannot parse update info')) {
    return 'Не вдалося прочитати latest.yml за вказаним URL. Перевірте, що там розміщено справжні файли latest.yml та .exe з папки release/, або скористайтеся «Оновити з файлу (.exe)».';
  }
  if (lower.includes('404') || lower.includes('not found')) {
    return 'Файл latest.yml не знайдено за вказаним URL (404). Завантажте latest.yml і .exe на сервер оновлень або оновіть програму через «Оновити з файлу (.exe)».';
  }
  if (lower.includes('enotfound') || lower.includes('econnrefused') || lower.includes('err_internet_disconnected')) {
    return 'Немає з’єднання із сервером оновлень. Перевірте інтернет або URL сервера.';
  }
  return raw.split('\n')[0].slice(0, 220);
}

function setupAutoUpdater() {
  if (!autoUpdater) return;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => sendUpdaterStatus({ state: 'checking', message: 'Перевірка оновлень...' }));
  autoUpdater.on('update-available', (info) => sendUpdaterStatus({ state: 'available', version: info.version, message: 'Знайдено версію ' + info.version + '. Натисніть «Завантажити оновлення».' }));
  autoUpdater.on('update-not-available', (info) => sendUpdaterStatus({ state: 'up-to-date', version: info.version, message: 'Встановлено актуальну версію ' + info.version }));
  autoUpdater.on('download-progress', (p) => sendUpdaterStatus({ state: 'downloading', percent: Math.round(p.percent || 0), message: 'Завантаження: ' + Math.round(p.percent || 0) + '%' }));
  autoUpdater.on('update-downloaded', (info) => sendUpdaterStatus({ state: 'downloaded', version: info.version, message: 'Оновлення готове до встановлення' }));
  autoUpdater.on('error', (err) => sendUpdaterStatus({ state: 'error', message: formatUpdaterError(err) }));
}

ipcMain.handle('app:get-version', () => app.getVersion());
ipcMain.handle('updater:check', async () => {
  if (!autoUpdater) {
    sendUpdaterStatus({ state: 'error', message: 'Модуль автооновлення недоступний у цій збірці.' });
    return { error: 'electron-updater unavailable' };
  }
  try {
    return await autoUpdater.checkForUpdates();
  } catch (err) {
    const msg = formatUpdaterError(err);
    sendUpdaterStatus({ state: 'error', message: msg });
    return { error: msg };
  }
});
ipcMain.handle('updater:download', async () => {
  if (!autoUpdater) {
    return { error: 'electron-updater unavailable' };
  }
  try {
    return await autoUpdater.downloadUpdate();
  } catch (err) {
    const msg = formatUpdaterError(err);
    sendUpdaterStatus({ state: 'error', message: msg });
    return { error: msg };
  }
});
ipcMain.handle('updater:install', () => {
  if (autoUpdater) autoUpdater.quitAndInstall(false, true);
});
ipcMain.handle('updater:install-from-file', async () => {
  try {
    const res = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Оберіть файл оновлення (.exe)',
      properties: ['openFile'],
      filters: [{ name: 'Windows Installer (*.exe)', extensions: ['exe'] }],
    });
    if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }
    const errText = await shell.openPath(res.filePaths[0]);
    if (errText) return { ok: false, error: errText };
    setTimeout(() => app.quit(), 600);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err ? err.message : 'Помилка запуску інсталятора' };
  }
});
ipcMain.handle('auth:google-external', async (_event, options) => {
  if (!localAppUrl) {
    throw new Error('Локальний сервер авторизації не запущений. Перезапустіть програму.');
  }
  if (pendingExternalAuth) {
    pendingExternalAuth.reject(new Error('Попередню спробу входу скасовано.'));
    clearPendingExternalAuth();
  }
  const state = crypto.randomBytes(24).toString('hex');
  const includeWorkspace = Boolean(options && options.includeWorkspaceScopes);
  const authUrl = localAppUrl + '/?electron_auth=1&auth_state=' + encodeURIComponent(state) + (includeWorkspace ? '&workspace=1' : '');

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      clearPendingExternalAuth();
      reject(new Error('Час очікування входу в браузері вичерпано. Спробуйте ще раз.'));
    }, 5 * 60 * 1000);

    pendingExternalAuth = { state, resolve, reject, timer };
    shell.openExternal(authUrl).catch((err) => {
      clearPendingExternalAuth();
      reject(new Error(err ? err.message : 'Не вдалося відкрити системний браузер.'));
    });
  });
});

function getBakedFeedUrl() {
  try {
    if (autoUpdater && typeof autoUpdater.getFeedURL === 'function') {
      const current = autoUpdater.getFeedURL();
      if (
        typeof current === 'string' &&
        current.trim() &&
        !current.includes('updates.example.com') &&
        !current.startsWith('http://localhost') &&
        !current.startsWith('http://127.0.0.1')
      ) {
        return current.trim();
      }
    }
  } catch {}
  try {
    const appUpdatePath = path.join(process.resourcesPath || '', 'app-update.yml');
    if (appUpdatePath && fs.existsSync(appUpdatePath)) {
      const content = fs.readFileSync(appUpdatePath, 'utf8');
      const match = content.match(/^\s*url:\s*['"]?([^\r\n'"]+)['"]?/m);
      if (match && match[1]) {
        const parsedUrl = match[1].trim();
        if (
          parsedUrl &&
          !parsedUrl.includes('updates.example.com') &&
          !parsedUrl.startsWith('http://localhost') &&
          !parsedUrl.startsWith('http://127.0.0.1')
        ) {
          return parsedUrl;
        }
      }
    }
  } catch {}
  return '';
}

ipcMain.handle('updater:get-feed-url', () => getBakedFeedUrl());

ipcMain.handle('updater:set-feed-url', (_e, url) => {
  if (
    autoUpdater &&
    typeof url === 'string' &&
    url.startsWith('http') &&
    !url.includes('updates.example.com') &&
    !url.startsWith('http://localhost') &&
    !url.startsWith('http://127.0.0.1')
  ) {
    autoUpdater.setFeedURL({ provider: 'generic', url: url.trim() });
    return { ok: true };
  }
  return { ok: false };
});
ipcMain.on('window:minimize', () => mainWindow && mainWindow.minimize());
ipcMain.on('window:maximize', () => mainWindow && (mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize()));
ipcMain.on('window:close', () => mainWindow && mainWindow.close());

app.whenReady().then(async () => {
  if (!process.env.VITE_DEV_SERVER_URL) {
    try {
      const started = await startLocalStaticServer(path.join(__dirname, '..', 'dist'));
      localServer = started.server;
      localAppUrl = started.url;
    } catch {
      localAppUrl = null;
    }
  }
  createWindow(localAppUrl);
  setupAutoUpdater();
  if (autoUpdater) {
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 5000);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(localAppUrl);
  });
});
app.on('before-quit', () => {
  if (localServer) {
    try { localServer.close(); } catch {}
    localServer = null;
  }
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
