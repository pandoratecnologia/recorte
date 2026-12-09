// Ponte com o app de Windows (Electron) e motor de haptics (iOS Taptic Engine + Capacitor + Android).
import type { ClipboardState } from './types';
import { getSettings } from './settings';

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
  notify?: (title: string, body: string) => void;
  /** Histórico do clipboard do Windows (1.0.2+). */
  getClipboardHistory?: () => Promise<ClipboardState>;
  copyClipboardItem?: (id: string) => Promise<boolean>;
  pinClipboardItem?: (id: string) => Promise<ClipboardState>;
  deleteClipboardItem?: (id: string) => Promise<ClipboardState>;
  clearClipboardHistory?: (includePinned?: boolean) => Promise<ClipboardState>;
  setClipboardPaused?: (paused: boolean) => Promise<ClipboardState>;
  onClipboardHistory?: (cb: (state: ClipboardState) => void) => () => void;
  onQuickSave?: (cb: (payload: { text: string; image: string | null }) => void) => () => void;
  /** Ausentes em versões antigas do app (antes da 1.0.1). */
  getUpdateState?: () => Promise<UpdateState>;
  checkForUpdates?: () => Promise<UpdateState>;
  installUpdate?: () => void;
  onUpdateState?: (cb: (state: UpdateState) => void) => () => void;
};

declare global {
  interface Window {
    recorte?: DesktopBridge;
    Capacitor?: {
      Plugins?: {
        Haptics?: {
          impact?: (opts: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void>;
          notification?: (opts: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }) => Promise<void>;
          selectionChanged?: () => Promise<void>;
        };
      };
    };
    webkit?: {
      messageHandlers?: {
        haptic?: { postMessage: (style: string) => void };
      };
    };
  }
}

export const bridge = typeof window !== 'undefined' ? window.recorte : undefined;
export const isDesktop = !!bridge;
export const isIOS =
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

export function deviceName(): string {
  if (isDesktop) return 'Windows';
  const ua = navigator.userAgent;
  const mobile = /Android|iPhone|iPad|Mobile/i.test(ua);
  const os = /Android/i.test(ua) ? 'Android' : isIOS ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  return mobile ? `Celular (${os || browser})` : `Navegador (${browser}${os ? ' · ' + os : ''})`;
}

export function uid(): string {
  return crypto.randomUUID();
}

export type HapticStyle = 'light' | 'medium' | 'heavy' | 'selection' | 'success' | 'warning' | 'error';

// Truque nativo do iOS 17.4+ (Safari e PWA): clicar em um <label> vinculado a
// <input type="checkbox" switch> dentro de um gesto do usuário aciona o Taptic Engine real do iPhone.
let iosSwitchLabel: HTMLLabelElement | null = null;
function triggerIosTaptic() {
  if (typeof document === 'undefined') return;
  if (!iosSwitchLabel) {
    const id = '__recorte_taptic__';
    const label = document.createElement('label');
    label.htmlFor = id;
    label.setAttribute('aria-hidden', 'true');
    label.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden;';
    const input = document.createElement('input');
    input.id = id;
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    label.appendChild(input);
    document.body?.appendChild(label);
    iosSwitchLabel = label;
  }
  iosSwitchLabel.click();
}

/**
 * Feedback tátil multiplataforma:
 * 1) Bridge nativa iOS (Capacitor / WKWebView) quando empacotado em app iOS
 * 2) Taptic Engine do Safari/PWA no iOS 17.4+ (switch nativo)
 * 3) navigator.vibrate() no Android
 */
export function haptic(style: HapticStyle | number = 'light') {
  try {
    if (!getSettings().haptics) return;
    const kind: HapticStyle =
      typeof style === 'number' ? (style >= 15 ? 'heavy' : style >= 11 ? 'medium' : 'light') : style;

    // 1. App nativo iOS (Capacitor ou WKWebView)
    const cap = window.Capacitor?.Plugins?.Haptics;
    if (cap) {
      if (kind === 'selection') cap.selectionChanged?.();
      else if (kind === 'success' || kind === 'warning' || kind === 'error')
        cap.notification?.({ type: kind.toUpperCase() as 'SUCCESS' | 'WARNING' | 'ERROR' });
      else cap.impact?.({ style: kind.toUpperCase() as 'LIGHT' | 'MEDIUM' | 'HEAVY' });
      return;
    }
    if (window.webkit?.messageHandlers?.haptic) {
      window.webkit.messageHandlers.haptic.postMessage(kind);
      return;
    }

    // 2. iPhone / iPad Safari & PWA (iOS 17.4+ Taptic Engine)
    if (isIOS) {
      triggerIosTaptic();
      if (kind === 'success' || kind === 'heavy') {
        setTimeout(triggerIosTaptic, 62);
      } else if (kind === 'warning' || kind === 'error') {
        setTimeout(triggerIosTaptic, 55);
        setTimeout(triggerIosTaptic, 120);
      }
      return;
    }

    // 3. Android / navegadores com Vibration API
    if ('vibrate' in navigator) {
      const patterns: Record<HapticStyle, number | number[]> = {
        selection: 6,
        light: 9,
        medium: 14,
        heavy: 22,
        success: [10, 42, 16],
        warning: [14, 38, 14],
        error: [20, 40, 20, 40, 24],
      };
      navigator.vibrate(typeof style === 'number' ? style : patterns[kind]);
    }
  } catch {
    /* sem vibração */
  }
}

export function openUrl(url: string) {
  if (!/^(https?:|mailto:)/i.test(url)) return; // nunca javascript:, data:, file: etc.
  if (bridge) bridge.openExternal(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * No iOS o teclado só abre se o foco acontecer dentro do toque. Chame isto no próprio toque antes de
 * abrir um editor: um campo invisível recebe o foco agora e o editor o "rouba" logo depois,
 * com o teclado já aberto.
 */
export function primeKeyboard() {
  if (!isIOS) return;
  try {
    const el = document.createElement('input');
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;border:0;padding:0;pointer-events:none;';
    document.body.appendChild(el);
    el.focus();
    setTimeout(() => el.remove(), 1200);
  } catch {
    /* sem teclado antecipado */
  }
}
