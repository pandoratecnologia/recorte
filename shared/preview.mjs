// Busca metadados de um link: Open Graph, meta tags, JSON-LD e oEmbed.
// Roda em Node 18+ (Vercel, Electron) e em service workers de extensão (fetch global).

import { inferTypeFromUrl, typeFromSchema, typeFromOg } from './contentTypes.mjs';
import { isShortener } from './links.mjs';
export { isShortener, resolvedUrl } from './links.mjs';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Recorte/1.0';
// Sites que barram navegadores desconhecidos costumam liberar os robôs de prévia das redes sociais.
const BOT_UAS = ['facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'Twitterbot/1.0'];
const MAX_BYTES = 1_500_000;
const TIMEOUT_MS = 9000;

/** Bloqueia endereços internos para a função pública não virar proxy de rede local. */
export function isPublicHttpUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(u.protocol)) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false;
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(h)) return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)) return false;
  // IPv6: loopback, ::/96 (inclui ::ffff: e IPv4 compatível), NAT64, ULA, link-local e site-local.
  if (h.includes(':') && (h.startsWith('::') || h.startsWith('64:ff9b:') || /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || /^fe[c-f]/.test(h))) return false;
  return true;
}

/**
 * Página intermediária que redireciona por <meta refresh> ou location.replace.
 * - Em encurtadores (t.co, bit.ly…): vale meta refresh (inclusive em <noscript>) e redirecionamento por script.
 * - Nos demais sites: só um <meta refresh> de primeiro nível, fora de <noscript>, em página bem pequena.
 */
