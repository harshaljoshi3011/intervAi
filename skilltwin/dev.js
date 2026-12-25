import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import interviewHandler from './api/interview.js';
import historyHandler from './api/history.js';
import authHandler from './api/auth.js';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(rootDir, 'public');

try {
  process.loadEnvFile(path.join(rootDir, '.env'));
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const API_ROUTES = {
  '/api/interview': interviewHandler,
  '/api/history': historyHandler,
  '/api/auth': authHandler
};

function enhanceResponse(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload) => {
    if (!res.headersSent) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify(payload));
    return res;
  };
  return res;
}

async function readJsonBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) {
      const err = new Error('Payload too large');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON body');
    err.statusCode = 400;
    throw err;
  }
}

async function serveStatic(pathname, res) {
  const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(publicDir, relPath);
  if (resolved !== publicDir && !resolved.startsWith(publicDir + path.sep)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    res.end(await fs.readFile(resolved));
  } catch (err) {
    if (err.code === 'ENOENT') {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    throw err;
  }
}

const server = http.createServer(async (req, res) => {
  const wrappedRes = enhanceResponse(res);
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const apiHandler = API_ROUTES[url.pathname];
    if (apiHandler) {
      req.query = Object.fromEntries(url.searchParams.entries());
      req.body = await readJsonBody(req);
      await apiHandler(req, wrappedRes);
      return;
    }
    await serveStatic(url.pathname, wrappedRes);
  } catch (err) {
    console.error(err);
    if (!wrappedRes.headersSent) {
      wrappedRes.status(err.statusCode || 500).json({ error: err.message || 'Internal server error' });
    } else if (!wrappedRes.writableEnded) {
      wrappedRes.end();
    }
  }
});

const host = process.env.HOST || '127.0.0.1';
const candidates = process.env.PORT
  ? [Number(process.env.PORT)]
  : [3000, 3001, 3123, 5173, 8080, 0];

server.once('listening', () => {
  const addr = server.address();
  console.log(`IntervAI running at http://${host}:${addr.port}`);
});

function startListening(index = 0) {
  const port = candidates[index];
  server.once('error', (err) => {
    if ((err.code === 'EACCES' || err.code === 'EADDRINUSE') && index + 1 < candidates.length) {
      startListening(index + 1);
      return;
    }
    throw err;
  });
  server.listen(port, host);
}

startListening();
