const maxImageBytes = 440_000;
const model = 'dinov2-small-q8';
const kinds = ['lost', 'found'];
const species = ['dog', 'cat', 'other'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const codePattern = /^[0-9a-f]{32}$/;
const sessionAgeSeconds = 7 * 24 * 60 * 60;
const clean = (value, size) => typeof value === 'string' ? value.trim().slice(0, size) : '';
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const isSameSite = request => request.headers.get('Origin') === new URL(request.url).origin;
const hex = input => Array.from(new Uint8Array(input), n => n.toString(16).padStart(2, '0')).join('');
const secret = () => hex(crypto.getRandomValues(new Uint8Array(16)));
const digest = async value => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
const oauthValue = /^[a-zA-Z0-9_-]{43}$/;
const googleClientId = env => typeof env.GOOGLE_CLIENT_ID === 'string'
  && /^[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/.test(env.GOOGLE_CLIENT_ID.trim()) ? env.GOOGLE_CLIENT_ID.trim() : '';

function readCookie(request, name) {
  const prefix = name + '=';
  const cookie = request.headers.get('Cookie')?.split(';').map(value => value.trim()).find(value => value.startsWith(prefix));
  return cookie?.slice(prefix.length) || '';
}

function readSessionCookie(request) {
  const token = readCookie(request, 'jandos_session');
  return codePattern.test(token) ? token : '';
}

function protectCookie(response, request, token, age) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  response.headers.set('Set-Cookie', 'jandos_session=' + token + '; Max-Age=' + age + '; Path=/; HttpOnly; SameSite=Lax' + secure);
  return response;
}

async function signedIn(request, db) {
  const key = readSessionCookie(request);
  if (!key) return null;
  return await db.prepare(
    'SELECT accounts.id, accounts.display_name FROM sessions JOIN accounts ON sessions.account_id = accounts.id WHERE sessions.digest = ? AND sessions.expires_at > ?',
  ).bind(await digest(key), Date.now()).first() || null;
}

async function setAccountSession(response, request, db, user) {
  const existing = readSessionCookie(request);
  if (existing) await db.prepare('DELETE FROM sessions WHERE digest = ?').bind(await digest(existing)).run();
  const sessionKey = secret();
  const now = Date.now();
  await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now).run();
  await db.prepare('INSERT INTO sessions (digest, account_id, expires_at) VALUES (?, ?, ?)')
    .bind(await digest(sessionKey), user.id, now + sessionAgeSeconds * 1000).run();
  return protectCookie(response, request, sessionKey, sessionAgeSeconds);
}

function startSession(request, db, user, accessCode) {
  return setAccountSession(json({ user: { name: user.display_name }, ...(accessCode ? { accessCode } : {}) }), request, db, user);
}

