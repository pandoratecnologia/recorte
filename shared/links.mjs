// Utilidades de links usadas no app, na extensão e nas funções do servidor (sem dependências).

const SHORTENERS =
  /^(t\.co|bit\.ly|bitly\.com|tinyurl\.com|ow\.ly|buff\.ly|lnkd\.in|goo\.gl|is\.gd|dlvr\.it|trib\.al|shorturl\.at|cutt\.ly|rebrand\.ly|fb\.me|amzn\.to|amzn\.eu|a\.co|tiny\.cc|rb\.gy|t\.ly|bl\.ink|s\.id|v\.gd|qr\.ae|wp\.me|flip\.it|nyti\.ms|bbc\.in|reut\.rs|on\.ft\.com|apple\.co|spoti\.fi|g\.co)$/i;

/** Encurtadores cujo endereço não diz nada: vale guardar o destino no lugar. */
export function isShortener(url) {
  try {
    return SHORTENERS.test(new URL(url).hostname.replace(/^www\./, ''));
  } catch {
    return false;
  }
}

/** Para links encurtados, devolve o destino final; nos demais, mantém o link original. */
export function resolvedUrl(url, finalUrl) {
  if (!url || !finalUrl || finalUrl === url || !isShortener(url)) return url;
  try {
    return /^https?:$/.test(new URL(finalUrl).protocol) ? finalUrl : url;
  } catch {
    return url;
  }
}

/** Captura de tela do mShots (WordPress.com). */
export const isSnapshotService = (src) => typeof src === 'string' && src.startsWith('https://s0.wp.com/mshots/');

/** Enquanto gera a captura, o mShots devolve um GIF 400×300 de "Generating Preview". */
export const isSnapshotPlaceholder = (img) => img.naturalWidth === 400 && img.naturalHeight === 300;
