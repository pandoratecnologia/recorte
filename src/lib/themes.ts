// Temas originais do Recorte. Cada tema define tokens para claro e escuro.

type Tokens = {
  bg: string;
  panel: string;
  surface: string;
  raised: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  accentInk: string;
  sidebar: string;
  sideInk?: string;
  sideMuted?: string;
  sideActive?: string;
  grid?: string;
};

export type Theme = { id: string; name: string; collection: string; light: Tokens; dark: Tokens; font?: 'serif' | 'mono' | 'sans' };

const t = (bg: string, panel: string, surface: string, raised: string, ink: string, muted: string, line: string, accent: string, accentInk: string, sidebar: string): Tokens => ({
  bg, panel, surface, raised, ink, muted, line, accent, accentInk, sidebar,
});

export const THEMES: Theme[] = [
  {
    id: 'mesa', name: 'Mesa de corte', collection: 'Clássicos',
    light: { ...t('#eef1ec', '#f6f7f4', '#ffffff', '#ffffff', '#121614', '#59625d', '#dde2dc', '#17805f', '#ffffff', '#123f31'),
      sideInk: '#e6f1ea', sideMuted: '#a3c2b4', sideActive: 'rgb(255 255 255 / 0.13)', grid: 'rgb(18 22 20 / 0.045)' },
    dark: { ...t('#0e1311', '#121916', '#18201c', '#1e2723', '#e7ede9', '#98a59e', '#26322c', '#46d39f', '#05261a', '#0b241c'),
      sideInk: '#dcebe3', sideMuted: '#8fb3a3', sideActive: 'rgb(255 255 255 / 0.09)', grid: 'rgb(231 237 233 / 0.035)' },
  },
  {
    id: 'papel', name: 'Papel', collection: 'Clássicos',
    light: t('#f6f1e7', '#fbf8f1', '#ffffff', '#ffffff', '#221f1a', '#7a7265', '#e6dfd0', '#c2410c', '#ffffff', '#efe8da'),
    dark: t('#17171a', '#1d1d21', '#242429', '#2c2c32', '#ecebe7', '#9b998f', '#34343b', '#fb923c', '#1a1206', '#1a1a1e'),
  },
  {
    id: 'grafite', name: 'Grafite', collection: 'Clássicos',
    light: t('#f2f2f3', '#f8f8f9', '#ffffff', '#ffffff', '#18181b', '#71717a', '#e4e4e7', '#18181b', '#ffffff', '#ebebed'),
    dark: t('#0e0e10', '#141417', '#1b1b1f', '#232328', '#f4f4f5', '#a1a1aa', '#2a2a30', '#f4f4f5', '#0e0e10', '#111114'),
  },
  {
    id: 'jornal', name: 'Jornal', collection: 'Clássicos', font: 'serif',
    light: t('#efeadf', '#f5f1e8', '#fbf9f4', '#ffffff', '#1b1a17', '#6b665c', '#d9d2c1', '#9f1239', '#ffffff', '#e8e2d4'),
    dark: t('#1a1916', '#201f1b', '#272622', '#2f2d28', '#ece6d8', '#a39d8f', '#3a3832', '#fb7185', '#2a0610', '#1d1c19'),
  },
  {
    id: 'oceano', name: 'Oceano', collection: 'Natureza',
    light: t('#eef5f8', '#f5fafc', '#ffffff', '#ffffff', '#0f2530', '#5a7480', '#d5e5ec', '#0e7490', '#ffffff', '#e3eff4'),
    dark: t('#0b1a21', '#0f2029', '#142a35', '#1a3442', '#e3f2f7', '#8fb0bd', '#21404f', '#22d3ee', '#04222a', '#0d1d25'),
  },
  {
    id: 'floresta', name: 'Floresta', collection: 'Natureza',
    light: t('#f0f4ec', '#f7faf4', '#ffffff', '#ffffff', '#16241a', '#62705f', '#dbe5d4', '#3f6212', '#ffffff', '#e6eedf'),
    dark: t('#111a13', '#152018', '#1b281e', '#223125', '#e6f0e3', '#94a690', '#2a3a2d', '#a3e635', '#16210a', '#131d15'),
  },
  {
    id: 'deserto', name: 'Deserto', collection: 'Natureza',
    light: t('#f8efe4', '#fcf6ee', '#ffffff', '#ffffff', '#2b1d12', '#86705c', '#eddcc8', '#b45309', '#ffffff', '#f2e4d3'),
    dark: t('#1c140d', '#221911', '#2a1f16', '#33261b', '#f5e9dc', '#b39c86', '#3e2f22', '#f59e0b', '#2a1600', '#1f160f'),
  },
  {
    id: 'lavanda', name: 'Lavanda', collection: 'Pastéis',
    light: t('#f4f1fa', '#f9f7fd', '#ffffff', '#ffffff', '#221c33', '#726a87', '#e3ddf0', '#7c3aed', '#ffffff', '#ebe6f6'),
    dark: t('#15121e', '#1a1625', '#211c2e', '#292338', '#efeaf9', '#a59cbd', '#332c45', '#c4b5fd', '#1e1236', '#17141f'),
  },
  {
    id: 'pessego', name: 'Pêssego', collection: 'Pastéis',
    light: t('#fdf1ec', '#fff8f5', '#ffffff', '#ffffff', '#2e1a14', '#8a6a60', '#f3dcd3', '#e1543a', '#ffffff', '#f8e6de'),
    dark: t('#1d1311', '#241815', '#2c1e1a', '#352420', '#f8e9e4', '#bb9a90', '#41302a', '#fb8a6e', '#2c0d05', '#201513'),
  },
  {
    id: 'menta', name: 'Menta', collection: 'Pastéis',
    light: t('#edf8f3', '#f5fcf9', '#ffffff', '#ffffff', '#11271e', '#5d7a6e', '#d3ebe0', '#047857', '#ffffff', '#e0f2ea'),
    dark: t('#0d1a15', '#11211b', '#162a22', '#1c332a', '#e1f5ec', '#8db3a3', '#244236', '#34d399', '#032117', '#0f1d18'),
  },
  {
    id: 'terminal', name: 'Terminal', collection: 'Retrô', font: 'mono',
    light: t('#eef3ea', '#f4f8f1', '#fbfdf9', '#ffffff', '#0d2210', '#4f6b52', '#d2dfcf', '#15803d', '#ffffff', '#e3ecdf'),
    dark: t('#050a06', '#08110a', '#0c180e', '#112014', '#b6f5c0', '#5fa46b', '#173320', '#4ade80', '#031007', '#060d08'),
  },
  {
    id: 'fliperama', name: 'Fliperama', collection: 'Retrô',
    light: t('#f7f1ff', '#fbf8ff', '#ffffff', '#ffffff', '#1d1030', '#6f5c8a', '#e6dcf5', '#db2777', '#ffffff', '#efe6fb'),
    dark: t('#0f0a1a', '#140e22', '#1b132d', '#231938', '#f6eaff', '#ad98c9', '#2e2145', '#f472b6', '#2a0517', '#120c1e'),
  },
  {
    id: 'vhs', name: 'VHS', collection: 'Retrô',
    light: t('#f2f0ec', '#f8f6f2', '#ffffff', '#ffffff', '#1c1b22', '#6e6b78', '#e0ddd5', '#2563eb', '#ffffff', '#e9e6df'),
    dark: t('#121218', '#17171f', '#1e1e28', '#262631', '#ecebf5', '#9d9cb0', '#30303d', '#60a5fa', '#06142e', '#14141b'),
  },
];

