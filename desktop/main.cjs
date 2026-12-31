const { app, BrowserWindow, Menu, session, shell, ipcMain } = require('electron');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PREFERRED_PORT = 41735;
const MAX_REDIRECTS = 8;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm'
};

let mainWindow = null;
let staticServer = null;
let currentServerPort = PREFERRED_PORT;
let currentDistDir = null;

function getAppVersion() {
  try {
    return app.getVersion() || '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function getOtaRootDir() {
  return path.join(app.getPath('userData'), 'ota-bundles');
}

function getOtaCurrentDir() {
  return path.join(getOtaRootDir(), 'current');
}

function getOtaMetaPath() {
  return path.join(getOtaRootDir(), 'meta.json');
}

function getWindowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function parseVersionScore(ver) {
  return String(ver || '')
    .replace(/^v/i, '')
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map((n) => parseInt(n, 10) || 0);
}

function isVersionNewer(candidate, current) {
  const a = parseVersionScore(candidate);
  const b = parseVersionScore(current);
  if (a.length === 0) return false;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const av = a[i] || 0;
    const bv = b[i] || 0;
    if (av > bv) return true;
    if (av < bv) return false;
  }
  return false;
}

function sanitizeVersion(raw) {
  const trimmed = String(raw || '').trim().replace(/^v/i, '');
  if (!/^\d+(?:\.\d+)*$/.test(trimmed)) return null;
  return trimmed;
}

function resolveBuiltInDistDir() {
  const packagedDist = path.join(__dirname, 'dist');
  if (fs.existsSync(path.join(packagedDist, 'index.html'))) {
    return packagedDist;
  }
  return path.resolve(__dirname, '..', 'dist');
}

function getActiveBundleInfo() {
  const builtInVersion = sanitizeVersion(getAppVersion()) || '1.0.0';
  const builtInDir = resolveBuiltInDistDir();

  try {
    const metaPath = getOtaMetaPath();
    const otaDir = getOtaCurrentDir();
    if (fs.existsSync(metaPath) && fs.existsSync(path.join(otaDir, 'index.html'))) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      const otaVersion = sanitizeVersion(meta.version);
      if (otaVersion && isVersionNewer(otaVersion, builtInVersion)) {
        return {
          activeVersion: otaVersion,
          builtInVersion,
          isUsingOtaBundle: true,
          bundlePath: otaDir
        };
      }
      if (otaVersion && !isVersionNewer(otaVersion, builtInVersion)) {
        // Installed executable is same or newer — drop stale OTA bundle
        try {
          fs.rmSync(otaDir, { recursive: true, force: true });
          fs.rmSync(metaPath, { force: true });
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  } catch {
    // Fall back to built-in bundle
  }

  return {
    activeVersion: builtInVersion,
    builtInVersion,
    isUsingOtaBundle: false,
    bundlePath: builtInDir
  };
}

function resolveIconPath() {
  const candidates = [
    currentDistDir ? path.join(currentDistDir, 'favicon.ico') : null,
    path.join(__dirname, 'dist', 'favicon.ico'),
    path.resolve(__dirname, '..', 'public', 'favicon.ico'),
    path.join(__dirname, 'dist', 'icon-256.png'),
    path.resolve(__dirname, '..', 'public', 'icon-256.png')
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p));
}

function loadWindowState() {
  const fallback = { width: 1280, height: 840, isMaximized: false };
  try {
    const raw = fs.readFileSync(getWindowStatePath(), 'utf8');
    const parsed = JSON.parse(raw);
    const width = Number.isFinite(parsed.width) && parsed.width >= 390 ? parsed.width : fallback.width;
    const height = Number.isFinite(parsed.height) && parsed.height >= 620 ? parsed.height : fallback.height;
    return {
      width,
      height,
      x: Number.isFinite(parsed.x) ? parsed.x : undefined,
      y: Number.isFinite(parsed.y) ? parsed.y : undefined,
      isMaximized: Boolean(parsed.isMaximized)
    };
  } catch {
    return fallback;
  }
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(
      getWindowStatePath(),
      JSON.stringify({
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y,
        isMaximized
      }),
      'utf8'
    );
  } catch {
    // Ignore persistence errors
  }
}

function startLocalServer(initialDistDir) {
  currentDistDir = initialDistDir;
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const distDir = currentDistDir || initialDistDir;
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      let pathname = '/';
      try {
        pathname = decodeURIComponent(reqUrl.pathname);
      } catch {
        pathname = '/';
      }
      if (pathname === '/') pathname = '/index.html';

      const safeRel = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(distDir, safeRel);

      if (!filePath.startsWith(distDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const cacheControl =
        ext === '.html' || ext === '.json' ? 'no-store' : 'public, max-age=31536000, immutable';

      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': cacheControl
        });
        res.end(data);
      });
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          resolve({ server, port: addr.port });
        });
      } else {
        reject(err);
      }
    });

    server.listen(PREFERRED_PORT, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function isAllowedOtaUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host === 'api.github.com' ||
      host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

function sendUpdateProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('accordia:updateProgress', payload);
  }
}

