// Catálogo de tipos de conteúdo e inferência a partir da URL / JSON-LD.
// Arquivo compartilhado entre o app (Vite), a função da Vercel, o Electron e a extensão.

/** @typedef {{ id: string, label: string, plural: string, icon: string, color: string }} ContentType */

/** @type {ContentType[]} */
export const CONTENT_TYPES = [
  { id: 'article', label: 'Artigo', plural: 'Artigos', icon: 'Newspaper', color: '#d9480f' },
  { id: 'video', label: 'Vídeo', plural: 'Vídeos', icon: 'Clapperboard', color: '#e03131' },
  { id: 'recipe', label: 'Receita', plural: 'Receitas', icon: 'ChefHat', color: '#f08c00' },
  { id: 'shopping', label: 'Compra', plural: 'Compras', icon: 'ShoppingBag', color: '#2f9e44' },
  { id: 'podcast', label: 'Podcast', plural: 'Podcasts', icon: 'Podcast', color: '#9c36b5' },
  { id: 'music', label: 'Música', plural: 'Músicas', icon: 'Music', color: '#e64980' },
  { id: 'movie', label: 'Filme', plural: 'Filmes', icon: 'Film', color: '#5f3dc4' },
  { id: 'tv', label: 'Série', plural: 'Séries', icon: 'Tv', color: '#3b5bdb' },
  { id: 'book', label: 'Livro', plural: 'Livros', icon: 'BookOpen', color: '#a0522d' },
  { id: 'app', label: 'App', plural: 'Apps', icon: 'AppWindow', color: '#1c7ed6' },
  { id: 'paper', label: 'Artigo científico', plural: 'Artigos científicos', icon: 'GraduationCap', color: '#5c7cfa' },
  { id: 'job', label: 'Vaga', plural: 'Vagas', icon: 'Briefcase', color: '#0b7285' },
  { id: 'home', label: 'Imóvel', plural: 'Imóveis', icon: 'House', color: '#5c940d' },
  { id: 'car', label: 'Veículo', plural: 'Veículos', icon: 'Car', color: '#364fc7' },
  { id: 'restaurant', label: 'Restaurante', plural: 'Restaurantes', icon: 'UtensilsCrossed', color: '#c92a2a' },
  { id: 'travel', label: 'Viagem', plural: 'Viagens', icon: 'Plane', color: '#1098ad' },
  { id: 'game', label: 'Jogo', plural: 'Jogos', icon: 'Gamepad2', color: '#7048e8' },
  { id: 'course', label: 'Curso', plural: 'Cursos', icon: 'School', color: '#087f5b' },
  { id: 'event', label: 'Evento', plural: 'Eventos', icon: 'Ticket', color: '#d6336c' },
  { id: 'social', label: 'Post', plural: 'Posts', icon: 'AtSign', color: '#1971c2' },
  { id: 'discussion', label: 'Discussão', plural: 'Discussões', icon: 'MessagesSquare', color: '#e8590c' },
  { id: 'place', label: 'Lugar', plural: 'Lugares', icon: 'MapPin', color: '#2b8a3e' },
  { id: 'repo', label: 'Repositório', plural: 'Repositórios', icon: 'GitBranch', color: '#748ffc' },
  { id: 'code', label: 'Código', plural: 'Códigos', icon: 'Code', color: '#0ca678' },
  { id: 'pdf', label: 'PDF', plural: 'PDFs', icon: 'FileText', color: '#c2255c' },
  { id: 'document', label: 'Documento', plural: 'Documentos', icon: 'FileSpreadsheet', color: '#1864ab' },
  { id: 'image', label: 'Imagem', plural: 'Imagens', icon: 'Image', color: '#f76707' },
  { id: 'file', label: 'Arquivo', plural: 'Arquivos', icon: 'Paperclip', color: '#868e96' },
  { id: 'note', label: 'Nota', plural: 'Notas', icon: 'StickyNote', color: '#fab005' },
  { id: 'quote', label: 'Citação', plural: 'Citações', icon: 'Quote', color: '#ae3ec9' },
  { id: 'website', label: 'Site', plural: 'Sites', icon: 'Globe', color: '#228be6' },
];