function softRedirectTarget(html, base, { shortener = false } = {}) {
  if (!html || html.length > 20000) return null;
  if (!shortener && html.length > 4000) return null;
  const scope = shortener ? html : html.replace(/<noscript\b[\s\S]*?<\/noscript>/gi, '');
  let target = null;
  for (const tag of scope.match(/<meta\b[^>]*>/gi) || []) {
    const a = parseAttrs(tag);
    if ((a['http-equiv'] || '').toLowerCase() !== 'refresh') continue;
    const m = (a.content || '').match(/^\s*(\d*)\s*[;,]?\s*url\s*=\s*['"]?([^'"]+)/i);
    if (m && Number(m[1] || 0) <= 5) target = m[2].trim();
    break;
  }
  if (!target && shortener) {
    for (const [, code] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
      const m =
        code.match(/(?:^|[\s;{(])(?:window\.|document\.|top\.)?location\.(?:replace|assign)\(\s*["']([^"']+)["']\s*\)/) ||
        code.match(/(?:^|[\s;{(])(?:window\.|document\.|top\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']/);
      if (m) {
        target = m[1].replaceAll('\\/', '/');
        break;
      }
    }
  }
  if (!target) return null;
  try {
    const u = new URL(decode(target), base);
    return /^https?:$/.test(u.protocol) && u.toString() !== base ? u.toString() : null;
  } catch {
    return null;
  }
}

const hasSocialMeta = (html) => /<meta\b[^>]*(?:property|name)\s*=\s*["']?(?:og:title|og:image|twitter:title)/i.test(html || '');
const CHALLENGE = /<title>\s*(just a moment|attention required|access denied|verifying you are human|um momento|are you a robot)/i;

/** Título legível a partir do endereço ("/2024/05/minha-materia-123.html" → "Minha materia"). */
export function titleFromSlug(url) {
  let parts;
  try {
    parts = new URL(url).pathname.split('/').filter(Boolean);
  } catch {
    return null;
  }
  for (let i = parts.length - 1; i >= 0; i--) {
    let seg;
    try {
      seg = decodeURIComponent(parts[i]);
    } catch {
      seg = parts[i];
    }
    seg = seg.replace(/\.(?:[gs]?html?|php|aspx?|jsp)$/i, '').replace(/[-_](?:[a-z]*\d[a-z\d]{4,}|id\d+)$/i, '');
    const words = seg.split(/[-_+]+/).filter((w) => w && !/^\d+$/.test(w) && !/^[a-z\d]{16,}$/i.test(w));
    if (words.length >= 3) {
      const t = words.join(' ');
      return t.charAt(0).toUpperCase() + t.slice(1);
    }
  }
  return null;
}

export function snapshotUrl(url) {
  return `https://s0.wp.com/mshots/v1/${encodeURIComponent(url)}?w=1200&h=800`;
}

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  laquo: '«', raquo: '»', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', deg: '°', euro: '€', pound: '£', times: '×',
  aacute: 'á', agrave: 'à', acirc: 'â', atilde: 'ã', auml: 'ä', eacute: 'é', egrave: 'è', ecirc: 'ê', iacute: 'í', oacute: 'ó', ocirc: 'ô', otilde: 'õ', ouml: 'ö',
  uacute: 'ú', uuml: 'ü', ccedil: 'ç', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ccedil: 'Ç', Atilde: 'Ã', Otilde: 'Õ', Ecirc: 'Ê',
};
const decode = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED[n] ?? NAMED[n.toLowerCase()] ?? m);

const clean = (s, max = 600) => {
  if (s == null) return null;
  const v = decode(String(s)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!v) return null;
  return v.length > max ? v.slice(0, max - 1) + '…' : v;
};

function parseAttrs(tag) {
  const attrs = {};
  const re = /([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let m;
  while ((m = re.exec(tag))) attrs[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? '';
  return attrs;
}

function readMeta(html) {
  const meta = {};
  const head = html.slice(0, 400_000);
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = parseAttrs(m[0]);
    const key = (a.property || a.name || a.itemprop || '').toLowerCase();
    if (key && a.content != null && meta[key] == null) meta[key] = a.content;
  }
  const links = [];
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) links.push(parseAttrs(m[0]));
  const title = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const lang = head.match(/<html[^>]*\blang=["']?([\w-]+)/i)?.[1];
  return { meta, links, title, lang };
}

function readJsonLd(html) {
  const out = [];
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(m[1].trim());
      const walk = (node) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) return node.forEach(walk);
        if (node['@graph']) walk(node['@graph']);
        if (node['@type']) out.push(node);
      };
      walk(data);
    } catch {
      /* JSON-LD inválido: ignora */
    }
  }
  return out;
}

const first = (v) => (Array.isArray(v) ? v[0] : v);
const nameOf = (v) => {
  v = first(v);
  if (!v) return null;
  if (typeof v === 'string') return v;
  return v.name || v['@id'] || null;
};
const namesOf = (v, n = 4) => {
  if (!v) return null;
  const arr = (Array.isArray(v) ? v : [v]).map(nameOf).filter(Boolean);
  return arr.length ? arr.slice(0, n).join(', ') : null;
};
const imageOf = (v) => {
  v = first(v);
  if (!v) return null;
  if (typeof v === 'string') return v;
  return v.url || v.contentUrl || null;
};

/** ISO 8601 (PT1H30M) → "1 h 30 min" */
export function humanDuration(iso) {
  if (!iso || typeof iso !== 'string') return null;
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
  if (!m) return iso;
  const [, d, h, min, s] = m.map((x) => (x ? Number(x) : 0));
  const total = d * 1440 + h * 60 + min + (s >= 30 ? 1 : 0);
  if (!total) return s ? `${s} s` : null;
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return [hh ? `${hh} h` : '', mm ? `${mm} min` : ''].filter(Boolean).join(' ');
}

const money = (price, currency) => {
  if (price == null || price === '') return null;
  const n = Number(String(price).replace(',', '.'));
  if (!Number.isFinite(n)) return String(price);
  try {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: currency || 'BRL' }).format(n);
  } catch {
    return `${currency || ''} ${n}`.trim();
  }
};

const addressOf = (a) => {
  a = first(a);
  if (!a) return null;
  if (typeof a === 'string') return a;
  if (a.address) return addressOf(a.address);
  return [a.streetAddress, a.addressLocality, a.addressRegion, a.addressCountry && nameOf(a.addressCountry)].filter(Boolean).join(', ') || a.name || null;
};

/** Extrai campos estruturados por tipo a partir do JSON-LD. */
function fieldsFromLd(node, type) {
  const f = [];
  const push = (label, value, icon) => {
    const v = clean(value, 160);
    if (v) f.push({ label, value: v, icon });
  };
  const rating = first(node.aggregateRating);
  if (rating?.ratingValue) {
    const best = rating.bestRating || 5;
    push('Avaliação', `${Number(rating.ratingValue).toFixed(1).replace('.0', '')}/${best}${rating.ratingCount || rating.reviewCount ? ` (${rating.ratingCount || rating.reviewCount})` : ''}`, 'Star');
  }
  switch (type) {
    case 'shopping': {
      const offer = first(node.offers?.offers || node.offers);
      if (offer) {
        push('Preço', money(offer.price ?? offer.lowPrice, offer.priceCurrency), 'Tag');
        const av = String(offer.availability || '').split('/').pop();
        const avMap = { InStock: 'Em estoque', OutOfStock: 'Esgotado', PreOrder: 'Pré-venda', LimitedAvailability: 'Poucas unidades', OnlineOnly: 'Só online' };
        push('Disponibilidade', avMap[av] || av, 'PackageCheck');
      }
      push('Marca', nameOf(node.brand), 'BadgeCheck');
      push('SKU', node.sku, 'Barcode');
      break;
    }
    case 'recipe': {
      push('Rende', first(node.recipeYield), 'Users');
      push('Preparo', humanDuration(node.prepTime), 'Timer');
      push('Cozimento', humanDuration(node.cookTime), 'Flame');
      push('Tempo total', humanDuration(node.totalTime), 'Clock');
      push('Calorias', node.nutrition?.calories, 'Zap');
      if (Array.isArray(node.recipeIngredient)) push('Ingredientes', `${node.recipeIngredient.length}`, 'ListChecks');
      push('Cozinha', namesOf(node.recipeCuisine), 'Globe');
      break;
    }
    case 'movie':
    case 'tv': {
      push('Direção', namesOf(node.director, 2), 'Clapperboard');
      push('Duração', humanDuration(node.duration), 'Clock');
      push('Elenco', namesOf(node.actor, 4), 'Users');
      push('Gênero', namesOf(node.genre, 3), 'Tags');
      push('Lançamento', node.datePublished || node.startDate, 'Calendar');
      if (node.numberOfSeasons) push('Temporadas', node.numberOfSeasons, 'Layers');
      push('Classificação', node.contentRating, 'ShieldCheck');
      break;
    }
    case 'book': {
      push('Autor', namesOf(node.author, 3), 'PenLine');
      push('Páginas', node.numberOfPages, 'BookOpen');
      push('ISBN', node.isbn, 'Barcode');
      push('Editora', nameOf(node.publisher), 'Building');
      push('Publicação', node.datePublished, 'Calendar');
      break;
    }
    case 'job': {
      push('Empresa', nameOf(node.hiringOrganization), 'Building2');
      push('Local', addressOf(node.jobLocation) || (node.jobLocationType === 'TELECOMMUTE' ? 'Remoto' : null), 'MapPin');
      const sal = node.baseSalary?.value;
      if (sal) push('Salário', sal.value ? money(sal.value, node.baseSalary.currency) : [money(sal.minValue, node.baseSalary.currency), money(sal.maxValue, node.baseSalary.currency)].filter(Boolean).join(' – '), 'Wallet');
      push('Regime', namesOf(node.employmentType), 'Briefcase');
      push('Publicada', node.datePosted, 'Calendar');
      break;
    }
    case 'event': {
      push('Início', node.startDate, 'CalendarClock');
      push('Local', nameOf(node.location) || addressOf(node.location), 'MapPin');
      const offer = first(node.offers);
      if (offer) push('Ingresso', money(offer.price ?? offer.lowPrice, offer.priceCurrency), 'Ticket');
      push('Organização', nameOf(node.organizer), 'Users');
      break;
    }
    case 'restaurant':
    case 'place':
    case 'travel': {
      push('Endereço', addressOf(node.address || node), 'MapPin');
      push('Faixa de preço', node.priceRange, 'DollarSign');
      push('Cozinha', namesOf(node.servesCuisine), 'UtensilsCrossed');
      push('Telefone', node.telephone, 'Phone');
      if (node.geo?.latitude) push('Coordenadas', `${node.geo.latitude}, ${node.geo.longitude}`, 'Navigation');
      push('Estrelas', node.starRating?.ratingValue, 'Star');
      break;
    }
    case 'course': {
      push('Instituição', nameOf(node.provider), 'School');
      push('Carga horária', humanDuration(first(node.hasCourseInstance)?.courseWorkload || node.timeRequired), 'Clock');
      push('Nível', node.educationalLevel, 'BarChart3');
      break;
    }
    case 'game':
    case 'app': {
      push('Desenvolvedor', nameOf(node.author || node.publisher || node.creator), 'Building');
      push('Plataforma', namesOf(node.operatingSystem || node.gamePlatform, 3), 'Monitor');
      push('Categoria', namesOf(node.applicationCategory || node.genre, 2), 'Tags');
      const offer = first(node.offers);
      if (offer) push('Preço', Number(offer.price) === 0 ? 'Grátis' : money(offer.price, offer.priceCurrency), 'Tag');
      break;
    }
    case 'podcast':
    case 'music': {
      push('Artista', namesOf(node.byArtist || node.author || node.partOfSeries), 'Mic');
      push('Duração', humanDuration(node.duration || node.timeRequired), 'Clock');
      push('Álbum', nameOf(node.inAlbum), 'Disc');
      push('Episódio', node.episodeNumber, 'Hash');
      push('Gênero', namesOf(node.genre, 2), 'Tags');
      break;
    }
    case 'home': {
      push('Preço', money(first(node.offers)?.price, first(node.offers)?.priceCurrency), 'Tag');
      push('Quartos', node.numberOfRooms || node.numberOfBedrooms, 'BedDouble');
      push('Área', node.floorSize?.value ? `${node.floorSize.value} ${node.floorSize.unitText || 'm²'}` : null, 'Ruler');
      push('Endereço', addressOf(node.address), 'MapPin');
      break;
    }
    case 'car': {
      push('Marca', nameOf(node.brand || node.manufacturer), 'BadgeCheck');
      push('Ano', node.vehicleModelDate || node.modelDate, 'Calendar');
      push('Quilometragem', node.mileageFromOdometer?.value, 'Gauge');
      push('Combustível', node.fuelType, 'Fuel');
      push('Preço', money(first(node.offers)?.price, first(node.offers)?.priceCurrency), 'Tag');
      break;
    }
    case 'paper': {
      push('Autores', namesOf(node.author, 4), 'Users');
      push('Periódico', nameOf(node.isPartOf || node.publisher), 'BookMarked');
      push('Publicação', node.datePublished, 'Calendar');
      break;
    }
    default:
      break;
  }
  return f;
}

function pickLdNode(nodes) {
  const ranked = nodes.map((n) => ({ n, t: typeFromSchema(n['@type']) })).filter((x) => x.t);
  const strong = ranked.find((x) => !['article', 'video', 'place', 'website'].includes(x.t));
  return strong || ranked.find((x) => x.t === 'article' || x.t === 'video') || ranked.find((x) => x.t === 'place') || null;
}

// ---------- busca segura ----------
// No servidor (Node), cada salto de redirecionamento é conferido e o nome do host
// precisa resolver só para IPs públicos. Na extensão e no app do Windows o fetch normal basta.
const IS_SERVER = typeof process !== 'undefined' && !!process.versions?.node && !process.versions?.electron;
const DNS_MODULE = 'node:dns';
let dnsPromises = null;

async function resolvesPublic(hostname) {
  const h = hostname.replace(/^\[|\]$/g, '');
  if (/^[\d.]+$/.test(h) || h.includes(':')) return true; // IP literal: isPublicHttpUrl já conferiu
  dnsPromises ||= (await import(/* @vite-ignore */ DNS_MODULE)).promises;
  const addrs = await dnsPromises.lookup(h, { all: true, verbatim: true });
  return addrs.length > 0 && addrs.every((a) => isPublicHttpUrl(a.family === 6 ? `http://[${a.address}]/` : `http://${a.address}/`));
}

async function guardedFetch(url, init, { allowPrivate = false } = {}) {
  if (allowPrivate || !IS_SERVER) {
    const res = await fetch(url, { ...init, redirect: 'follow' });
    return { res, finalUrl: res.url || url };
  }
  let current = url;
  for (let hop = 0; hop < 6; hop++) {
    if (!isPublicHttpUrl(current) || !(await resolvesPublic(new URL(current).hostname))) throw new Error('Endereço não público bloqueado');
    const res = await fetch(current, { ...init, redirect: 'manual' });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      res.body?.cancel?.().catch?.(() => {});
      current = new URL(location, current).toString();
      continue;
    }
    return { res, finalUrl: current };
  }
  throw new Error('Redirecionamentos demais');
}

async function fetchText(url, { accept = 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8', allowPrivate = false, ua = UA, timeoutMs = TIMEOUT_MS } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(500, Math.min(TIMEOUT_MS, timeoutMs)));
  try {
    const { res, finalUrl } = await guardedFetch(
      url,
      { headers: { 'user-agent': ua, accept, 'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8' }, signal: ctrl.signal },
      { allowPrivate },
    );
    const type = res.headers.get('content-type') || '';
    const len = Number(res.headers.get('content-length') || 0);
    if (!/html|xml|json|text\/plain/i.test(type)) {
      res.body?.cancel?.().catch?.(() => {});
      return { status: res.status, finalUrl, contentType: type, contentLength: len, text: '' };
    }
    const reader = res.body?.getReader();
    let received = 0;
    const chunks = [];
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.length;
        chunks.push(value);
        if (received > MAX_BYTES) {
          ctrl.abort();
          break;
        }
      }
    }
    const buf = new Uint8Array(received);
    let o = 0;
    for (const c of chunks) {
      buf.set(c.subarray(0, Math.min(c.length, received - o)), o);
      o += c.length;
    }
    const charset = type.match(/charset=([\w-]+)/i)?.[1] || 'utf-8';
    let text;
    try {
      text = new TextDecoder(charset).decode(buf);
    } catch {
      text = new TextDecoder('utf-8').decode(buf);
    }
    return { status: res.status, finalUrl, contentType: type, contentLength: len, text };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url) {
  const r = await fetchText(url, { accept: 'application/json' });
  if (r.status >= 400 || !r.text) return null;
  try {
    return JSON.parse(r.text);
  } catch {
    return null;
  }
}

const OEMBED = [
  { test: /(^|\.)(youtube\.com|youtu\.be)$/, endpoint: 'https://www.youtube.com/oembed?format=json&url=' },
  { test: /(^|\.)vimeo\.com$/, endpoint: 'https://vimeo.com/api/oembed.json?url=' },
  { test: /(^|\.)(x\.com|twitter\.com)$/, endpoint: 'https://publish.twitter.com/oembed?omit_script=1&url=' },
  { test: /(^|\.)tiktok\.com$/, endpoint: 'https://www.tiktok.com/oembed?url=' },
  { test: /(^|\.)open\.spotify\.com$/, endpoint: 'https://open.spotify.com/oembed?url=' },
  { test: /(^|\.)soundcloud\.com$/, endpoint: 'https://soundcloud.com/oembed?format=json&url=' },
  { test: /(^|\.)flickr\.com$/, endpoint: 'https://www.flickr.com/services/oembed?format=json&url=' },
  // fill: só completa o que o HTML não trouxe (o og:title do NYT é o título completo da matéria).
  { test: /(^|\.)nytimes\.com$/, endpoint: 'https://www.nytimes.com/svc/oembed/json/?url=', fill: true },
];

async function tryOembed(url, h) {
  const entry = OEMBED.find((e) => e.test.test(h));
  if (!entry) return null;
  const data = await fetchJson(entry.endpoint + encodeURIComponent(url)).catch(() => null);
  if (!data) return null;
  let description = null;
  if (data.html && /twitter|x\.com/.test(entry.endpoint)) {
    description = clean(data.html.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '', 500);
  }
  return {
    title: clean(data.title, 300) || (description ? `${data.author_name} no X` : null),
    description: description || clean(data.summary || data.description, 600),
    author: clean(String(data.author_name || '').replace(/^by\s+/i, ''), 120),
    image: /^https?:/.test(data.thumbnail_url || '') ? data.thumbnail_url : null,
    site: clean(data.provider_name, 80),
    publishedAt: entry.fill && data.publication_date ? data.publication_date : null,
    fill: !!entry.fill,
  };
}

async function tryReddit(url) {
  const u = new URL(url);
  if (!/\/comments\//.test(u.pathname)) return null;
  const data = await fetchJson(`https://www.reddit.com${u.pathname.replace(/\/$/, '')}.json?limit=1`).catch(() => null);
  const post = data?.[0]?.data?.children?.[0]?.data;
  if (!post) return null;
  const img = post.preview?.images?.[0]?.source?.url?.replace(/&amp;/g, '&');
  return {
    title: clean(post.title, 300),
    description: clean(post.selftext, 500),
    author: `u/${post.author}`,
    site: `r/${post.subreddit}`,
    image: img || (post.thumbnail?.startsWith('http') ? post.thumbnail : null),
    publishedAt: post.created_utc ? new Date(post.created_utc * 1000).toISOString() : null,
    fields: [
      { label: 'Votos', value: String(post.score), icon: 'ArrowBigUp' },
      { label: 'Comentários', value: String(post.num_comments), icon: 'MessageSquare' },
    ],
  };
}

async function tryHackerNews(url) {
  const u = new URL(url);
  const id = u.searchParams.get('id');
  if (!id || !/news\.ycombinator\.com/.test(u.hostname)) return null;
  const item = await fetchJson(`https://hacker-news.firebaseio.com/v0/item/${id}.json`).catch(() => null);
  if (!item) return null;
  return {
    title: clean(item.title, 300),
    description: clean(item.text, 500),
    author: item.by,
    site: 'Hacker News',
    publishedAt: item.time ? new Date(item.time * 1000).toISOString() : null,
    fields: [
      { label: 'Pontos', value: String(item.score ?? 0), icon: 'ArrowBigUp' },
      { label: 'Comentários', value: String(item.descendants ?? 0), icon: 'MessageSquare' },
    ],
  };
}

async function tryBluesky(url) {
  const m = new URL(url).pathname.match(/^\/profile\/([^/]+)\/post\/([^/]+)/);
  if (!m) return null;
  const uri = `at://${m[1]}/app.bsky.feed.post/${m[2]}`;
  const data = await fetchJson(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?uris=${encodeURIComponent(uri)}`).catch(() => null);
  const p = data?.posts?.[0];
  if (!p) return null;
  const embedImg = p.embed?.images?.[0]?.fullsize || p.embed?.external?.thumb || p.embed?.media?.images?.[0]?.fullsize;
  return {
    title: `${p.author.displayName || p.author.handle} no Bluesky`,
    description: clean(p.record?.text, 500),
    author: `@${p.author.handle}`,
    site: 'Bluesky',
    image: embedImg || p.author.avatar || null,
    publishedAt: p.record?.createdAt || null,
    fields: [
      { label: 'Curtidas', value: String(p.likeCount ?? 0), icon: 'Heart' },
      { label: 'Reposts', value: String(p.repostCount ?? 0), icon: 'Repeat2' },
      { label: 'Respostas', value: String(p.replyCount ?? 0), icon: 'MessageSquare' },
    ],
  };
}

function parseMapsCoords(url) {
  const m = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || url.match(/[?&](?:q|ll|query)=(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (!m) return null;
  return `${m[1]}, ${m[2]}`;
}

function placeNameFromMaps(url) {
  const m = url.match(/\/place\/([^/@]+)/);
  if (m) return decodeURIComponent(m[1].replace(/\+/g, ' '));
  try {
    const q = new URL(url).searchParams.get('q');
    if (q && !/^-?\d/.test(q)) return q;
  } catch {
    /* ignore */
  }
  return null;
}

const absolutize = (src, base) => {
  if (!src) return null;
  try {
    return new URL(decode(src), base).toString();
  } catch {
    return null;
  }
};

/**
 * Busca a prévia de um link.
 * @param {string} url
 * @param {{ allowPrivate?: boolean }} [opts]
 */
export async function fetchPreview(url, opts = {}) {
  if (!opts.allowPrivate && !isPublicHttpUrl(url)) throw new Error('URL inválida ou não pública');
  const startType = inferTypeFromUrl(url);
  const result = {
    url,
    finalUrl: url,
    title: null,
    description: null,
    image: null,
    snapshot: null,
    favicon: null,
    site: null,
    author: null,
    publishedAt: null,
    type: startType,
    fields: [],
    blocked: false,
    status: 0,
  };

  const allowPrivate = !!opts.allowPrivate;
  // Prazo total da busca: cada etapa extra (redirecionamento, robô, oEmbed) só roda se sobrar tempo.
  const deadline = Date.now() + (opts.budgetMs || 15000);
  const left = () => deadline - Date.now();
  let page;
  try {
    page = await fetchText(url, { allowPrivate, timeoutMs: left() });
  } catch (err) {
    page = null;
    result.error = String(err?.message || err);
  }

  // Encurtadores como o t.co respondem 200 com uma página que redireciona via <meta refresh>/JS.
  // Fora deles, só segue páginas que são claramente intermediárias (sem Open Graph e bem pequenas).
  for (let i = 0; page && i < 3 && page.status < 400 && left() > 3000; i++) {
    if (hasSocialMeta(page.text)) break;
    const next = softRedirectTarget(page.text, page.finalUrl, { shortener: isShortener(page.finalUrl) });
    if (!next) break;
    const hop = await fetchText(next, { allowPrivate, timeoutMs: left() }).catch(() => null);
    if (!hop || hop.status >= 400) break; // mantém a página anterior
    page = hop;
  }

  // Bloqueado (403/paywall/Cloudflare) ou casca sem Open Graph: tenta como robô de prévia de rede social.
  if (page && page.text !== undefined && /html/i.test(page.contentType || 'html')) {
    const blockedish = [401, 403, 429, 503].includes(page.status) || CHALLENGE.test(page.text);
    const bare = page.status < 400 && page.text && page.text.length < 150000 && !hasSocialMeta(page.text);
    if (blockedish || (bare && left() > 6000)) {
      for (const ua of blockedish ? BOT_UAS : BOT_UAS.slice(0, 1)) {
        if (left() < 2500) break;
        const alt = await fetchText(page.finalUrl || url, { allowPrivate, ua, timeoutMs: left() }).catch(() => null);
        if (alt && alt.status < 400 && hasSocialMeta(alt.text) && !CHALLENGE.test(alt.text)) {
          page = alt;
          break;
        }
      }
    }
  }

  if (page) {
    result.status = page.status;
    result.finalUrl = page.finalUrl;
    if (page.status === 403 || page.status === 429 || page.status === 503) result.blocked = true;
    if (!page.text && page.contentType) {
      const ct = page.contentType.toLowerCase();
      if (ct.includes('pdf')) result.type = 'pdf';
      else if (ct.startsWith('image/')) {
        result.type = 'image';
        result.image = page.finalUrl;
      }
      if (page.contentLength) result.fields.push({ label: 'Tamanho', value: `${(page.contentLength / 1048576).toFixed(1)} MB`, icon: 'HardDrive' });
    }
  }

  if (page?.text && page.status >= 400) {
    result.blocked = page.status !== 404 && page.status !== 410;
    if (!result.blocked) result.status = page.status;
  }

  if (page?.text && page.status < 400) {
    const { meta, links, title, lang } = readMeta(page.text);
    const base = page.finalUrl;
    result.title = clean(meta['og:title'] || meta['twitter:title'] || title, 300);
    result.description = clean(meta['og:description'] || meta['twitter:description'] || meta['description'], 600);
    result.image = absolutize(meta['og:image:secure_url'] || meta['og:image'] || meta['og:image:url'] || meta['twitter:image'] || meta['twitter:image:src'] || meta['thumbnailurl'], base);
    result.site = clean(meta['og:site_name'] || meta['application-name'], 80);
    result.author = clean(meta['author'] || meta['article:author'] || meta['twitter:creator'] || meta['parsely-author'], 120);
    if (result.author && /^https?:/.test(result.author)) result.author = null;
    result.publishedAt = meta['article:published_time'] || meta['og:published_time'] || meta['date'] || meta['pubdate'] || meta['parsely-pub-date'] || null;
    result.lang = lang || null;
    const icon = links.find((l) => /(^|\s)(apple-touch-icon|icon|shortcut icon)(\s|$)/i.test(l.rel || ''));
    result.favicon = absolutize(icon?.href || '/favicon.ico', base);
    const canonical = links.find((l) => (l.rel || '').toLowerCase() === 'canonical')?.href;
    if (canonical) result.canonical = absolutize(canonical, base);

    const ogType = typeFromOg(meta['og:type']);
    const nodes = readJsonLd(page.text);
    const picked = pickLdNode(nodes);
    const fromUrl = inferTypeFromUrl(page.finalUrl);
    // URL específica vence; senão JSON-LD; senão og:type.
    if (!['website', 'article'].includes(fromUrl)) result.type = fromUrl;
    else if (picked?.t && !(picked.t === 'place' && ogType)) result.type = picked.t;
    else if (ogType) result.type = ogType;
    else result.type = fromUrl;

    const ld = picked && picked.t === result.type ? picked.n : nodes.find((n) => typeFromSchema(n['@type']) === result.type) || picked?.n;
    if (ld) {
      result.fields.push(...fieldsFromLd(ld, result.type));
      if (!result.title) result.title = clean(ld.name || ld.headline, 300);
      if (!result.description) result.description = clean(ld.description, 600);
      if (!result.image) result.image = absolutize(imageOf(ld.image || ld.thumbnailUrl), base);
      if (!result.author) result.author = clean(namesOf(ld.author || ld.creator, 2), 120);
      if (!result.publishedAt) result.publishedAt = ld.datePublished || ld.uploadDate || null;
    }
    if (meta['product:price:amount'] && !result.fields.some((f) => f.label === 'Preço')) {
      result.fields.unshift({ label: 'Preço', value: money(meta['product:price:amount'], meta['product:price:currency']), icon: 'Tag' });
    }
    if (meta['twitter:label1'] && meta['twitter:data1']) {
      result.fields.push({ label: clean(meta['twitter:label1'], 40), value: clean(meta['twitter:data1'], 80), icon: 'Info' });
    }
    if (/^(just a moment|attention required|access denied|verifying you are human|um momento)/i.test(result.title || '')) {
      result.blocked = true;
      result.title = null;
    }
  }

  // Fontes especializadas complementam ou substituem o HTML.
  let host = '';
  try {
    host = new URL(result.finalUrl).hostname.replace(/^www\./, '');
  } catch {
    /* ignore */
  }
  const specialJob = Promise.resolve()
    .then(() => {
      if (left() < 1500) return null;
      if (/reddit\.com$/.test(host)) return tryReddit(result.finalUrl);
      if (/news\.ycombinator\.com$/.test(host)) return tryHackerNews(result.finalUrl);
      if (/bsky\.app$/.test(host)) return tryBluesky(result.finalUrl);
      return tryOembed(result.finalUrl, host);
    })
    .catch(() => null);
  let raceTimer;
  const special = await Promise.race([specialJob, new Promise((r) => (raceTimer = setTimeout(() => r(null), Math.max(0, left()))))]);
  clearTimeout(raceTimer);
  if (special) {
    for (const k of ['title', 'description', 'author', 'site', 'image', 'publishedAt']) {
      if (special[k] && (!result[k] || (!special.fill && (k === 'title' || k === 'description')))) result[k] = special[k];
    }
    if (special.fields) result.fields.unshift(...special.fields);
    result.blocked = false;
  }

  if (result.type === 'place') {
    const coords = parseMapsCoords(result.finalUrl);
    const name = placeNameFromMaps(result.finalUrl);
    if (name && (!result.title || /google maps/i.test(result.title))) result.title = name;
    if (coords) result.fields.push({ label: 'Coordenadas', value: coords, icon: 'Navigation' });
  }

  if (!result.site && host) result.site = host;
  if (!result.title) result.title = titleFromSlug(result.finalUrl) || host || url;
  if (!result.image && result.type !== 'pdf' && result.type !== 'file') result.snapshot = snapshotUrl(result.finalUrl);
  if (result.publishedAt && Number.isNaN(Date.parse(result.publishedAt))) result.publishedAt = null;

  // Remove duplicados mantendo a ordem.
  const seen = new Set();
  result.fields = result.fields.filter((f) => f && f.value && !seen.has(f.label) && seen.add(f.label)).slice(0, 12);
  return result;
}

/** Verifica se um link ainda responde. */
export async function checkLink(url) {
  if (!isPublicHttpUrl(url)) return { ok: false, status: 0 };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    let { res } = await guardedFetch(url, { method: 'HEAD', signal: ctrl.signal, headers: { 'user-agent': UA } });
    if (res.status === 405 || res.status === 403) {
      ({ res } = await guardedFetch(url, { method: 'GET', signal: ctrl.signal, headers: { 'user-agent': UA } }));
      res.body?.cancel?.().catch?.(() => {});
    }
    return { ok: res.status < 400 || res.status === 429 || res.status === 403, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}
