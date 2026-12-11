import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { attachWebSocketHub } from './src/lib/ws-hub.ts';
import { createApiApp } from './src/server/app.ts';

const PORT = Number(process.env['PORT']) || 3000;

async function startServer() {
  const app = createApiApp({ realtime: true });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  attachWebSocketHub(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`PURRiod server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PURRiod server:', err);
  process.exit(1);
});