export const THEME_BY_ID = Object.fromEntries(THEMES.map((th) => [th.id, th]));

export const COLOR_PACKS: Record<string, { name: string; colors: string[] }> = {
  padrao: { name: 'Padrão', colors: ['#e03131', '#f08c00', '#fab005', '#2f9e44', '#0c8599', '#1971c2', '#7048e8', '#c2255c', '#868e96', '#343a40'] },
  ola: { name: 'Olá', colors: ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#9775fa', '#f783ac', '#adb5bd', '#495057'] },
  retro: { name: 'Retrô', colors: ['#c0392b', '#d35400', '#d4a017', '#27ae60', '#16a085', '#2c6fbb', '#8e44ad', '#b03a6f', '#7f8c8d', '#2c3e50'] },
  zen: { name: 'Zen', colors: ['#b5523b', '#c98a3a', '#b8a03a', '#5e8c5a', '#4f8a8b', '#4a6fa5', '#7a5c99', '#a8577e', '#8a8577', '#4a4a48'] },
  calmo: { name: 'Calmo', colors: ['#d9a5a0', '#e0bb94', '#dccf9a', '#a8c8a0', '#9cc8c4', '#9db7d8', '#b8a8d8', '#d8a8c4', '#c4c0b8', '#8a8a92'] },
};

export function applyTheme(themeId: string, appearance: 'system' | 'light' | 'dark') {
  const theme = THEME_BY_ID[themeId] || THEMES[0];
  const dark = appearance === 'dark' || (appearance === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const base = dark ? theme.dark : theme.light;
  const sideDark = !!base.sideInk;
  const tokens: Tokens = {
    sideInk: base.ink,
    sideMuted: base.muted,
    sideActive: `color-mix(in srgb, ${base.surface} 85%, transparent)`,
    grid: dark ? 'rgb(255 255 255 / 0.03)' : 'rgb(0 0 0 / 0.035)',
    ...base,
  };
  const root = document.documentElement;
  root.dataset.side = sideDark ? 'dark' : 'light';
  for (const [k, v] of Object.entries(tokens)) root.style.setProperty(`--${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`, v);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.font = theme.font || 'sans';
  root.style.colorScheme = dark ? 'dark' : 'light';
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', tokens.bg));
}
