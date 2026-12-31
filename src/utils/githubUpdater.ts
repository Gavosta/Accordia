import { Capacitor, registerPlugin } from '@capacitor/core';

const GITHUB_REPO_STORAGE_KEY = 'accordeur_virtuose_github_repo';

interface GithubOtaPluginInterface {
  getInstalledBundleInfo(): Promise<{
    activeVersion: string;
    isUsingOtaBundle: boolean;
    bundlePath: string;
  }>;
  installWebBundle(options: { url: string; version: string }): Promise<{
    success: boolean;
    version: string;
    bundlePath: string;
  }>;
  resetToBuiltInBundle(): Promise<{ success: boolean }>;
}

const GithubOta = registerPlugin<GithubOtaPluginInterface>('GithubOta');

export interface DesktopUpdateProgress {
  stage: 'downloading' | 'extracting' | 'done';
  percent: number;
}

interface AccordiaDesktopBridge {
  isDesktop?: boolean;
  platform?: string;
  openExternal?: (url: string) => Promise<boolean>;
  getDesktopInfo?: () => Promise<{
    isDesktop: boolean;
    platform: string;
    appVersion: string;
    activeVersion: string;
    isUsingOtaBundle: boolean;
  }>;
  installWebBundle?: (options: { url: string; version: string }) => Promise<{
    success: boolean;
    version: string;
    bundlePath: string;
  }>;
  resetToBuiltInBundle?: () => Promise<{ success: boolean }>;
  reloadApp?: () => Promise<boolean>;
  toggleMaximize?: () => Promise<boolean>;
  onUpdateProgress?: (cb: (payload: DesktopUpdateProgress) => void) => () => void;
}

function getDesktopBridge(): AccordiaDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { accordiaDesktop?: AccordiaDesktopBridge }).accordiaDesktop;
  return bridge?.isDesktop ? bridge : null;
}

export function isRunningInWindowsDesktop(): boolean {
  return Boolean(getDesktopBridge());
}

export function subscribeDesktopUpdateProgress(
  callback: (progress: DesktopUpdateProgress) => void
): () => void {
  const desktop = getDesktopBridge();
  if (!desktop?.onUpdateProgress) return () => {};
  return desktop.onUpdateProgress(callback);
}

export interface GithubReleaseUpdateInfo {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  publishedAt: string;
  releaseNotes: string;
  releaseHtmlUrl: string;
  bundleUrl: string | null;
  apkUrl: string | null;
  exeUrl: string | null;
  portableExeUrl: string | null;
  repo: string;
}

export type UpdateApplyStatus = 'ota-applied' | 'desktop-download' | 'web-downloads' | 'web-reloaded';

export interface UpdateApplyResult {
  status: UpdateApplyStatus;
  message: string;
}

const DEFAULT_GITHUB_REPO = 'Gavosta/Accordia';
const LEGACY_GITHUB_REPOS = new Set(['gavosta/accordeur-virtuose']);
const DEFAULT_APP_VERSION = '1.0.0';

function sanitizeRepo(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/releases.*$/i, '')
    .replace(/^\/+|\/+$/g, '');
  if (
    !trimmed ||
    trimmed === 'VITE_GITHUB_REPO' ||
    trimmed.startsWith('MY_') ||
    !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(trimmed)
  ) {
    return null;
  }
  if (LEGACY_GITHUB_REPOS.has(trimmed.toLowerCase())) {
    return DEFAULT_GITHUB_REPO;
  }
  return trimmed;
}