function downloadFileWithRedirects(rawUrl, destPath, redirectsLeft = MAX_REDIRECTS) {
  return new Promise((resolve, reject) => {
    if (!isAllowedOtaUrl(rawUrl)) {
      reject(new Error('Source de mise à jour non autorisée.'));
      return;
    }

    const req = https.get(
      rawUrl,
      {
        headers: {
          'User-Agent': 'Accordia-Desktop-Updater',
          Accept: 'application/octet-stream'
        }
      },
      (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error('Trop de redirections lors du téléchargement.'));
            return;
          }
          const nextUrl = new URL(res.headers.location, rawUrl).toString();
          downloadFileWithRedirects(nextUrl, destPath, redirectsLeft - 1).then(resolve, reject);
          return;
        }

        if (status < 200 || status >= 300) {
          res.resume();
          reject(new Error(`Échec du téléchargement (HTTP ${status}).`));
          return;
        }

        const totalBytes = parseInt(res.headers['content-length'] || '0', 10) || 0;
        let receivedBytes = 0;
        let lastReportedPct = -1;
        const fileStream = fs.createWriteStream(destPath);

        res.on('data', (chunk) => {
          receivedBytes += chunk.length;
          if (totalBytes > 0) {
            const pct = Math.min(99, Math.round((receivedBytes / totalBytes) * 100));
            if (pct !== lastReportedPct && pct % 2 === 0) {
              lastReportedPct = pct;
              sendUpdateProgress({ stage: 'downloading', percent: pct });
            }
          }
        });

        res.pipe(fileStream);

        fileStream.on('finish', () => {
          fileStream.close(() => resolve());
        });

        fileStream.on('error', (err) => {
          fs.unlink(destPath, () => {});
          reject(err);
        });
      }
    );

    req.on('error', (err) => {
      fs.unlink(destPath, () => {});
      reject(err);
    });
  });
}

function extractZipArchive(zipPath, targetDir) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(targetDir, { recursive: true });
    if (process.platform === 'win32') {
      execFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Expand-Archive -LiteralPath $env:ACCORDIA_ZIP -DestinationPath $env:ACCORDIA_DEST -Force'
        ],
        {
          env: {
            ...process.env,
            ACCORDIA_ZIP: zipPath,
            ACCORDIA_DEST: targetDir
          },
          windowsHide: true
        },
        (err) => {
          if (err) reject(new Error(`Extraction impossible : ${err.message}`));
          else resolve();
        }
      );
    } else {
      execFile('unzip', ['-o', '-q', zipPath, '-d', targetDir], (err) => {
        if (err) reject(new Error(`Extraction impossible : ${err.message}`));
        else resolve();
      });
    }
  });
}

function resolveExtractedIndexDir(stagingDir) {
  if (fs.existsSync(path.join(stagingDir, 'index.html'))) {
    return stagingDir;
  }
  const entries = fs.readdirSync(stagingDir, { withFileTypes: true }).filter((e) => e.isDirectory());
  if (entries.length === 1) {
    const nested = path.join(stagingDir, entries[0].name);
    if (fs.existsSync(path.join(nested, 'index.html'))) {
      return nested;
    }
  }
  return null;
}

async function installDesktopOtaBundle({ url, version }) {
  const safeVersion = sanitizeVersion(version);
  if (!safeVersion) {
    throw new Error('Numéro de version invalide.');
  }
  if (!isAllowedOtaUrl(url)) {
    throw new Error('URL de mise à jour non autorisée.');
  }

  const otaRoot = getOtaRootDir();
  const currentDir = getOtaCurrentDir();
  const backupDir = path.join(otaRoot, 'previous');
  const stagingDir = path.join(otaRoot, `staging-${Date.now()}`);
  const zipPath = path.join(otaRoot, `update-${safeVersion}.zip`);

  fs.mkdirSync(otaRoot, { recursive: true });

  try {
    sendUpdateProgress({ stage: 'downloading', percent: 0 });
    await downloadFileWithRedirects(url, zipPath);

    sendUpdateProgress({ stage: 'extracting', percent: 100 });
    await extractZipArchive(zipPath, stagingDir);

    const validSourceDir = resolveExtractedIndexDir(stagingDir);
    if (!validSourceDir) {
      throw new Error("Le paquet de mise à jour ne contient pas d'index.html valide.");
    }

    // Atomic swap: move old current -> previous, new validSourceDir -> current
    if (fs.existsSync(backupDir)) {
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
    if (fs.existsSync(currentDir)) {
      fs.renameSync(currentDir, backupDir);
    }

    if (validSourceDir === stagingDir) {
      fs.renameSync(stagingDir, currentDir);
    } else {
      fs.renameSync(validSourceDir, currentDir);
      fs.rmSync(stagingDir, { recursive: true, force: true });
    }

    fs.writeFileSync(
      getOtaMetaPath(),
      JSON.stringify(
        {
          version: safeVersion,
          installedAt: new Date().toISOString(),
          bundlePath: currentDir
        },
        null,
        2
      ),
      'utf8'
    );

    if (fs.existsSync(backupDir)) {
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
    if (fs.existsSync(zipPath)) {
      fs.rmSync(zipPath, { force: true });
    }

    currentDistDir = currentDir;
    sendUpdateProgress({ stage: 'done', percent: 100 });

    return {
      success: true,
      version: safeVersion,
      bundlePath: currentDir
    };
  } catch (err) {
    // Cleanup temporary staging/zip on failure without touching current bundle
    try {
      if (fs.existsSync(stagingDir)) fs.rmSync(stagingDir, { recursive: true, force: true });
      if (fs.existsSync(zipPath)) fs.rmSync(zipPath, { force: true });
    } catch {
      // Ignore
    }
    throw err;
  }
}

function isOAuthPopupUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.firebaseapp.com') ||
      host === 'accounts.google.com' ||
      host === 'apis.google.com' ||
      host.endsWith('.googleusercontent.com') ||
      host.endsWith('.gstatic.com')
    );
  } catch {
    return false;
  }
}

