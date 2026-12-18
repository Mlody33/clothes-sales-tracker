import { mkdir, readFile, writeFile, access, stat } from 'fs/promises';
import { existsSync } from 'fs';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import path from 'path';

const DATA_FILE = path.join(process.env.DATA_DIR ?? path.resolve(import.meta.dir, 'data'), 'entries.json');
const PUBLIC_DIR = path.resolve(import.meta.dir, 'public');
const PORT = Number(process.env.PORT) || 3001;

const APP_PIN = (process.env.APP_PIN ?? '').trim();
const AUTH_ENABLED = APP_PIN.length > 0;
const SESSION_COOKIE = 'cst_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SIGNING_KEY = createHash('sha256')
  .update(`clothes-sales-tracker-v1:${process.env.APP_SECRET || APP_PIN}`)
  .digest();
const PIN_HASH = createHash('sha256').update(APP_PIN).digest();

const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const RATE_LIMIT_MAX_ATTEMPTS = 5;
let failedLoginState: { count: number; resetAt: number } = { count: 0, resetAt: 0 };

function checkRateLimit(): { allowed: boolean; retryAfterSeconds?: number } {
  const now = Date.now();
  if (failedLoginState.resetAt <= now) {
    failedLoginState = { count: 0, resetAt: 0 };
    return { allowed: true };
  }
  if (failedLoginState.count >= RATE_LIMIT_MAX_ATTEMPTS) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((failedLoginState.resetAt - now) / 1000)) };
  }
  return { allowed: true };
}

function recordFailedAttempt(): void {
  const now = Date.now();
  if (failedLoginState.resetAt <= now) {
    failedLoginState = { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS };
  } else {
    failedLoginState.count += 1;
  }
}

function clearFailedAttempts(): void {
  failedLoginState = { count: 0, resetAt: 0 };
}

function verifyPin(providedPin: string): boolean {
  const providedHash = createHash('sha256').update(providedPin).digest();
  return timingSafeEqual(providedHash, PIN_HASH);
}

function createSessionToken(): string {
  const expiresAt = String(Date.now() + SESSION_TTL_MS);
  const sig = createHmac('sha256', SIGNING_KEY).update(expiresAt).digest('hex');
  return `${expiresAt}.${sig}`;
}

