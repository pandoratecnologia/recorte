import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Em desenvolvimento, serve /api/preview com o mesmo código da função da Vercel.
function devPreviewApi(): Plugin {
  return {
    name: 'recorte-dev-preview-api',
    configureServer(server) {
      server.middlewares.use('/api/preview', async (req, res) => {
        const { fetchPreview, checkLink, isPublicHttpUrl } = await import('./shared/preview.mjs');
        const params = new URL(req.url || '', 'http://localhost').searchParams;
        const url = params.get('url') || '';
        res.setHeader('content-type', 'application/json; charset=utf-8');
        if (!isPublicHttpUrl(url)) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'URL inválida' }));
        }
        try {
          const data = params.get('check') ? await checkLink(url) : await fetchPreview(url);
          res.end(JSON.stringify(data));
        } catch (err) {
          res.statusCode = 502;
          res.end(JSON.stringify({ error: String((err as Error)?.message || err) }));
        }
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), devPreviewApi()],
  build: { outDir: 'dist', chunkSizeWarningLimit: 1500 },
});
