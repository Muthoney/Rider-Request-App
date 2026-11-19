// Quotes use the Google road distance when a server key is set (Google Routes API faked at the HTTP level,
// so the real client code runs): cached per set of stops, stored on the request, never called in a burst.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, sampleRequest, building } from './helpers.mjs';
import { createIntegrations } from '../server/integrations.mjs';

const google = { calls: 0, fail: false };
async function fakeFetch(url, init) {
  if (!String(url).startsWith('https://routes.googleapis.com/')) throw new Error(`unexpected fetch ${url}`);
  google.calls++;
  assert.equal(init.headers['X-Goog-Api-Key'], 'server-key');
  const body = JSON.parse(init.body);
  assert.equal(body.regionCode, 'KE');
  const ok = !google.fail;
  const data = ok ? { routes: [{ distanceMeters: 12400 + body.intermediates.length * 1000, duration: '1800s' }] } : { error: { message: 'API key not valid' } };
  return { ok, status: ok ? 200 : 400, text: async () => JSON.stringify(data) };
}
const integrations = createIntegrations({ GOOGLE_MAPS_SERVER_KEY: 'server-key' }, { fetchImpl: fakeFetch });

let s;
before(async () => {
  s = await startServer({ integrations });
  s.user('client@road.test', 'requester', { companyName: 'Road' });
  s.user('dispatch@road.test', 'dispatcher', { companyName: 'Road' });
});
after(() => s.close());
const as = async (email) => { const c = client(s.base); assert.equal((await c.login(email)).status, 200); return c; };
const pinned = (over = {}) => sampleRequest({
  pickup: { address: 'Sarit Centre, Westlands', lat: -1.2615, lng: 36.8020, contactName: 'Reception', contactPhone: '+254700000100', details: building() },
  dropoffs: [{ address: 'Upper Hill Chambers', lat: -1.2992, lng: 36.8137, contactName: 'Mercy', contactPhone: '+254711000201', details: building() }],
  ...over,
});

describe('road distance for quotes', () => {
  test('the config says routing is Google', async () => {
    assert.equal((await (await as('client@road.test')).get('/api/config')).data.routing, 'google');
  });

  test('a new request gets its road distance looked up once and quoted from it', async () => {
    const c = await as('client@road.test');
    google.calls = 0;
    const req = (await c.post('/api/requests', pinned())).data.request;
    await s.idle();
    assert.equal(google.calls, 1, 'looked up when the request is created');
    const fuel = (await c.get(`/api/requests/${req.id}`)).data.fuel;
    assert.equal(fuel.estimate.source, 'google');
    assert.equal(fuel.estimate.km, 12.4);
    assert.equal(fuel.estimate.minutes, 30 + 2 * 5, 'Google driving time plus handling time per stop');
    await s.idle();
    assert.equal(google.calls, 1, 'stored on the request, not looked up again');
    const row = s.db.prepare('SELECT route_km, route_key FROM requests WHERE id = ?').get(req.id);
    assert.equal(row.route_km, 12.4);
    assert.ok(row.route_key.includes('-1.26150,36.80200'));
  });

  test('the quote calculator uses the same cached road distance', async () => {
    const c = await as('client@road.test');
    google.calls = 0;
    const stops = [{ lat: -1.2615, lng: 36.8020 }, { lat: -1.2992, lng: 36.8137 }];
    const q = (await c.post('/api/fuel/quote', { stops })).data;
    assert.equal(q.source, 'google');
    assert.equal(q.quote.km, 12.4);
    assert.equal(google.calls, 0, 'already cached from the request above');
  });

  test('when Google fails the quote falls back to the estimate and is not retried in a burst', async () => {
    const c = await as('client@road.test');
    google.fail = true; google.calls = 0;
    const stops = [{ lat: -1.2833, lng: 36.8167 }, { lat: -1.3200, lng: 36.7800 }];
    const q1 = (await c.post('/api/fuel/quote', { stops })).data;
    assert.equal(q1.source, 'estimate');
    assert.ok(q1.quote.km > 0);
    const q2 = (await c.post('/api/fuel/quote', { stops })).data;
    assert.equal(q2.source, 'estimate');
    assert.equal(google.calls, 1, 'a failed route is not retried straight away');
    const req = (await c.post('/api/requests', pinned({ dropoffs: [{ address: 'Lavington', lat: -1.2780, lng: 36.7700, contactName: 'A', contactPhone: '+254711000202', details: building() }] }))).data.request;
    await s.idle();
    assert.equal((await c.get(`/api/requests/${req.id}`)).data.fuel.estimate.source, 'estimate');
    google.fail = false;
  });
});