export const TYPE_BY_ID = Object.fromEntries(CONTENT_TYPES.map((t) => [t.id, t]));

const host = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\.|^m\.|^mobile\./, '').toLowerCase();
  } catch {
    return '';
  }
};

const is = (h, ...domains) => domains.some((d) => h === d || h.endsWith('.' + d));

/** Infere o tipo a partir apenas da URL. */
export function inferTypeFromUrl(url) {
  if (!url) return 'note';
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return 'website';
  }
  const h = host(url);
  const p = parsed.pathname.toLowerCase();

  if (/\.pdf$/.test(p)) return 'pdf';
  if (/\.(docx?|xlsx?|pptx?|odt|ods|odp|csv|rtf|pages|numbers|key)$/.test(p) || is(h, 'docs.google.com')) return 'document';
  if (/\.(png|jpe?g|gif|webp|avif|heic|svg|bmp)$/.test(p)) return 'image';
  if (/\.(zip|rar|7z|dmg|exe|msi|apk|iso|mp3|wav|flac|mp4|mov|mkv)$/.test(p)) return 'file';

  if (is(h, 'open.spotify.com') && /^\/(episode|show)\//.test(p)) return 'podcast';
  if (is(h, 'podcasts.apple.com', 'overcast.fm', 'pca.st', 'pocketcasts.com', 'castbox.fm', 'podcasts.google.com')) return 'podcast';
  if (is(h, 'open.spotify.com', 'music.apple.com', 'soundcloud.com', 'deezer.com', 'bandcamp.com', 'tidal.com', 'music.youtube.com', 'last.fm')) return 'music';
  if (is(h, 'youtube.com', 'youtu.be', 'vimeo.com', 'twitch.tv', 'dailymotion.com', 'loom.com')) return 'video';

  if (is(h, 'rottentomatoes.com') && p.startsWith('/tv')) return 'tv';
  if (is(h, 'themoviedb.org') && p.startsWith('/tv')) return 'tv';
  if (is(h, 'tvmaze.com', 'tv.apple.com', 'serializd.com')) return 'tv';
  if (is(h, 'imdb.com', 'letterboxd.com', 'rottentomatoes.com', 'themoviedb.org', 'netflix.com', 'primevideo.com', 'disneyplus.com', 'max.com', 'hbomax.com', 'globoplay.globo.com', 'mubi.com', 'filmow.com', 'justwatch.com', 'adorocinema.com')) return 'movie';

  if (is(h, 'goodreads.com', 'books.apple.com', 'skoob.com.br', 'openlibrary.org', 'storygraph.com', 'books.google.com')) return 'book';
  if ((is(h, 'amazon.com', 'amazon.com.br') && /\/(livro|book|kindle|ebook)/.test(p))) return 'book';
  if (is(h, 'apps.apple.com', 'apps.microsoft.com', 'producthunt.com', 'alternativeto.net', 'f-droid.org') || (is(h, 'play.google.com') && p.includes('/apps'))) return 'app';
  if (is(h, 'arxiv.org', 'doi.org', 'scholar.google.com', 'researchgate.net', 'pubmed.ncbi.nlm.nih.gov', 'ncbi.nlm.nih.gov', 'semanticscholar.org', 'scielo.br', 'ssrn.com', 'jstor.org', 'nature.com', 'sciencedirect.com', 'acm.org', 'ieee.org')) return 'paper';
  if ((is(h, 'linkedin.com') && p.startsWith('/jobs')) || is(h, 'indeed.com', 'glassdoor.com', 'gupy.io', 'vagas.com.br', 'catho.com.br', 'workable.com', 'lever.co', 'greenhouse.io', 'remoteok.com', 'weworkremotely.com', 'infojobs.com.br')) return 'job';
  if (is(h, 'zillow.com', 'zapimoveis.com.br', 'vivareal.com.br', 'quintoandar.com.br', 'imovelweb.com.br', 'chavesnamao.com.br', 'redfin.com', 'idealista.com', 'rightmove.co.uk', 'realtor.com', 'loft.com.br')) return 'home';
  if (is(h, 'webmotors.com.br', 'autotrader.com', 'cars.com', 'mobiauto.com.br', 'icarros.com.br', 'carvana.com', 'kbb.com', 'kavak.com') || (is(h, 'olx.com.br') && p.includes('autos'))) return 'car';
  if (is(h, 'ifood.com.br', 'opentable.com', 'yelp.com', 'thefork.com', 'resy.com', 'restaurantguru.com') || (is(h, 'tripadvisor.com', 'tripadvisor.com.br') && /restaurant/i.test(p))) return 'restaurant';
  if (is(h, 'booking.com', 'airbnb.com', 'airbnb.com.br', 'expedia.com', 'kayak.com', 'decolar.com', 'skyscanner.com', 'skyscanner.com.br', 'hotels.com', 'trivago.com', 'latamairlines.com', 'voegol.com.br', 'voeazul.com.br', 'tripadvisor.com', 'tripadvisor.com.br', 'maxmilhas.com.br', '123milhas.com') || (is(h, 'google.com') && p.startsWith('/travel'))) return 'travel';
  if (is(h, 'store.steampowered.com', 'steamcommunity.com', 'epicgames.com', 'itch.io', 'gog.com', 'nintendo.com', 'xbox.com', 'store.playstation.com', 'playstation.com', 'backloggd.com', 'igdb.com')) return 'game';
  if (is(h, 'coursera.org', 'udemy.com', 'edx.org', 'alura.com.br', 'khanacademy.org', 'domestika.org', 'skillshare.com', 'masterclass.com', 'rocketseat.com.br', 'dio.me', 'egghead.io', 'frontendmasters.com')) return 'course';
  if (is(h, 'eventbrite.com', 'eventbrite.com.br', 'sympla.com.br', 'ticketmaster.com', 'ingresse.com', 'meetup.com', 'lu.ma', 'dice.fm', 'eventim.com.br', 'ticketsforfun.com.br')) return 'event';
  if (is(h, 'x.com', 'twitter.com', 'bsky.app', 'threads.net', 'threads.com', 'instagram.com', 'tiktok.com', 'facebook.com', 'pinterest.com', 'pin.it', 'linkedin.com', 'tumblr.com') || /^\/@[\w.]+\/\d+/.test(p)) return 'social';
  if (is(h, 'reddit.com', 'redd.it', 'news.ycombinator.com', 'lobste.rs', 'quora.com', 'discourse.org', 'tabnews.com.br')) return 'discussion';
  if ((is(h, 'google.com') && p.startsWith('/maps')) || is(h, 'maps.google.com', 'maps.app.goo.gl', 'maps.apple.com', 'openstreetmap.org', 'waze.com', 'here.com') || (is(h, 'goo.gl') && p.startsWith('/maps'))) return 'place';
  if (is(h, 'github.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org', 'sourcehut.org', 'npmjs.com', 'pypi.org', 'crates.io')) {
    if (is(h, 'github.com') && p.split('/').filter(Boolean).length < 2) return 'website';
    return 'repo';
  }
  if (is(h, 'gist.github.com', 'codepen.io', 'stackoverflow.com', 'codesandbox.io', 'jsfiddle.net', 'replit.com', 'pastebin.com', 'stackblitz.com')) return 'code';
  if (is(h, 'amazon.com', 'amazon.com.br', 'mercadolivre.com.br', 'mercadolibre.com', 'shopee.com.br', 'aliexpress.com', 'magazineluiza.com.br', 'magalu.com', 'americanas.com.br', 'casasbahia.com.br', 'etsy.com', 'ebay.com', 'kabum.com.br', 'shein.com', 'netshoes.com.br', 'centauro.com.br', 'temu.com', 'ikea.com', 'zara.com') || /\/(produto|product|products|p|dp|item|itm)\//.test(p)) return 'shopping';
  if (is(h, 'allrecipes.com', 'tudogostoso.com.br', 'panelinha.com.br', 'cooking.nytimes.com', 'seriouseats.com', 'bonappetit.com', 'food52.com', 'receitas.globo.com', 'cybercook.com.br', 'budgetbytes.com', 'bbcgoodfood.com') || /\/(receita|receitas|recipe|recipes)\//.test(p)) return 'recipe';
  if (is(h, 'medium.com', 'substack.com', 'nytimes.com', 'theguardian.com', 'bbc.com', 'bbc.co.uk', 'g1.globo.com', 'globo.com', 'folha.uol.com.br', 'uol.com.br', 'estadao.com.br', 'theverge.com', 'wired.com', 'arstechnica.com', 'cnn.com', 'cnnbrasil.com.br', 'washingtonpost.com', 'reuters.com', 'apnews.com', 'bloomberg.com', 'economist.com', 'theatlantic.com', 'poder360.com.br', 'oglobo.globo.com', 'gazetadopovo.com.br', 'metropoles.com', 'infomoney.com.br', 'tecmundo.com.br', 'olhardigital.com.br', 'macmagazine.com.br', '9to5mac.com', 'daringfireball.net', 'dev.to', 'hashnode.dev') ||
    /\/(blog|artigo|artigos|article|articles|noticia|noticias|news|post|posts)\//.test(p) || /\/20\d{2}\/\d{1,2}\//.test(p)) return 'article';
  return 'website';
}

const LD_TYPE_MAP = {
  recipe: 'recipe', product: 'shopping', productgroup: 'shopping', offer: 'shopping',
  newsarticle: 'article', article: 'article', blogposting: 'article', reportagenewsarticle: 'article', analysisnewsarticle: 'article',
  movie: 'movie', tvseries: 'tv', tvseason: 'tv', tvepisode: 'tv', book: 'book', audiobook: 'book',
  jobposting: 'job', event: 'event', musicevent: 'event', sportsevent: 'event', theaterevent: 'event',
  restaurant: 'restaurant', foodestablishment: 'restaurant', cafeorcoffeeshop: 'restaurant', bakery: 'restaurant', barorpub: 'restaurant',
  course: 'course', videogame: 'game', softwareapplication: 'app', mobileapplication: 'app', webapplication: 'app',
  podcastepisode: 'podcast', podcastseries: 'podcast', musicrecording: 'music', musicalbum: 'music', musicplaylist: 'music',
  place: 'place', touristattraction: 'place', landmarksorhistoricalbuildings: 'place',
  hotel: 'travel', lodgingbusiness: 'travel', flight: 'travel', trip: 'travel', vacationrental: 'travel',
  scholarlyarticle: 'paper', realestatelisting: 'home', singlefamilyresidence: 'home', apartment: 'home', house: 'home',
  car: 'car', vehicle: 'car', motorizedbicycle: 'car', videoobject: 'video', socialmediaposting: 'social', discussionforumposting: 'discussion',
  softwaresourcecode: 'code',
};

/** Converte um @type de JSON-LD (ou og:type) em um tipo do catálogo. */
export function typeFromSchema(schemaType) {
  if (!schemaType) return null;
  const list = Array.isArray(schemaType) ? schemaType : [schemaType];
  for (const t of list) {
    const key = String(t).split(/[/#:]/).pop().toLowerCase();
    if (LD_TYPE_MAP[key]) return LD_TYPE_MAP[key];
  }
  return null;
}

export function typeFromOg(ogType) {
  if (!ogType) return null;
  const t = ogType.toLowerCase();
  if (t.startsWith('video.movie')) return 'movie';
  if (t.startsWith('video.tv_show') || t.startsWith('video.episode')) return 'tv';
  if (t.startsWith('video')) return 'video';
  if (t.startsWith('music')) return 'music';
  if (t === 'article') return 'article';
  if (t === 'book' || t.startsWith('books.')) return 'book';
  if (t === 'product' || t.startsWith('product') || t === 'og:product') return 'shopping';
  if (t === 'restaurant.restaurant') return 'restaurant';
  return null;
}

export function typeFromMime(mime, name = '') {
  const m = (mime || '').toLowerCase();
  if (m.startsWith('image/')) return 'image';
  if (m === 'application/pdf' || /\.pdf$/i.test(name)) return 'pdf';
  if (/word|excel|spreadsheet|presentation|powerpoint|opendocument|text\/csv|rtf/.test(m) || /\.(docx?|xlsx?|pptx?|csv|odt)$/i.test(name)) return 'document';
  if (m.startsWith('text/') && /\.(js|ts|py|rb|go|rs|java|c|cpp|cs|php|sh|json|ya?ml|html|css|sql)$/i.test(name)) return 'code';
  return 'file';
}