function verifySessionToken(token: string): boolean {
  const dotIdx = token.indexOf('.');
  if (dotIdx === -1) return false;
  const expiresAtStr = token.slice(0, dotIdx);
  const sigHex = token.slice(dotIdx + 1);
  const expiresAt = Number(expiresAtStr);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false;
  const expectedHex = createHmac('sha256', SIGNING_KEY).update(expiresAtStr).digest('hex');
  const sigBuf = Buffer.from(sigHex, 'utf-8');
  const expectedBuf = Buffer.from(expectedHex, 'utf-8');
  if (sigBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(sigBuf, expectedBuf);
}

function parseCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function isAuthenticated(req: Request): boolean {
  if (!AUTH_ENABLED) return true;
  const token = parseCookie(req, SESSION_COOKIE);
  return token ? verifySessionToken(token) : false;
}

function buildSessionCookie(req: Request, value: string, maxAgeSeconds: number): string {
  const isHttps =
    req.headers.get('x-forwarded-proto') === 'https' ||
    new URL(req.url).protocol === 'https:';
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(value)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

const KNOWN_SOURCES: { label: string; aliases: string[] }[] = [
  { label: 'zara', aliases: ['zara'] },
  { label: 'h&m', aliases: ['h&m', 'hm'] },
  { label: 'nike', aliases: ['nike'] },
  { label: 'adidas', aliases: ['adidas'] },
  { label: 'reserved', aliases: ['reserved'] },
  { label: 'stradivarius', aliases: ['stradivarius'] },
  { label: 'bershka', aliases: ['bershka'] },
  { label: 'pull&bear', aliases: ['pull&bear', 'pull & bear'] },
  { label: 'mango', aliases: ['mango'] },
  { label: 'cropp', aliases: ['cropp'] },
  { label: 'house', aliases: ['house'] },
  { label: 'mohito', aliases: ['mohito'] },
  { label: 'shein', aliases: ['shein'] },
  { label: 'primark', aliases: ['primark'] },
  { label: "levi's", aliases: ["levi's", 'levis'] },
  { label: 'gap', aliases: ['gap'] },
  { label: 'guess', aliases: ['guess'] },
  { label: 'boss', aliases: ['boss'] },
  { label: 'second hand', aliases: ['second hand', 'secondhand'] },
  { label: 'vinted', aliases: ['vinted'] },
  { label: 'sinsay', aliases: ['sinsay'] },
  { label: 'new look', aliases: ['new look', 'newlook'] },
  { label: 'umbro', aliases: ['umbro'] },
  { label: '47brand', aliases: ['47brand', '47 brand'] },
  { label: 'wittchen', aliases: ['wittchen'] },
  { label: 'c&a', aliases: ['c&a', 'c & a'] },
  { label: 'converse', aliases: ['converse'] },
  { label: 'reebok', aliases: ['reebok'] },
  { label: 'kappahl', aliases: ['kappahl'] },
  { label: 'ochnik', aliases: ['ochnik'] },
  { label: 'puccini', aliases: ['puccini'] },
  { label: 'hunter', aliases: ['hunter'] },
  { label: 'neonail', aliases: ['neonail'] },
  { label: 'semilac', aliases: ['semilac'] },
  { label: 'vbc', aliases: ['vbc'] },
  { label: 'ffc', aliases: ['ffc'] },
  { label: 'frs', aliases: ['frs'] },
];

const KNOWN_CHANNELS: { label: string; aliases: string[] }[] = [
  { label: 'olx', aliases: ['olx'] },
  { label: 'allegro', aliases: ['allegro'] },
];

interface Tag {
  type: 'size' | 'source' | 'channel';
  value: string;
}

interface Entry {
  id: string;
  name: string;
  boughtPrice: number;
  sellPrice: number | null;
  soldAt: string | null;
  boughtAt: string;
  createdAt: string;
  vintedUrl: string | null;
}

function sourcePattern(source: string): RegExp {
  const escaped = source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![a-ząćęłńóśźż])${escaped}(?![a-ząćęłńóśźż])`, 'i');
}

const SOURCE_MATCHERS = KNOWN_SOURCES.map((group) => ({
  label: group.label.toUpperCase(),
  patterns: group.aliases.map(sourcePattern),
}));

const CHANNEL_MATCHERS = KNOWN_CHANNELS.map((group) => ({
  label: group.label.toUpperCase(),
  patterns: group.aliases.map(sourcePattern),
}));

function parseTags(name: string): Tag[] {
  const tags: Tag[] = [];
  const sizeMatches = [...name.matchAll(/roz\.\s*([A-Z0-9]+(?:\/[A-Z0-9]+)?)/gi)];
  for (const m of sizeMatches) {
    tags.push({ type: 'size', value: m[1].toUpperCase() });
  }
  const lower = name.toLowerCase();
  for (const group of CHANNEL_MATCHERS) {
    if (group.patterns.some((pattern) => pattern.test(lower))) {
      tags.push({ type: 'channel', value: group.label });
    }
  }
  for (const group of SOURCE_MATCHERS) {
    if (group.patterns.some((pattern) => pattern.test(lower))) {
      tags.push({ type: 'source', value: group.label });
    }
  }
  return tags;
}

async function ensureDataFile(): Promise<void> {
  await mkdir(path.dirname(DATA_FILE), { recursive: true });
  try {
    await access(DATA_FILE);
  } catch {
    await writeFile(DATA_FILE, JSON.stringify({ entries: [] }, null, 2));
  }
}

/* In-memory cache of the parsed entries file. Reused while the file's mtime and size are unchanged,
   so external replacements of entries.json are still picked up without a restart. */
let entriesCache: { mtimeMs: number; size: number; entries: Entry[] } | null = null;

async function readEntries(): Promise<Entry[]> {
  await ensureDataFile();
  const info = await stat(DATA_FILE);
  if (entriesCache && entriesCache.mtimeMs === info.mtimeMs && entriesCache.size === info.size) {
    return entriesCache.entries;
  }
  const raw = await readFile(DATA_FILE, 'utf-8');
  const data = JSON.parse(raw);
  const entries: Entry[] = data.entries ?? [];
  entriesCache = { mtimeMs: info.mtimeMs, size: info.size, entries };
  return entries;
}

async function writeEntries(entries: Entry[]): Promise<void> {
  await ensureDataFile();
  try {
    await writeFile(DATA_FILE, JSON.stringify({ entries }, null, 2));
  } catch (err) {
    // Handlers may have mutated the cached array in place; drop it so the next read reloads from disk.
    entriesCache = null;
    throw err;
  }
  const info = await stat(DATA_FILE);
  entriesCache = { mtimeMs: info.mtimeMs, size: info.size, entries };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function corsHeaders(): HeadersInit {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(corsHeaders())) {
    headers.set(k, v);
  }
  return new Response(res.body, { status: res.status, headers });
}

async function handleRequest(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const { pathname } = url;

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  // GET /api/health — lightweight liveness check for Docker Compose.
  if (req.method === 'GET' && pathname === '/api/health') {
    return json({ status: 'ok' });
  }

  // GET /api/auth/status
  if (req.method === 'GET' && pathname === '/api/auth/status') {
    return json({
      required: AUTH_ENABLED,
      authenticated: isAuthenticated(req),
    });
  }

  // POST /api/auth/login
  if (req.method === 'POST' && pathname === '/api/auth/login') {
    if (!AUTH_ENABLED) {
      return json({ ok: true });
    }
    const limit = checkRateLimit();
    if (!limit.allowed) {
      return new Response(
        JSON.stringify({
          error: 'Zbyt wiele nieudanych prób. Spróbuj ponownie za chwilę.',
          retryAfterSeconds: limit.retryAfterSeconds,
        }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': String(limit.retryAfterSeconds ?? 60),
          },
        },
      );
    }
    try {
      const body = await req.json() as { pin?: unknown };
      const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';
      if (!pin || !verifyPin(pin)) {
        recordFailedAttempt();
        return json({ error: 'Nieprawidłowy PIN' }, 401);
      }
      clearFailedAttempts();
      const token = createSessionToken();
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Set-Cookie': buildSessionCookie(req, token, Math.floor(SESSION_TTL_MS / 1000)),
        },
      });
    } catch {
      return json({ error: 'Nieprawidłowe żądanie' }, 400);
    }
  }

  // Protect all other /api/* endpoints when APP_PIN is configured
  if (pathname.startsWith('/api/') && !isAuthenticated(req)) {
    return json({ error: 'Unauthorized' }, 401);
  }

  // GET /api/price-suggestions
  if (req.method === 'GET' && pathname === '/api/price-suggestions') {
    try {
      const entries = await readEntries();
      const freq: Record<number, number> = {};
      for (const e of entries) {
        const p = Number(e.boughtPrice);
        if (p > 0) freq[p] = (freq[p] ?? 0) + 1;
      }
      const suggestions = Object.entries(freq)
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .slice(0, 5)
        .map(([p]) => Number(p))
        .sort((a, b) => a - b);
      return json(suggestions);
    } catch (err) {
      console.error(err);
      return json({ error: 'Failed to get price suggestions' }, 500);
    }
  }

  // GET /api/sizes
  if (req.method === 'GET' && pathname === '/api/sizes') {
    try {
      const entries = await readEntries();
      const freq: Record<string, number> = {};
      const sizeRegex = /roz\.\s*([A-Z0-9]+(?:\/[A-Z0-9]+)?)/gi;
      for (const e of entries) {
        for (const m of e.name.matchAll(sizeRegex)) {
          const size = m[1].toUpperCase();
          freq[size] = (freq[size] ?? 0) + 1;
        }
      }
      const sizes = Object.entries(freq)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 7)
        .map(([size]) => size);
      return json(sizes);
    } catch (err) {
      console.error(err);
      return json({ error: 'Failed to compute sizes' }, 500);
    }
  }

  // GET /api/entries
  if (req.method === 'GET' && pathname === '/api/entries') {
    try {
      const entries = await readEntries();
      const month = url.searchParams.get('month');
      const year = url.searchParams.get('year');
      const dateFor = (e: Entry) => new Date(e.boughtAt || e.createdAt);
      let filtered = entries;
      if (month && year) {
        filtered = entries.filter((e) => {
          const d = dateFor(e);
          return d.getFullYear() === parseInt(year, 10) && (d.getMonth() + 1) === parseInt(month, 10);
        });
      } else if (year) {
        filtered = entries.filter((e) => dateFor(e).getFullYear() === parseInt(year, 10));
      }
      return json(filtered.map((e) => ({ ...e, tags: parseTags(e.name) })));
    } catch (err) {
      console.error(err);
      return json({ error: 'Failed to read entries' }, 500);
    }
  }

  // GET /api/stats/monthly
  if (req.method === 'GET' && pathname === '/api/stats/monthly') {
    try {
      const entries = await readEntries();
      const byMonth: Record<string, { month: string; boughtTotal: number; soldTotal: number; soldCount: number; addedCount: number; profit: number }> = {};
      const ensureMonth = (key: string) => {
        byMonth[key] ??= { month: key, boughtTotal: 0, soldTotal: 0, soldCount: 0, addedCount: 0, profit: 0 };
        return byMonth[key];
      };
      for (const e of entries) {
        const bought = new Date(e.boughtAt || e.createdAt);
        const monthKey = `${bought.getFullYear()}-${String(bought.getMonth() + 1).padStart(2, '0')}`;
        const m = ensureMonth(monthKey);
        m.boughtTotal += Number(e.boughtPrice) || 0;
        m.addedCount += 1;
        if (e.sellPrice != null) {
          m.soldTotal += Number(e.sellPrice) || 0;
          m.soldCount += 1;
          m.profit += (Number(e.sellPrice) || 0) - (Number(e.boughtPrice) || 0);
        }
      }
      const list = Object.values(byMonth).sort((a, b) => b.month.localeCompare(a.month));
      return json(list);
    } catch (err) {
      console.error(err);
      return json({ error: 'Failed to compute stats' }, 500);
    }
  }

  // POST /api/entries
  if (req.method === 'POST' && pathname === '/api/entries') {
    try {
      type PostBody = { name?: string; boughtPrice?: number | string; sellPrice?: number | string | null; boughtAt?: string; vintedUrl?: string | null };
      const body = await req.json() as PostBody;
      const { name, boughtPrice, sellPrice, boughtAt: boughtAtBody, vintedUrl } = body;
      if (!name || boughtPrice == null) {
        return json({ error: 'Name and bought price are required' }, 400);
      }
      const entries = await readEntries();
      const createdAt = new Date().toISOString();
      let boughtAt = createdAt;
      if (boughtAtBody) {
        const d = new Date(boughtAtBody);
        if (!Number.isNaN(d.getTime())) boughtAt = d.toISOString();
      }
      const hasSell = sellPrice != null && sellPrice !== '';
      const entry: Entry = {
        id: crypto.randomUUID(),
        name: String(name).trim(),
        boughtPrice: Number(boughtPrice) || 0,
        sellPrice: hasSell ? Number(sellPrice) : null,
        soldAt: hasSell ? new Date().toISOString() : null,
        boughtAt,
        createdAt,
        vintedUrl: vintedUrl ? String(vintedUrl).trim() : null,
      };
      entries.push(entry);
      await writeEntries(entries);
      return json({ ...entry, tags: parseTags(entry.name) }, 201);
    } catch (err) {
      console.error(err);
      return json({ error: 'Failed to add entry' }, 500);
    }
  }

  // PATCH /api/entries/:id
  const patchMatch = pathname.match(/^\/api\/entries\/([^/]+)$/);
  if (req.method === 'PATCH' && patchMatch) {
    try {
      const id = patchMatch[1];
      type PatchBody = { name?: string; boughtPrice?: number | string; boughtAt?: string; sellPrice?: number | string | null; vintedUrl?: string | null };
      const body = await req.json() as PatchBody;
      const { name, boughtPrice, boughtAt: boughtAtBody, sellPrice, vintedUrl } = body;
      const entries = await readEntries();
      const idx = entries.findIndex((e) => e.id === id);
      if (idx === -1) return json({ error: 'Entry not found' }, 404);
      if (name != null && name !== '') entries[idx].name = String(name).trim();
      if (boughtPrice != null && boughtPrice !== '') {
        const num = Number(boughtPrice);
        if (!Number.isNaN(num) && num >= 0) entries[idx].boughtPrice = num;
      }
      if (boughtAtBody != null && boughtAtBody !== '') {
        const d = new Date(boughtAtBody);
        if (!Number.isNaN(d.getTime())) entries[idx].boughtAt = d.toISOString();
      }
      if (sellPrice != null && sellPrice !== '') {
        entries[idx].sellPrice = Number(sellPrice);
        entries[idx].soldAt = new Date().toISOString();
      } else if (sellPrice === null || sellPrice === '') {
        entries[idx].sellPrice = null;
        entries[idx].soldAt = null;
      }
      if (vintedUrl !== undefined) {
        entries[idx].vintedUrl = vintedUrl === '' ? null : String(vintedUrl).trim();
      }
      await writeEntries(entries);
      return json({ ...entries[idx], tags: parseTags(entries[idx].name) });
    } catch (err) {
      console.error(err);
      return json({ error: 'Failed to update entry' }, 500);
    }
  }

  // DELETE /api/entries/:id
  const deleteMatch = pathname.match(/^\/api\/entries\/([^/]+)$/);
  if (req.method === 'DELETE' && deleteMatch) {
    try {
      const id = deleteMatch[1];
      const entries = await readEntries();
      const filtered = entries.filter((e) => e.id !== id);
      if (filtered.length === entries.length) return json({ error: 'Entry not found' }, 404);
      await writeEntries(filtered);
      return new Response(null, { status: 204 });
    } catch (err) {
      console.error(err);
      return json({ error: 'Failed to delete entry' }, 500);
    }
  }

  // Serve static files in production
  if (!pathname.startsWith('/api') && existsSync(PUBLIC_DIR)) {
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(pathname);
    } catch {
      return json({ error: 'Bad request' }, 400);
    }
    const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
    const filePath = path.resolve(PUBLIC_DIR, relativePath);
    if (filePath.startsWith(PUBLIC_DIR + path.sep)) {
      const file = Bun.file(filePath);
      if (await file.exists()) return new Response(file);
    }
    return new Response(Bun.file(path.join(PUBLIC_DIR, 'index.html')));
  }

  // Dev mode root
  if (pathname === '/' && !existsSync(PUBLIC_DIR)) {
    return new Response(
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Dev – Clothes Tracker</title></head>
      <body style="font-family: system-ui; max-width: 480px; margin: 2rem auto; padding: 0 1rem;">
        <h1>Tryb deweloperski</h1>
      </body></html>`,
      { headers: { 'Content-Type': 'text/html' } },
    );
  }

  return json({ error: 'Not found' }, 404);
}

Bun.serve({
  port: PORT,
  fetch: async (req) => withCors(await handleRequest(req)),
});

console.log(`Server running at http://localhost:${PORT}`);
if (!AUTH_ENABLED) {
  console.warn('WARNING: APP_PIN is not set — authentication is DISABLED.');
}
