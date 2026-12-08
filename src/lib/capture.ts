import type { Attachment, Clip, Preview } from './types';
import { addClip, deleteForever, findDuplicate, getDb, newClip, putAttachmentBlob, updateClip } from './db';
import { extractUrl, hostOf, loadPreview } from './preview';
import { typeFromMime } from '../../shared/contentTypes.mjs';
import { isShortener, resolvedUrl } from '../../shared/links.mjs';
import { levelFor } from './stats';
import { toast } from '../components/ui';
import { getSettings } from './settings';
import { selectClip } from './router';

/** Aplica a prévia sem sobrescrever o que o usuário editou. */
export function mergePreview(c: Clip, p: Preview): Partial<Clip> {
  const keep = (k: string) => c.edited.includes(k);
  // t.co, bit.ly etc.: guarda o destino, que é o que interessa abrir e buscar depois.
  // Se o destino já é outro clipe, mantém o link curto para não criar dois clipes iguais.
  const target = resolvedUrl(c.url, p.finalUrl);
  const url = keep('url') || target === c.url || (target && findDuplicate(target, c.id)) ? c.url : target;
  return {
    url,
    title: keep('title') ? c.title : p.title || c.title,
    description: keep('description') ? c.description : p.description || c.description,
    image: keep('image') ? c.image : p.image || c.image,
    snapshot: p.snapshot,
    favicon: p.favicon,
    site: p.site,
    author: p.author,
    publishedAt: p.publishedAt,
    type: c.typeLocked ? c.type : p.type || c.type,
    fields: p.fields || [],
    blocked: p.blocked,
    broken: p.status >= 400 && p.status !== 403 && p.status !== 429,
  };
}

export async function refreshPreview(id: string) {
  const c = getDb().clipById.get(id);
  if (!c?.url) return;
  try {
    const p = await loadPreview(c.url);
    await updateClip(id, (cur) => mergePreview(cur, p));
  } catch (err) {
    toast(`Não consegui atualizar a prévia: ${(err as Error).message}`, { tone: 'error' });
  }
}

const REPAIR_KEY = 'recorte:repair-v1';

/** Clipe salvo sem metadados úteis (bloqueio, encurtador, título = endereço). */
function hasWeakPreview(c: Clip) {
  if (!c.url || c.trashedAt || c.attachment || c.edited.includes('title')) return false;
  if (isShortener(c.url)) return true;
  if (c.image) return false;
  const host = hostOf(c.url);
  return c.blocked || c.title === c.url || c.title === host || c.title === `www.${host}`;
}

/**
 * Uma vez por clipe e por aparelho, busca de novo a prévia dos clipes que ficaram sem título
 * ou imagem (por exemplo, links do t.co ou sites que barravam a busca antes da correção).
 */
export async function repairWeakPreviews(limit = 15) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  let done: string[] = [];
  try {
    done = JSON.parse(localStorage.getItem(REPAIR_KEY) || '[]');
  } catch {
    done = [];
  }
  const seen = new Set(done);
  const todo = getDb().clips.filter((c) => !seen.has(c.id) && hasWeakPreview(c)).slice(0, limit);
  for (const c of todo) {
    let p: Preview;
    try {
      p = await loadPreview(c.url!);
    } catch {
      continue; // falha de rede: tenta de novo na próxima abertura
    }
    if ((p as Preview & { error?: string }).error || !p.status) continue; // site fora do ar ou lento: tenta depois
    seen.add(c.id);
    try {
      localStorage.setItem(REPAIR_KEY, JSON.stringify([...seen].slice(-2000)));
    } catch {
      /* armazenamento indisponível */
    }
    // Só aplica se a nova prévia for melhor do que o que o clipe já tem.
    const host = hostOf(p.finalUrl || c.url);
    const weakTitle = !p.title || p.title === host || p.title === p.finalUrl || p.title === c.url;
    const improves = (!weakTitle && p.title !== c.title) || (!!p.image && !c.image) || resolvedUrl(c.url, p.finalUrl) !== c.url;
    if (improves) await updateClip(c.id, (cur) => mergePreview(cur, p)).catch(() => null);
  }
}

function celebrate(before: number) {
  if (!getSettings().whimsy) return;
  const a = levelFor(before);
  const b = levelFor(before + 1);
  if (b.level > a.level) toast(`Novo nível: ${b.name}!`, { tone: 'level' });
}

export async function saveClip(partial: Partial<Clip>, opts: { preview?: Preview | null; blob?: Blob | null } = {}) {
  const before = getDb().clips.length;
  let clip = newClip(partial);
  if (opts.preview) clip = { ...clip, ...mergePreview(clip, opts.preview), title: partial.title || opts.preview.title || clip.title };
  if (!clip.title) clip.title = clip.url ? clip.url : (clip.note || clip.description).split('\n')[0].slice(0, 80) || 'Nota sem título';
  await addClip(clip);
  if (opts.blob) await putAttachmentBlob(clip.id, opts.blob);
  celebrate(before);
  if (clip.url && !opts.preview) {
    const original = clip.url;
    loadPreview(original)
      .then(async (p) => {
        // Link curto (t.co…) cujo destino já estava salvo: desfaz o clipe novo e mostra o antigo.
        const target = resolvedUrl(original, p.finalUrl);
        const existing = target !== original ? findDuplicate(target, clip.id) : null;
        const cur = getDb().clipById.get(clip.id);
        const hasUserData = !!cur && (!!cur.note || cur.tagIds.length > 0 || !!cur.folderId || !!cur.attachment || cur.edited.length > 0 || cur.pinned || cur.favorite);
        if (existing && cur && !hasUserData) {
          await deleteForever([clip.id]);
          toast(`Já estava no Recorte: ${existing.title}`, { action: { label: 'Ver', run: () => selectClip(existing.id) } });
          return;
        }
        if (existing) toast(`Esse link já estava salvo: ${existing.title}`, { action: { label: 'Ver', run: () => selectClip(existing.id) } });
        await updateClip(clip.id, (c) => mergePreview(c, p));
      })
      .catch(() => null);
  }
  return clip;
}

