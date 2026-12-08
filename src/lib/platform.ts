// Ponte com o app de Windows (Electron). No navegador, `bridge` é undefined.

export type UpdateState = {
  status: 'idle' | 'unsupported' | 'checking' | 'latest' | 'downloading' | 'ready' | 'error';
  current: string;
  version: string | null;
  progress: number;
  error: string | null;
  checkedAt: number | null;
};

export type DesktopBridge = {
  platform: 'windows';
  preview: (url: string) => Promise<unknown>;
  checkLink: (url: string) => Promise<{ ok: boolean; status: number }>;
  readClipboard: () => Promise<{ text: string; image: string | null; files: string[] }>;
  openExternal: (url: string) => void;
  showItemInFolder: (path: string) => void;
  getOpenAtLogin: () => Promise<boolean>;
  setOpenAtLogin: (v: boolean) => Promise<boolean>;
  onNavigate: (cb: (hash: string) => void) => () => void;
  closeQuick: () => void;
  openMain: (hash?: string) => void;
  /** Ausentes em versões antigas do app (antes da 1.0.1). */
  getUpdateState?: () => Promise<UpdateState>;
  checkForUpdates?: () => Promise<UpdateState>;
  installUpdate?: () => void;
  onUpdateState?: (cb: (state: UpdateState) => void) => () => void;
};

declare global {
  interface Window {
    recorte?: DesktopBridge;
  }
}

export const bridge = typeof window !== 'undefined' ? window.recorte : undefined;
export const isDesktop = !!bridge;

export function deviceName(): string {
  if (isDesktop) return 'Windows';
  const ua = navigator.userAgent;
  const mobile = /Android|iPhone|iPad|Mobile/i.test(ua);
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  return mobile ? `Celular (${os || browser})` : `Navegador (${browser}${os ? ' · ' + os : ''})`;
}

export function uid(): string {
  return crypto.randomUUID();
}

export function haptic(ms = 8) {
  try {
    if ('vibrate' in navigator) navigator.vibrate(ms);
  } catch {
    /* sem vibração */
  }
}

export function openUrl(url: string) {
  if (!/^(https?:|mailto:)/i.test(url)) return; // nunca javascript:, data:, file: etc.
  if (bridge) bridge.openExternal(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
}
