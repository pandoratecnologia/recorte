export type Field = { label: string; value: string; icon?: string };

export type Attachment = {
  name: string;
  mime: string;
  size: number;
  /** caminho no Supabase Storage (quando sincronizado) */
  path?: string | null;
  width?: number;
  height?: number;
  pages?: number;
  duration?: number;
  exif?: Record<string, string>;
};

export type Clip = {
  id: string;
  url: string | null;
  title: string;
  description: string;
  note: string;
  image: string | null;
  snapshot: string | null;
  favicon: string | null;
  site: string | null;
  author: string | null;
  publishedAt: string | null;
  type: string;
  typeLocked: boolean;
  folderId: string | null;
  tagIds: string[];
  pinned: boolean;
  favorite: boolean;
  loggedAt: string | null;
  trashedAt: string | null;
  device: string;
  fields: Field[];
  attachment: Attachment | null;
  edited: string[];
  broken: boolean;
  blocked: boolean;
  createdAt: string;
  updatedAt: string;
  openedAt: string | null;
};

export type Folder = {
  id: string;
  name: string;
  color: string;
  icon: string;
  sort: number;
  createdAt: string;
  updatedAt: string;
};

export type Tag = {
  id: string;
  name: string;
  color: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
};

export type Kind = 'clip' | 'folder' | 'tag';
export type Entity = Clip | Folder | Tag;

export type ClipboardKind = 'link' | 'text' | 'image' | 'color' | 'code';

export type ClipboardEntry = {
  id: string;
  kind: ClipboardKind;
  text: string;
  image: string | null;
  width?: number;
  height?: number;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  count: number;
};

export type ClipboardState = {
  items: ClipboardEntry[];
  paused: boolean;
};

export type Section =
  | 'all'
  | 'clipboard'
  | 'calendar'
  | 'unsorted'
  | 'notepad'
  | 'pinned'
  | 'favorites'
  | 'recents'
  | 'logbook'
  | 'trash';

export type Route =
  | { view: 'section'; section: Section }
  | { view: 'folder'; id: string }
  | { view: 'tag'; id: string }
  | { view: 'type'; id: string }
  | { view: 'day'; date: string }
  | { view: 'stats' }
  | { view: 'settings' }
  | { view: 'quick' };

export type Preview = {
  url: string;
  finalUrl: string;
  title: string | null;
  description: string | null;
  image: string | null;
  snapshot: string | null;
  favicon: string | null;
  site: string | null;
  author: string | null;
  publishedAt: string | null;
  type: string;
  fields: Field[];
  blocked: boolean;
  status: number;
  canonical?: string;
  error?: string;
};
