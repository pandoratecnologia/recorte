import { fetchPreview, checkLink, isPublicHttpUrl } from '../shared/preview.mjs';

// GET /api/preview?url=...        → metadados do link
// GET /api/preview?url=...&check=1 → só verifica se o link responde
export default async function handler(req, res) {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const url = String(req.query?.url || '');
  if (!url || !isPublicHttpUrl(url)) return res.status(400).json({ error: 'Informe uma URL pública http(s).' });

  try {
    if (req.query?.check) {
      const r = await checkLink(url);
      res.setHeader('cache-control', 'public, s-maxage=3600');
      return res.status(200).json(r);
    }
    const data = await fetchPreview(url);
    res.setHeader('cache-control', 'public, s-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).json(data);
  } catch (err) {
    return res.status(502).json({ error: String(err?.message || err) });
  }
}
