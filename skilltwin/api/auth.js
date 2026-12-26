import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { neon } from '@neondatabase/serverless';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localStorePath = path.join(rootDir, '.local-users.json');

const SESSION_COOKIE = 'intervai_session';
const OAUTH_STATE_COOKIE = 'intervai_oauth_state';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

let memoryStore = { secret: '', users: [] };
let dbInitialized = false;

function b64urlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function b64urlDecode(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function parseCookies(req) {
  const header = req.headers?.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function isHttps(req) {
  const proto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim();
  return proto === 'https' || Boolean(req.socket?.encrypted);
}

function appendSetCookie(res, cookieStr) {
  const prev = res.getHeader('Set-Cookie');
  if (!prev) {
    res.setHeader('Set-Cookie', [cookieStr]);
  } else if (Array.isArray(prev)) {
    res.setHeader('Set-Cookie', [...prev, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [String(prev), cookieStr]);
  }
}

function setCookie(res, req, name, value, maxAgeSeconds) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`
  ];
  if (isHttps(req)) parts.push('Secure');
  appendSetCookie(res, parts.join('; '));
}

async function readLocalStore() {
  try {
    const raw = await fs.readFile(localStorePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.users)) {
      memoryStore = { secret: String(parsed.secret || ''), users: parsed.users };
      return memoryStore;
    }
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('Local user store read error:', err.message);
  }
  return memoryStore;
}

async function writeLocalStore(store) {
  memoryStore = store;
  try {
    await fs.writeFile(localStorePath, JSON.stringify(store, null, 2), 'utf8');
  } catch (err) {
    console.warn('Local user store write fallback (in-memory only):', err.message);
  }
}

async function getAuthSecret() {
  const envSecret = process.env.AUTH_SECRET || process.env.SESSION_SECRET;
  if (envSecret) return envSecret;

  const apiSecret = process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY;
  if (apiSecret) {
    return crypto.createHmac('sha256', apiSecret).update('intervai-session-secret').digest('hex');
  }

  const store = await readLocalStore();
  if (!store.secret) {
    store.secret = crypto.randomBytes(32).toString('hex');
    await writeLocalStore(store);
  }
  return store.secret;
}

async function signValue(payloadObj) {
  const secret = await getAuthSecret();
  const payload = b64urlEncode(JSON.stringify(payloadObj));
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

async function verifySignedValue(token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;

  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const secret = await getAuthSecret();
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const data = JSON.parse(b64urlDecode(payload));
    if (data.exp && Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hashHex] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

async function ensureUsersTable(sql) {
  if (dbInitialized) return;
  await sql`create table if not exists users (
    id text primary key,
    name text not null,
    email text unique not null,
    password_hash text,
    provider text not null default 'local',
    created_at timestamptz default now()
  )`;
  dbInitialized = true;
}

async function findUserByEmail(email) {
  const normalized = email.trim().toLowerCase();
  if (process.env.DATABASE_URL) {
    const sql = neon(process.env.DATABASE_URL);
    await ensureUsersTable(sql);
    const rows = await sql`select id, name, email, password_hash, provider from users where email = ${normalized} limit 1`;
    return rows[0] || null;
  }
  const store = await readLocalStore();
  return store.users.find((u) => u.email === normalized) || null;
}

async function createUser({ name, email, passwordHash = null, provider = 'local' }) {
  const normalized = email.trim().toLowerCase();
  const id = crypto.randomUUID();
  if (process.env.DATABASE_URL) {
    const sql = neon(process.env.DATABASE_URL);
    await ensureUsersTable(sql);
    const rows = await sql`insert into users (id, name, email, password_hash, provider)
      values (${id}, ${name.trim()}, ${normalized}, ${passwordHash}, ${provider})
      returning id, name, email, provider`;
    return rows[0];
  }
  const store = await readLocalStore();
  const user = {
    id,
    name: name.trim(),
    email: normalized,
    password_hash: passwordHash,
    provider,
    created_at: new Date().toISOString()
  };
  store.users.push(user);
  await writeLocalStore(store);
  return { id: user.id, name: user.name, email: user.email, provider: user.provider };
}

function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email, provider: user.provider };
}

async function issueSession(res, req, user) {
  const token = await signValue({
    sub: user.id,
    name: user.name,
    email: user.email,
    provider: user.provider,
    exp: Date.now() + SESSION_TTL_SECONDS * 1000
  });
  setCookie(res, req, SESSION_COOKIE, token, SESSION_TTL_SECONDS);
}

function getBaseUrl(req) {
  const proto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
  const host = req.headers?.host || '127.0.0.1:3001';
  return `${proto}://${host}`;
}

function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader('Location', location);
  res.end();
}

export default async function handler(req, res) {
  if (typeof req.body === 'string') {
    try {
      req.body = req.body ? JSON.parse(req.body) : {};
    } catch {
      return res.status(400).json({ error: 'Invalid JSON body.' });
    }
  }
  const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  const action = req.query?.action || req.body?.action || '';

  if (req.method === 'GET') {
    if (action === 'google') {
      if (!googleEnabled) {
        return res.status(501).json({
          error: 'Google OAuth is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env.'
        });
      }
      const state = crypto.randomBytes(20).toString('hex');
      const signedState = await signValue({ state, exp: Date.now() + 600_000 });
      setCookie(res, req, OAUTH_STATE_COOKIE, signedState, 600);

      const params = new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID,
        redirect_uri: `${getBaseUrl(req)}/api/auth?action=google_callback`,
        response_type: 'code',
        scope: 'openid email profile',
        prompt: 'select_account',
        state
      });
      return redirect(res, `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
    }

    if (action === 'google_callback') {
      if (!googleEnabled) {
        return redirect(res, '/login.html?error=google_not_configured');
      }
      const { code, state, error } = req.query || {};
      if (error || !code || !state) {
        return redirect(res, '/login.html?error=google_cancelled');
      }
      const cookies = parseCookies(req);
      const statePayload = await verifySignedValue(cookies[OAUTH_STATE_COOKIE]);
      setCookie(res, req, OAUTH_STATE_COOKIE, '', 0);

      if (!statePayload || statePayload.state !== state) {
        return redirect(res, '/login.html?error=google_state_invalid');
      }

      try {
        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            code,
            client_id: process.env.GOOGLE_CLIENT_ID,
            client_secret: process.env.GOOGLE_CLIENT_SECRET,
            redirect_uri: `${getBaseUrl(req)}/api/auth?action=google_callback`,
            grant_type: 'authorization_code'
          })
        });
        if (!tokenRes.ok) throw new Error('Token exchange failed');
        const tokenData = await tokenRes.json();

        const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
          headers: { Authorization: `Bearer ${tokenData.access_token}` }
        });
        if (!profileRes.ok) throw new Error('Userinfo fetch failed');
        const profile = await profileRes.json();

        if (!profile.email || profile.email_verified === false) {
          return redirect(res, '/login.html?error=google_unverified_email');
        }

        let user = await findUserByEmail(profile.email);
        if (!user) {
          user = await createUser({
            name: profile.name || profile.email.split('@')[0],
            email: profile.email,
            provider: 'google'
          });
        }
        await issueSession(res, req, user);
        return redirect(res, '/?intro=1');
      } catch (err) {
        console.error('Google OAuth callback error:', err);
        return redirect(res, '/login.html?error=google_auth_failed');
      }
    }

    const cookies = parseCookies(req);
    const session = await verifySignedValue(cookies[SESSION_COOKIE]);
    if (!session) {
      return res.json({ authenticated: false, user: null, googleEnabled });
    }
    return res.json({
      authenticated: true,
      googleEnabled,
      user: {
        id: session.sub,
        name: session.name,
        email: session.email,
        provider: session.provider
      }
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (action === 'signout') {
    setCookie(res, req, SESSION_COOKIE, '', 0);
    return res.json({ ok: true });
  }

  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const name = String(req.body?.name || '').trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  if (action === 'signup') {
    if (name.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }

    try {
      const existing = await findUserByEmail(email);
      if (existing) {
        return res.status(409).json({ error: 'An account with this email already exists. Try signing in.' });
      }

      const user = await createUser({
        name,
        email,
        passwordHash: hashPassword(password),
        provider: 'local'
      });
      await issueSession(res, req, user);
      return res.status(201).json({ user: publicUser(user) });
    } catch (err) {
      if (err?.code === '23505') {
        return res.status(409).json({ error: 'An account with this email already exists. Try signing in.' });
      }
      console.error('Signup error:', err);
      return res.status(500).json({ error: 'Could not create account right now.' });
    }
  }

  if (action === 'signin') {
    if (!password) {
      return res.status(400).json({ error: 'Please enter your password.' });
    }

    try {
      const user = await findUserByEmail(email);
      if (!user) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }
      if (!user.password_hash) {
        return res.status(400).json({ error: 'This account uses Google Sign-In. Please continue with Google.' });
      }
      if (!verifyPassword(password, user.password_hash)) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      await issueSession(res, req, user);
      return res.json({ user: publicUser(user) });
    } catch (err) {
      console.error('Signin error:', err);
      return res.status(500).json({ error: 'Could not sign in right now.' });
    }
  }

  return res.status(400).json({ error: 'Unsupported auth action.' });
}