function isLocalAppOrigin(rawUrl) {
  return (
    typeof rawUrl === 'string' &&
    (rawUrl.startsWith('http://localhost') || rawUrl.startsWith('http://127.0.0.1'))
  );
}

function sanitizeUserAgent(ua) {
  return ua
    .replace(/\s*Electron\/[^\s]+/gi, '')
    .replace(/\s*Accordia\/[^\s]+/gi, '');
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

app.whenReady().then(async () => {
  app.userAgentFallback = sanitizeUserAgent(app.userAgentFallback);

  session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (permission === 'media' && isLocalAppOrigin(requestingOrigin)) {
      return true;
    }
    return true;
  });

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    if (
      permission === 'media' ||
      permission === 'audioCapture' ||
      (details && isLocalAppOrigin(details.requestingUrl))
    ) {
      callback(true);
      return;
    }
    callback(true);
  });

  const activeInfo = getActiveBundleInfo();
  const started = await startLocalServer(activeInfo.bundlePath);
  staticServer = started.server;
  currentServerPort = started.port;

  Menu.setApplicationMenu(null);

  const winState = loadWindowState();
  const iconPath = resolveIconPath();
  mainWindow = new BrowserWindow({
    width: winState.width,
    height: winState.height,
    x: winState.x,
    y: winState.y,
    minWidth: 390,
    minHeight: 620,
    show: false,
    title: 'Accordia',
    backgroundColor: '#0a0a0c',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  if (winState.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  mainWindow.on('resize', () => saveWindowState(mainWindow));
  mainWindow.on('move', () => saveWindowState(mainWindow));
  mainWindow.on('close', () => saveWindowState(mainWindow));

  mainWindow.webContents.setUserAgent(sanitizeUserAgent(mainWindow.webContents.getUserAgent()));

  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    } else if ((input.control || input.meta) && input.key.toLowerCase() === 'r') {
      mainWindow.reload();
    }
  });

  // Handle Google OAuth / Firebase Sign-In popup inside a clean child BrowserWindow sharing window.opener
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isOAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          parent: mainWindow,
          modal: false,
          autoHideMenuBar: true,
          backgroundColor: '#ffffff',
          icon: iconPath,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false
          }
        }
      };
    }

    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  app.on('browser-window-created', (_event, win) => {
    win.webContents.setUserAgent(sanitizeUserAgent(win.webContents.getUserAgent()));
  });

  ipcMain.handle('accordia:openExternal', async (_event, url) => {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
      await shell.openExternal(url);
      return true;
    }
    return false;
  });

  ipcMain.handle('accordia:getDesktopInfo', async () => {
    const info = getActiveBundleInfo();
    return {
      isDesktop: true,
      platform: process.platform,
      appVersion: info.builtInVersion,
      activeVersion: info.activeVersion,
      isUsingOtaBundle: info.isUsingOtaBundle
    };
  });

  ipcMain.handle('accordia:installWebBundle', async (_event, payload) => {
    if (!payload || typeof payload.url !== 'string' || typeof payload.version !== 'string') {
      throw new Error('Paramètres de mise à jour invalides.');
    }
    return await installDesktopOtaBundle({
      url: payload.url,
      version: payload.version
    });
  });

  ipcMain.handle('accordia:resetOtaBundle', async () => {
    try {
      const otaDir = getOtaCurrentDir();
      const metaPath = getOtaMetaPath();
      if (fs.existsSync(otaDir)) fs.rmSync(otaDir, { recursive: true, force: true });
      if (fs.existsSync(metaPath)) fs.rmSync(metaPath, { force: true });
    } catch {
      // Ignore
    }
    currentDistDir = resolveBuiltInDistDir();
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(`http://localhost:${currentServerPort}/`);
    }
    return { success: true };
  });

  ipcMain.handle('accordia:reloadApp', async () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.webContents.session.clearCache().catch(() => {});
      await mainWindow.loadURL(`http://localhost:${currentServerPort}/`);
      return true;
    }
    return false;
  });

  ipcMain.handle('accordia:toggleMaximize', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });

  await mainWindow.loadURL(`http://localhost:${started.port}/`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
});

app.on('window-all-closed', () => {
  if (staticServer) {
    staticServer.close();
    staticServer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
