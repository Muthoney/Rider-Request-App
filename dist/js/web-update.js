// "A new version is available" banner for the web app (browser and the Android app alike).
// The screens load from the server, so a deploy reaches everyone the next time they open the app. Someone who
// keeps it open would still be on the old screens; this notices the new version (GET /api/version changes on
// every deploy) and offers a one-tap Refresh. Saved offline work survives a reload (it lives in IndexedDB).
import { html, ic } from './ui.js';

const CHECK_EVERY_MS = 5 * 60e3;
const LATER_MS = 30 * 60e3;
let running = null; // build this page was loaded with
let laterUntil = 0;
let box = null;
let timer = null;

async function liveBuild() {
  try {
    const r = await fetch('/api/version', { cache: 'no-store', credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!r.ok) return null;
    return (await r.json()).build || null;
  } catch { return null; }
}

/** Reload the whole app on the newest files (service worker updated first). */
export async function reloadApp(btn) {
  if (btn) { btn.disabled = true; btn.innerHTML = String(html`<span class="spinner"></span> Refreshing…`); }
  // Let the service worker fetch the new files first, so the reload doesn't fall back to cached ones.
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await Promise.race([reg?.update(), new Promise((r) => setTimeout(r, 3000))]);
  } catch {}
  location.reload();
}

function show() {
  if (box || Date.now() < laterUntil) return;
  box = document.createElement('div');
  box.className = 'update-banner web-update';
  box.setAttribute('role', 'status');
  box.innerHTML = String(html`
    <div class="ub-icon">${ic('refresh')}</div>
    <div class="ub-text">
      <b>A new version is available</b>
      <span>Refresh to get the latest screens. Your work and sign-in are kept.</span>
    </div>
    <div class="ub-actions">
      <button type="button" class="btn sm" data-wu-later>Later</button>
      <button type="button" class="btn primary sm" data-wu-go>${ic('refresh', 'sm')} Refresh</button>
    </div>`);
  document.body.append(box);
  box.querySelector('[data-wu-go]').addEventListener('click', (e) => reloadApp(e.currentTarget));
  box.querySelector('[data-wu-later]').addEventListener('click', () => {
    laterUntil = Date.now() + LATER_MS;
    box.remove(); box = null;
  });
}

export async function checkForWebUpdate() {
  if (!navigator.onLine) return;
  const live = await liveBuild();
  if (!live) return;
  if (!running) { running = live; return; }
  if (live !== running) show();
}

/** Start watching: now, every few minutes, and whenever the app comes back to the screen or online. */
export function watchForWebUpdates() {
  if (timer) return;
  checkForWebUpdate();
  timer = setInterval(checkForWebUpdate, CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForWebUpdate(); });
  window.addEventListener('online', () => checkForWebUpdate());
}

// A page that fails to load because the files in memory are older than the server's (e.g. the app stayed open
// through a deploy: "does not provide an export named …", or a page file that can no longer be fetched).
export const isVersionSkew = (err) => /does not provide an export named|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i
  .test(String(err?.message || err));

const SKEW_KEY = 'rr-skew-reload';
/** Reload once to pick up the new version. Returns false if we already tried in the last minute (avoid a loop). */
export function recoverFromSkew() {
  try {
    const last = Number(sessionStorage.getItem(SKEW_KEY) || 0);
    if (Date.now() - last < 60e3) return false;
    sessionStorage.setItem(SKEW_KEY, String(Date.now()));
  } catch { return false; }
  reloadApp();
  return true;
}
