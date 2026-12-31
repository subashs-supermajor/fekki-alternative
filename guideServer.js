/** Runs api/guide.js under "npm run dev" and "npm run preview", as Vercel does when hosted. */
import { loadEnv } from 'vite';
import handler from './api/guide.js';

function serve(server) {
  server.middlewares.use('/api/guide', (req, res) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= 4_500_000) chunks.push(chunk);
    });
    req.on('end', async () => {
      res.status = (code) => ((res.statusCode = code), res);
      res.json = (value) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(value));
      };
      try {
        if (size > 4_500_000) return res.status(413).json({ error: 'This file is too large.' });
        req.body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
        await handler(req, res);
      } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'AI reading failed.' });
      }
    });
  });
}

export default function guideServer() {
  return {
    name: 'guide-server',
    config(_, { mode }) {
      // Keys in .env.local reach the function, and never the browser
      const env = loadEnv(mode, process.cwd(), '');
      for (const key of ['ANTHROPIC_API_KEY', 'GUIDE_ACCESS_CODE']) if (env[key]) process.env[key] ||= env[key];
    },
    configureServer: serve,
    configurePreviewServer: serve,
  };
}