export async function describeFile(file: File | Blob, name: string): Promise<Attachment> {
  const att: Attachment = { name, mime: file.type || 'application/octet-stream', size: file.size, path: null };
  try {
    if (att.mime.startsWith('image/')) {
      const bmp = await createImageBitmap(file);
      att.width = bmp.width;
      att.height = bmp.height;
      bmp.close();
      if (/jpe?g/.test(att.mime)) att.exif = await readExif(file);
    } else if (att.mime === 'application/pdf') {
      const text = new TextDecoder('latin1').decode(await file.slice(0, Math.min(file.size, 4_000_000)).arrayBuffer());
      const count = text.match(/\/Type\s*\/Page[^s]/g)?.length;
      if (count) att.pages = count;
    } else if (att.mime.startsWith('audio/') || att.mime.startsWith('video/')) {
      att.duration = await mediaDuration(file, att.mime);
    }
  } catch {
    /* metadados opcionais */
  }
  return att;
}

function mediaDuration(file: Blob, mime: string) {
  return new Promise<number | undefined>((resolve) => {
    const el = document.createElement(mime.startsWith('audio/') ? 'audio' : 'video');
    const url = URL.createObjectURL(file);
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(el.duration) ? Math.round(el.duration) : undefined);
    };
    el.onerror = () => resolve(undefined);
    el.src = url;
  });
}

/** Leitor EXIF mínimo: câmera, data e dimensões originais. */
async function readExif(file: Blob): Promise<Record<string, string> | undefined> {
  const buf = new DataView(await file.slice(0, 128 * 1024).arrayBuffer());
  if (buf.getUint16(0) !== 0xffd8) return;
  let off = 2;
  while (off < buf.byteLength - 4) {
    const marker = buf.getUint16(off);
    const len = buf.getUint16(off + 2);
    if (marker === 0xffe1 && buf.getUint32(off + 4) === 0x45786966) {
      const tiff = off + 10;
      const le = buf.getUint16(tiff) === 0x4949;
      const u16 = (o: number) => buf.getUint16(o, le);
      const u32 = (o: number) => buf.getUint32(o, le);
      const str = (o: number, n: number) => {
        let s = '';
        for (let i = 0; i < n; i++) {
          const ch = buf.getUint8(o + i);
          if (!ch) break;
          s += String.fromCharCode(ch);
        }
        return s.trim();
      };
      const out: Record<string, string> = {};
      const names: Record<number, string> = { 0x010f: 'Fabricante', 0x0110: 'Modelo', 0x0132: 'Data', 0x9003: 'Capturada em', 0xa434: 'Lente' };
      const readIfd = (ifd: number, depth = 0) => {
        const n = u16(ifd);
        for (let i = 0; i < n; i++) {
          const e = ifd + 2 + i * 12;
          const tag = u16(e);
          const count = u32(e + 4);
          if (tag === 0x8769 && depth === 0) readIfd(tiff + u32(e + 8), 1);
          else if (names[tag] && u16(e + 2) === 2) out[names[tag]] = str(count > 4 ? tiff + u32(e + 8) : e + 8, count);
        }
      };
      readIfd(tiff + u32(tiff + 4));
      return Object.keys(out).length ? out : undefined;
    }
    off += 2 + len;
  }
}

export async function saveFile(file: File | Blob, name = (file as File).name || 'arquivo', extra: Partial<Clip> = {}) {
  if (file.size > 50 * 1024 * 1024) toast('Arquivo acima de 50 MB: fica neste aparelho e não sincroniza.', { tone: 'error' });
  const attachment = await describeFile(file, name);
  const type = typeFromMime(attachment.mime, name);
  return saveClip({ title: name.replace(/\.[^.]+$/, ''), attachment, type, ...extra }, { blob: file });
}

/** Salva o que veio de colar, arrastar, compartilhar ou da área de transferência. */
export async function saveFromText(text: string, title?: string) {
  const url = extractUrl(text);
  if (url) {
    const rest = text.replace(url, '').trim();
    return saveClip({ url, title: title || '', note: rest && rest !== title ? rest : '' });
  }
  const quote = /^["“«].+["”»]$/s.test(text.trim());
  return saveClip({ note: text, title: title || '', type: quote ? 'quote' : 'note' });
}

export async function handleDataTransfer(dt: DataTransfer) {
  const files = [...dt.files];
  if (files.length) {
    for (const f of files) await saveFile(f);
    toast(files.length > 1 ? `${files.length} arquivos salvos` : 'Arquivo salvo');
    return true;
  }
  const uri = dt.getData('text/uri-list') || dt.getData('text/plain');
  if (uri) {
    await saveFromText(uri.split('\n').find((l) => !l.startsWith('#')) || uri);
    toast('Clipe salvo');
    return true;
  }
  return false;
}
