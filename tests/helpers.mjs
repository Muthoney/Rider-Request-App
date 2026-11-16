import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../server/db.mjs';
import { createApp } from '../server/app.mjs';
import { hashPassword } from '../server/security.mjs';

export const ORIGIN = 'https://riders.test';
export const PASSWORD = 'correct-horse-battery-1';
const dist = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'dist');

/**
 * `maxActiveJobs`: the per-rider active-job limit for test companies. Older tests stack several jobs on one
 * rider (runs), so the limit defaults high; tests of the limit itself pass a small value.
 */
export async function startServer({ now, integrations, maxActiveJobs = 20 } = {}) {
  const db = openDb(':memory:');
  const clock = { offset: 0 };
  const handler = createApp({ db, origin: ORIGIN, cookieSecure: true, distDir: dist, now: now || (() => Date.now() + clock.offset), integrations });
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ids = {};
  const company = (name) => {
    db.prepare('INSERT OR IGNORE INTO companies (name, created_at) VALUES (?, ?)').run(name, new Date().toISOString());
    const id = db.prepare('SELECT id FROM companies WHERE name = ?').get(name).id;
    db.prepare('INSERT OR IGNORE INTO ops_settings (company_id, max_active_jobs) VALUES (?, ?)').run(id, maxActiveJobs);
    return id;
  };
  const user = (email, role, { companyName = 'Alpha', tags = [], mustChange = false, password = PASSWORD, tempExpiresAt = null, phone = null } = {}) => {
    const r = db.prepare(`INSERT INTO users (company_id, email, name, phone, role, tags, password_hash, must_change, temp_expires_at, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(company(companyName), email, email.split('@')[0].replace(/\./g, ' '), phone, role, JSON.stringify(tags),
      hashPassword(password), mustChange ? 1 : 0, tempExpiresAt, new Date().toISOString());
    ids[email] = Number(r.lastInsertRowid);
    return ids[email];
  };
  return {
    db, base, ids, user, clock, handler, idle: () => handler.idle(), tick: () => handler.tick(),
    close: () => { handler.close(); server.closeAllConnections?.(); return new Promise((r) => server.close(r)); },
  };
}

/** A tiny cookie-keeping client that behaves like the browser adapter. */
export function client(base) {
  let cookie = '';
  let csrf = null;
  const req = async (method, url, body, { origin = ORIGIN, withCsrf = true } = {}) => {
    const headers = { Accept: 'application/json' };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (origin) headers.Origin = origin;
    if (withCsrf && csrf && method !== 'GET') headers['X-CSRF-Token'] = csrf;
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const data = await res.json().catch(() => null);
    return { status: res.status, data, headers: res.headers };
  };
  return {
    get: (u, o) => req('GET', u, undefined, o),
    post: (u, b = {}, o) => req('POST', u, b, o),
    patch: (u, b = {}, o) => req('PATCH', u, b, o),
    del: (u, o) => req('DELETE', u, undefined, o),
    async login(email, password = PASSWORD) {
      const r = await req('POST', '/api/auth/login', { email, password });
      if (r.status === 200) csrf = r.data.csrf;
      return r;
    },
    get cookie() { return cookie; },
  };
}

/** A real 1×1 PNG, used as proof photo and D-note signature in tests. */
export const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
/** Proof fields for a collection or a delivered handover. */
export const proof = (over = {}) => ({ photo: PNG, signature: PNG, ...over });

/** Building details: all six are required on every pickup and drop-off. */
export const building = (over = {}) => ({ building: 'Example Towers', buildingNo: '14', floor: '4th floor', unit: 'Suite 402', gate: 'Main reception', landmark: 'Opposite the mall', ...over });

export const sampleRequest = (over = {}) => ({
  title: 'Signed contracts',
  category: 'general',
  priority: 'normal',
  pickup: { address: 'HQ, Westlands', contactName: 'Reception', contactPhone: '+254700000100', details: building() },
  dropoffs: [
    { address: 'Upper Hill Chambers', contactName: 'Mercy', contactPhone: '+254711000201', lat: -1.2992, lng: 36.8137, details: building() },
    { address: 'Print House', contactName: 'Desk', details: building({ unit: 'N/A' }) },
  ],
  handling: ['documents', 'signature'],
  ...over,
});