function sanitizeVersion(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^v/i, '');
  if (
    !trimmed ||
    trimmed.toUpperCase() === 'VITE_APP_VERSION' ||
    trimmed.startsWith('MY_') ||
    !/^\d+(?:\.\d+)*$/.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

export function getConfiguredGithubRepo(): string {
  try {
    localStorage.removeItem(GITHUB_REPO_STORAGE_KEY);
  } catch {
    // Ignore
  }
  const envRepo = sanitizeRepo(import.meta.env.VITE_GITHUB_REPO as string | undefined);
  return envRepo || DEFAULT_GITHUB_REPO;
}

export async function getCurrentInstalledVersionInfo(): Promise<{
  version: string;
  isNativeAndroid: boolean;
  isWindowsDesktop: boolean;
  isUsingOtaBundle: boolean;
}> {
  const buildVersion =
    sanitizeVersion(import.meta.env.VITE_APP_VERSION as string | undefined) || DEFAULT_APP_VERSION;
  const isNative = Capacitor.isNativePlatform();
  const desktop = getDesktopBridge();

  if (isNative && Capacitor.isPluginAvailable('GithubOta')) {
    try {
      const info = await GithubOta.getInstalledBundleInfo();
      return {
        version: sanitizeVersion(info.activeVersion) || buildVersion,
        isNativeAndroid: true,
        isWindowsDesktop: false,
        isUsingOtaBundle: Boolean(info.isUsingOtaBundle)
      };
    } catch {
      return {
        version: buildVersion,
        isNativeAndroid: true,
        isWindowsDesktop: false,
        isUsingOtaBundle: false
      };
    }
  }

  if (desktop?.getDesktopInfo) {
    try {
      const info = await desktop.getDesktopInfo();
      return {
        version: sanitizeVersion(info.activeVersion) || buildVersion,
        isNativeAndroid: false,
        isWindowsDesktop: true,
        isUsingOtaBundle: Boolean(info.isUsingOtaBundle)
      };
    } catch {
      return {
        version: buildVersion,
        isNativeAndroid: false,
        isWindowsDesktop: true,
        isUsingOtaBundle: false
      };
    }
  }

  return {
    version: buildVersion,
    isNativeAndroid: false,
    isWindowsDesktop: Boolean(desktop),
    isUsingOtaBundle: false
  };
}

function parseVersionScore(ver: string): number[] {
  return ver
    .replace(/^v/i, '')
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map(n => parseInt(n, 10) || 0);
}

function isVersionNewer(candidate: string, current: string): boolean {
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

/**
 * Check latest published app release + OTA web bundle + Windows installer
 */
export async function checkGithubReleaseUpdate(): Promise<GithubReleaseUpdateInfo> {
  const repo = getConfiguredGithubRepo();
  const envInfo = await getCurrentInstalledVersionInfo();

  const apiUrl = `https://api.github.com/repos/${repo}/releases/latest`;
  const response = await fetch(apiUrl, {
    headers: {
      Accept: 'application/vnd.github+json'
    },
    cache: 'no-store'
  });

  if (response.status === 404) {
    throw new Error('Aucune mise à jour publiée disponible pour le moment.');
  }

  if (!response.ok) {
    if (response.status === 403) {
      throw new Error('Limite de requêtes atteinte temporairement. Réessayez dans quelques minutes.');
    }
    throw new Error(`Impossible de contacter le serveur de mise à jour (HTTP ${response.status}).`);
  }

  const release = await response.json();
  const assets: Array<{ name: string; browser_download_url: string }> = release.assets || [];

  const bundleAsset = assets.find(a => a.name === 'web-update-bundle.zip');
  const apkAsset = assets.find(a => a.name.endsWith('.apk'));
  const exeAsset =
    assets.find(a => /setup.*\.exe$/i.test(a.name)) ||
    assets.find(a => a.name.toLowerCase().endsWith('.exe') && !/portable/i.test(a.name));
  const portableExeAsset = assets.find(a => /portable.*\.exe$/i.test(a.name));
  const manifestAsset = assets.find(a => a.name === 'update-manifest.json');

  const nameVersionMatch = typeof release.name === 'string' ? release.name.match(/v?(\d+\.\d+\.\d+)/i) : null;
  const tagVersionMatch = typeof release.tag_name === 'string' ? release.tag_name.match(/v?(\d+\.\d+\.\d+)/i) : null;
  let latestVersion: string =
    sanitizeVersion(release.tag_name) ||
    (tagVersionMatch ? tagVersionMatch[1] : null) ||
    (nameVersionMatch ? nameVersionMatch[1] : null) ||
    envInfo.version;
  let releaseNotes: string = release.body || '';
  let publishedAt: string = release.published_at || new Date().toISOString();

  // Read embedded version inside update-manifest.json if accessible
  if (manifestAsset?.browser_download_url) {
    try {
      const mRes = await fetch(manifestAsset.browser_download_url, { cache: 'no-store' });
      if (mRes.ok) {
        const manifest = await mRes.json();
        if (manifest.version) latestVersion = sanitizeVersion(String(manifest.version)) || latestVersion;
        if (manifest.releaseNotes) releaseNotes = String(manifest.releaseNotes);
        if (manifest.publishedAt) publishedAt = String(manifest.publishedAt);
      }
    } catch {
      // Fallback to release tag/name when browser CORS blocks githubusercontent asset download
    }
  }

  const hasUpdate = isVersionNewer(latestVersion, envInfo.version);

  return {
    hasUpdate,
    currentVersion: envInfo.version,
    latestVersion,
    publishedAt,
    releaseNotes,
    releaseHtmlUrl: release.html_url || '',
    bundleUrl: bundleAsset?.browser_download_url || null,
    apkUrl: apkAsset?.browser_download_url || null,
    exeUrl: exeAsset?.browser_download_url || null,
    portableExeUrl: portableExeAsset?.browser_download_url || null,
    repo: ''
  };
}

/**
 * Clear browser Cache Storage and unregister service workers before reloading web app
 */
export async function forceReloadWebApp(): Promise<void> {
  const desktop = getDesktopBridge();
  if (desktop?.reloadApp) {
    await desktop.reloadApp();
    return;
  }

  if (typeof window !== 'undefined') {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
      await Promise.all(regs.map(r => r.unregister().catch(() => false)));
    }
    if ('caches' in window) {
      const keys = await caches.keys().catch(() => []);
      await Promise.all(keys.map(k => caches.delete(k).catch(() => false)));
    }
    window.location.reload();
  }
}

/**
 * Apply Over-The-Air update inside the installed Android app OR Windows Desktop app
 * without requiring manual reinstallation.
 */
export async function applyGithubOtaUpdate(info: GithubReleaseUpdateInfo): Promise<UpdateApplyResult> {
  if (Capacitor.isNativePlatform()) {
    if (!Capacitor.isPluginAvailable('GithubOta')) {
      return {
        status: 'web-downloads',
        message: `La mise à jour en direct n'est pas disponible sur cette installation. Téléchargez Accordia.apk v${info.latestVersion} ci-dessous.`
      };
    }
    if (!info.bundleUrl) {
      throw new Error('Aucun paquet de mise à jour disponible dans cette version.');
    }
    const result = await GithubOta.installWebBundle({
      url: info.bundleUrl,
      version: info.latestVersion
    });
    return {
      status: 'ota-applied',
      message: `Mise à jour v${result.version} installée ! Redémarrage de l'interface...`
    };
  }

  const desktop = getDesktopBridge();
  if (desktop) {
    // Primary path: zero-reinstall OTA web bundle update directly inside Windows app
    if (desktop.installWebBundle && info.bundleUrl) {
      const result = await desktop.installWebBundle({
        url: info.bundleUrl,
        version: info.latestVersion
      });
      if (result.success) {
        if (desktop.reloadApp) {
          window.setTimeout(() => {
            desktop.reloadApp?.().catch(() => window.location.reload());
          }, 900);
        }
        return {
          status: 'ota-applied',
          message: `Mise à jour v${result.version} appliquée sans réinstallation ! Rechargement en cours...`
        };
      }
    }

    // Fallback: open Windows installer if no OTA bundle is attached to the release
    if (desktop.openExternal && (info.exeUrl || info.portableExeUrl || info.releaseHtmlUrl)) {
      await desktop.openExternal(info.exeUrl || info.portableExeUrl || info.releaseHtmlUrl);
      return {
        status: 'desktop-download',
        message: `Téléchargement de l'installeur Windows v${info.latestVersion} lancé dans votre navigateur.`
      };
    }
  }

  // Web / browser / PWA mode: clear stale caches and surface direct download buttons
  if (typeof window !== 'undefined' && 'caches' in window) {
    const keys = await caches.keys().catch(() => []);
    await Promise.all(keys.map(k => caches.delete(k).catch(() => false)));
  }

  return {
    status: 'web-downloads',
    message: `Version v${info.latestVersion} disponible ! Téléchargez l'application Windows (.exe) ou Android (.apk) ci-dessous, ou rechargez le cache web.`
  };
}

export async function resetToBuiltInApkBundle(): Promise<void> {
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('GithubOta')) {
    await GithubOta.resetToBuiltInBundle();
    return;
  }
  const desktop = getDesktopBridge();
  if (desktop?.resetToBuiltInBundle) {
    await desktop.resetToBuiltInBundle();
  }
}