const toBase64Url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
const fromBase64Url = chunk => Uint8Array.from(atob(chunk.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const oauthSecret = () => toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
const oauthCookie = (request, nonce) => {
  const base = new URL(request.url).protocol === 'https:' ? '__Host-jandos_google' : 'jandos_google';
  return nonce ? base + '_' + nonce : base;
};

function setOAuthCookie(response, name, value, age) {
  response.headers.append('Set-Cookie', name + '=' + value + '; Max-Age=' + age
    + '; Path=/; HttpOnly; SameSite=Lax' + (name.startsWith('__Host-') ? '; Secure' : ''));
  return response;
}

let googleSigningKeys;
let googleKeysExpire = 0;

async function googleJwk(kid) {
  if (!googleSigningKeys || Date.now() >= googleKeysExpire) {
    const response = await fetch('https://www.googleapis.com/oauth2/v3/certs', { signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw Error('Google keys unavailable');
    const seconds = Number(response.headers.get('Cache-Control')?.match(/max-age=(\d+)/)?.[1] ?? 300);
    googleSigningKeys = (await response.json()).keys;
    googleKeysExpire = Date.now() + Math.min(seconds, 3600) * 1000;
  }
  const jwk = googleSigningKeys?.find(key => key.kid === kid && key.kty === 'RSA');
  if (!jwk) throw Error('Google signing key unavailable');
  return jwk;
}

async function parseGoogleIdentity(token, clientId, nonce) {
  if (typeof token !== 'string' || token.length > 9000) throw Error('Invalid ID token');
  const [head, payload, signature, extra] = token.split('.');
  if (extra !== undefined || !head || !payload || !signature) throw Error('Invalid ID token');
  const decoder = new TextDecoder();
  const header = JSON.parse(decoder.decode(fromBase64Url(head)));
  const claims = JSON.parse(decoder.decode(fromBase64Url(payload)));
  const now = Math.floor(Date.now() / 1000);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string'
    || !['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss)
    || claims.aud !== clientId || (claims.azp && claims.azp !== clientId)
    || !Number.isFinite(claims.exp) || claims.exp <= now
    || !Number.isFinite(claims.iat) || claims.iat > now + 60
    || claims.nonce !== nonce || typeof claims.sub !== 'string'
    || !/^[a-zA-Z0-9_-]{1,255}$/.test(claims.sub)) throw Error('Invalid Google identity');
  const jwk = await googleJwk(header.kid);
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5', key, fromBase64Url(signature), new TextEncoder().encode(head + '.' + payload),
  );
  if (!valid) throw Error('Google signature did not match');
  return claims.sub;
}

async function googleLogin(request, env, pathname) {
  const clientId = googleClientId(env);
  if (!clientId) return json({ error: 'google_not_configured' }, 503);
  if (pathname === '/api/session/google/challenge') {
    const nonce = oauthSecret();
    return setOAuthCookie(json({ nonce }), oauthCookie(request, nonce), nonce, 600);
  }
  let form;
  try { form = await bodyWithinLimit(request, 11000); }
  catch { return json({ error: 'invalid_body' }, 400); }
  if (!form?.credential) return json({ error: 'invalid_body' }, 400);
  // Old pages may still complete a challenge issued just before deployment.
  const legacyName = oauthCookie(request);
  const nonce = form.nonce ?? readCookie(request, legacyName);
  if (typeof nonce !== 'string' || !oauthValue.test(nonce)) return json({ error: 'google_expired' }, 401);
  const name = form.nonce === undefined ? legacyName : oauthCookie(request, nonce);
  if (readCookie(request, name) !== nonce) return json({ error: 'google_expired' }, 401);
  const clearNonce = response => setOAuthCookie(response, name, '', 0);
  try {
    const subject = await parseGoogleIdentity(form.credential, clientId, nonce);
    const id = crypto.randomUUID();
    const handle = 'google_' + id.replace(/-/g, '');
    const googleKey = await digest('google:' + subject);
    const user = await env.DB.prepare(
      'INSERT INTO accounts (id, handle, display_name, key_digest, created_at, google_subject) VALUES (?, ?, ?, ?, ?, ?) '
      + 'ON CONFLICT(google_subject) DO UPDATE SET google_subject = excluded.google_subject RETURNING id, display_name',
    ).bind(id, handle, 'Google · ' + id.slice(0, 6), await digest(secret()), Date.now(), googleKey).first();
    return clearNonce(await startSession(request, env.DB, user));
  } catch {
    return clearNonce(json({ error: 'google_failed' }, 401));
  }
}

async function accountApi(request, env, pathname) {
  const db = env.DB;
  if (pathname === '/api/session' && request.method === 'GET') {
    const user = await signedIn(request, db);
    const clientId = googleClientId(env);
    return json({ user: user ? { name: user.display_name } : null, googleEnabled: Boolean(clientId), googleClientId: clientId || null });
  }
  if (request.method !== 'POST' || !isSameSite(request)) return json({ error: 'forbidden' }, 403);
  if (['/api/session/google/challenge', '/api/session/google/credential'].includes(pathname)) {
    return googleLogin(request, env, pathname);
  }
  if (pathname === '/api/session/logout') {
    const token = readSessionCookie(request);
    if (token) await db.prepare('DELETE FROM sessions WHERE digest = ?').bind(await digest(token)).run();
    return protectCookie(json({ user: null }), request, '', 0);
  }
  if (!['/api/session/register', '/api/session/login'].includes(pathname)) return json({ error: 'not_found' }, 404);
  let form;
  try { form = await bodyWithinLimit(request, 4096); } catch { return json({ error: 'invalid_body' }, 400); }
  const displayName = clean(form?.name, 50).normalize('NFKC');
  if (!/^[\p{L}\p{N}_-]{3,24}$/u.test(displayName)) return json({ error: 'invalid_name' }, 400);
  const handle = displayName.toLowerCase();
  if (pathname.endsWith('/register')) {
    const accessCode = secret();
    const user = { id: crypto.randomUUID(), display_name: displayName };
    const added = await db.prepare(
      'INSERT INTO accounts (id, handle, display_name, key_digest, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(handle) DO NOTHING RETURNING id',
    ).bind(user.id, handle, displayName, await digest(accessCode), Date.now()).first();
    if (!added) return json({ error: 'name_taken' }, 409);
    return startSession(request, db, user, accessCode.match(/.{4}/g).join('-'));
  }
  const code = clean(form?.code, 65).toLowerCase().replace(/[\s-]+/g, '');
  if (!codePattern.test(code)) return json({ error: 'invalid_credentials' }, 401);
  const user = await db.prepare('SELECT id, display_name FROM accounts WHERE handle = ? AND key_digest = ?')
    .bind(handle, await digest(code)).first();
  return user ? startSession(request, db, user) : json({ error: 'invalid_credentials' }, 401);
}

function decodePhoto(value) {
  if (typeof value !== 'string' || value.length > Math.ceil(maxImageBytes * 4 / 3) + 4) return null;
  try {
    const bytes = Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
    if (bytes.length > maxImageBytes || bytes[0] !== 255 || bytes[1] !== 216) return null;
    const parts = [bytes.subarray(0, 2)];
    // Camera metadata and browser-generated color profiles use APP segments.
    // Rebuild the public JPEG using only the header and image data.
    for (let i = 2; i + 3 < bytes.length && bytes[i] === 255;) {
      const segment = bytes[i + 1];
      const length = bytes[i + 2] * 256 + bytes[i + 3];
      const end = i + length + 2;
      if (length < 2 || end > bytes.length) return null;
      if (segment === 0xda) {
        for (let j = end; j + 1 < bytes.length; j++) {
          if (bytes[j] !== 255 || bytes[j + 1] !== 217) continue;
          parts.push(bytes.subarray(i, j + 2));
          const output = new Uint8Array(parts.reduce((size, part) => size + part.byteLength, 0));
          let offset = 0;
          for (const part of parts) { output.set(part, offset); offset += part.byteLength; }
          return output;
        }
        return null;
      }
      if (!(segment >= 0xe1 && segment <= 0xef) && segment !== 0xfe) parts.push(bytes.subarray(i, end));
      i = end;
    }
  } catch { /* Invalid base64 or JPEG. */ }
  return null;
}

function getPoint(value) {
  const { lat, lng } = value || {};
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85 || Math.abs(lng) > 180) return null;
  return { lat: Math.round(lat * 1000) / 1000, lng: Math.round(lng * 1000) / 1000 };
}

function getVector(value) {
  if (!Array.isArray(value) || value.length !== 384 || !value.every(v => Number.isFinite(v) && Math.abs(v) <= 1)) return null;
  const norm = Math.hypot(...value);
  if (norm < 0.9 || norm > 1.1) return null;
  return value.map(v => Math.round(v * 10_000) / 10_000);
}

async function bodyWithinLimit(request, limit = 615_000) {
  if (Number(request.headers.get('Content-Length')) > limit || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, body = '';
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) return JSON.parse(body + decoder.decode());
    size += chunk.value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    body += decoder.decode(chunk.value, { stream: true });
  }
}

export async function petApi(request, env, pathname) {
  if (!env.DB || !env.BUCKET) return json({ error: 'store_unavailable' }, 503);
  if (pathname === '/api/session' || pathname.startsWith('/api/session/')) return accountApi(request, env, pathname);
  if (pathname === '/api/notices' && request.method === 'GET') {
    const user = await signedIn(request, env.DB);
    const { results } = await env.DB.prepare('SELECT payload, owner_id FROM notices ORDER BY created_at DESC LIMIT 200').all();
    return json(results.map(row => ({ ...JSON.parse(row.payload), mine: Boolean(user && row.owner_id === user.id) })));
  }
  if (pathname === '/api/notices' && request.method === 'POST') {
    // Browser writes must come from this site, including on the local preview.
    if (!isSameSite(request)) return json({ error: 'origin' }, 403);
    const user = await signedIn(request, env.DB);
    if (!user) return json({ error: 'sign_in_required' }, 401);
    let form;
    try { form = await bodyWithinLimit(request); } catch { return json({ error: 'invalid_body' }, 400); }
    const point = getPoint(form?.point);
    const image = decodePhoto(form?.image);
    const vector = getVector(form?.vector);
    const title = clean(form?.title, 64);
    if (!kinds.includes(form?.kind) || !species.includes(form?.species) || !title || !point || !image || !vector || form.model !== model) {
      return json({ error: 'invalid_notice' }, 400);
    }
    const id = crypto.randomUUID();
    const deletionKey = crypto.randomUUID();
    const timestamp = Date.now();
    const notice = {
      id, createdAt: timestamp, kind: form.kind, species: form.species, title,
      note: clean(form.note, 240), place: clean(form.place, 130), point, vector, model,
      image: 'api/photos/' + id,
    };
    await env.BUCKET.put(id, image, { httpMetadata: { contentType: 'image/jpeg' } });
    try {
      await env.DB.prepare('INSERT INTO notices (id, created_at, deletion_key, payload, owner_id) VALUES (?, ?, ?, ?, ?)')
        .bind(id, timestamp, deletionKey, JSON.stringify(notice), user.id).run();
    } catch (error) {
      try { await env.BUCKET.delete(id); } catch { /* The original failure is more useful. */ }
      throw error;
    }
    return json({ notice: { ...notice, mine: true }, deletionKey }, 201);
  }
  const [, , collection, id] = pathname.split('/');
  if (!uuid.test(id ?? '') || pathname.split('/').length !== 4) return json({ error: 'not_found' }, 404);
  if (collection === 'photos' && request.method === 'GET') {
    const row = await env.DB.prepare('SELECT id FROM notices WHERE id = ?').bind(id).first();
    const photo = row && await env.BUCKET.get(id);
    if (!photo) return json({ error: 'not_found' }, 404);
    return new Response(photo.body, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  }
  if (collection === 'notices' && request.method === 'DELETE') {
    if (!isSameSite(request)) return json({ error: 'origin' }, 403);
    const key = request.headers.get('X-Notice-Key');
    const user = await signedIn(request, env.DB);
    if (!user && !uuid.test(key ?? '')) return json({ error: 'forbidden' }, 403);
    const row = await env.DB.prepare('SELECT id FROM notices WHERE id = ? AND (deletion_key = ? OR owner_id = ?)')
      .bind(id, uuid.test(key ?? '') ? key : '', user?.id ?? null).first();
    if (!row) return json({ error: 'not_found' }, 404);
    await env.BUCKET.delete(id);
    await env.DB.prepare('DELETE FROM notices WHERE id = ?').bind(id).run();
    return new Response(null, { status: 204 });
  }
  return json({ error: 'not_found' }, 404);
}
