const { app, BrowserWindow, Menu, session, shell, ipcMain } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PREFERRED_PORT = 41735;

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

function resolveDistDir() {
  const packagedDist = path.join(__dirname, 'dist');
  if (fs.existsSync(path.join(packagedDist, 'index.html'))) {
    return packagedDist;
  }
  return path.resolve(__dirname, '..', 'dist');
}

function resolveIconPath() {
  const candidates = [
    path.join(__dirname, 'dist', 'favicon.ico'),
    path.resolve(__dirname, '..', 'public', 'favicon.ico'),
    path.join(__dirname, 'dist', 'icon-256.png'),
    path.resolve(__dirname, '..', 'public', 'icon-256.png')
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function startLocalServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      let pathname = decodeURIComponent(reqUrl.pathname);
      if (pathname === '/') pathname = '/index.html';

      const safeRel = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(distDir, safeRel);

      if (!filePath.startsWith(distDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';

      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        res.writeHead(200, { 'Content-Type': contentType });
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
  // Remove Electron token from User-Agent so Google Sign-In OAuth allows popup login cleanly
  app.userAgentFallback = sanitizeUserAgent(app.userAgentFallback);

  // Grant microphone & media permissions automatically for localhost tuner & studio
  session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (permission === 'media' && requestingOrigin.startsWith('http://localhost')) {
      return true;
    }
    return true;
  });

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    if (
      permission === 'media' ||
      permission === 'audioCapture' ||
      (details && details.requestingUrl && details.requestingUrl.startsWith('http://localhost'))
    ) {
      callback(true);
      return;
    }
    callback(true);
  });

  const distDir = resolveDistDir();
  const started = await startLocalServer(distDir);
  staticServer = started.server;

  Menu.setApplicationMenu(null);

  const iconPath = resolveIconPath();
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 390,
    minHeight: 640,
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

  mainWindow.webContents.setUserAgent(sanitizeUserAgent(mainWindow.webContents.getUserAgent()));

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

  // Ensure popup OAuth child windows also use the sanitized Chrome User-Agent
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
