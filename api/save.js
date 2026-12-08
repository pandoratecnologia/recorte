import { fetchPreview, isPublicHttpUrl, resolvedUrl, snapshotUrl } from '../shared/preview.mjs';
import { inferTypeFromUrl } from '../shared/contentTypes.mjs';

// POST /api/save  { key, url }  (ou { key, text } com um link no meio do texto)
// Usado pelo Atalho do iPhone na folha de Compartilhar. Busca a prévia do link
// e grava o clipe na biblioteca do dono da chave (função save_clip_with_key).
// Responde em texto simples para o Atalho mostrar direto na notificação.

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';

function extractUrl(text) {
  const m = text.match(/https?:\/\/[^\s<>"'`]+/i);
  if (m) return m[0].replace(/[),.;!?]+$/, '');
  const bare = text.trim().match(/^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s]*)?$/i);
  return bare ? `https://${bare[0]}` : null;
}

function readBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = Object.fromEntries(new URLSearchParams(body));
    }
  }
  return body && typeof body === 'object' ? body : {};
}

/** Valores que chegam do Atalho podem vir como lista (várias entradas) ou com espaços. */
function str(v) {
  if (Array.isArray(v)) v = v[0];
  return v == null ? '' : String(v).trim();
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('tempo esgotado')), ms))]);
}

function buildClip({ url, note, title }, p) {
  return {
    url: url || null,
    title: title || p?.title || url || note.slice(0, 80) || 'Nota',
    description: p?.description || '',
    note,
    image: p?.image || null,
    // Sem prévia (site lento ou bloqueado), a captura de tela ainda dá uma imagem ao clipe.
    snapshot: p?.snapshot || (!p?.image && url && isPublicHttpUrl(url) ? snapshotUrl(url) : null),
    favicon: p?.favicon || null,
    site: p?.site || null,
    author: p?.author || null,
    publishedAt: p?.publishedAt || null,
    type: p?.type || (url ? inferTypeFromUrl(url) : 'note'),
    typeLocked: false,
    folderId: null,
    tagIds: [],
    pinned: false,
    favorite: false,
    loggedAt: null,
    trashedAt: null,
    fields: Array.isArray(p?.fields) ? p.fields.slice(0, 20) : [],
    attachment: null,
    edited: [],
    broken: !!p?.status && p.status >= 400 && ![401, 403, 429].includes(p.status) && !p.blocked,
    blocked: !!p?.blocked,
    openedAt: null,
  };
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  const reply = (status, text) => {
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    return res.status(status).send(text);
  };

  if (req.method !== 'POST') return reply(405, 'Use POST com { key, url }.');
  if (!SUPABASE_URL || !SUPABASE_KEY) return reply(500, 'O servidor do Recorte está sem o Supabase configurado.');

  // Nomes de campo sem diferenciar maiúsculas (o Atalhos às vezes capitaliza: "Url", "Key").
  const body = Object.fromEntries(Object.entries(readBody(req)).map(([k, v]) => [k.trim().toLowerCase(), v]));
  const query = req.query || {};
  const key = str(body.key || body.chave || req.headers['x-recorte-key'] || query.key);
  let raw = str(body.url) || str(body.link) || str(body.text) || str(body.texto) || str(body.input) || str(body.entrada) || str(query.url);
  if (!raw) {
    // Último recurso: qualquer outro campo de texto que traga um link.
    for (const [k, v] of Object.entries(body)) {
      if (['key', 'chave', 'title'].includes(k)) continue;
      const s = str(v);
      if (s && extractUrl(s)) {
        raw = s;
        break;
      }
    }
  }
  const title = str(body.title).slice(0, 300);
  if (!key) return reply(401, 'Falta a chave do atalho. Gere em Recorte → Ajustes → Atalho do iPhone.');
  if (!raw) {
    const fields = Object.keys(body).filter((k) => k !== 'key' && k !== 'chave');
    return reply(
      400,
      fields.length
        ? `Nada para salvar: o campo url chegou vazio (campos recebidos: ${fields.join(', ')}). Confira se o valor de url é a variável Entrada de Atalho.`
        : 'Nada para salvar: falta o campo url no corpo JSON do atalho, com a variável Entrada de Atalho.',
    );
  }

  const url = extractUrl(raw);
  // Texto sem link vira nota; texto com link guarda o restante como nota do clipe.
  const note = url ? raw.replace(url, ' ').replace(/[ \t]{2,}/g, ' ').trim().slice(0, 5000) : raw.slice(0, 20000);

  const rpc = (name, args) =>
    fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${SUPABASE_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify(args),
    });

  // Confere a chave antes de buscar qualquer coisa na internet.
  try {
    const ok = await rpc('check_capture_key', { p_key: key });
    const valid = await ok.json().catch(() => null);
    if (ok.status === 404) return reply(500, 'Falta rodar a parte "Atalho do iPhone" do schema.sql no Supabase.');
    if (valid !== true) return reply(401, 'Chave do atalho inválida. Gere uma nova em Ajustes → Atalho do iPhone.');
  } catch {
    return reply(502, 'Não consegui falar com o Supabase. Tente de novo.');
  }

  let preview = null;
  if (url && isPublicHttpUrl(url)) {
    preview = await withTimeout(fetchPreview(url, { budgetMs: 7000 }), 8000).catch(() => null);
  }
  const clip = buildClip({ url: preview ? resolvedUrl(url, preview.finalUrl) : url, note, title }, preview);

  let r;
  try {
    r = await rpc('save_clip_with_key', { p_key: key, p_clip: clip });
  } catch {
    return reply(502, 'Não consegui falar com o Supabase. Tente de novo.');
  }

  const data = await r.json().catch(() => null);
  if (!r.ok) {
    const msg = data?.message || '';
    if (/Could not find the function|PGRST202/.test(msg + (data?.code || ''))) {
      return reply(500, 'Falta rodar a parte "Atalho do iPhone" do schema.sql no Supabase.');
    }
    if (data?.code === '28000') return reply(401, 'Chave do atalho inválida. Gere uma nova em Ajustes → Atalho do iPhone.');
    if (data?.code === '54000') return reply(429, msg);
    return reply(r.status === 400 ? 400 : 502, msg || 'Não foi possível salvar.');
  }

  const saved = data?.title || clip.title;
  return reply(200, data?.duplicate ? `Já estava no Recorte: ${saved}` : `Salvo no Recorte: ${saved}`);
}
