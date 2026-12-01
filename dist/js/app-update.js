// In-app update prompt for the Android app (sideloaded APK, no Play Store).
// Screens and forms update by themselves (they load from the server); this is only for new versions of the app itself.
// /download/latest.json (published by mobile/publish.sh) names the newest APK; when it is newer than the installed
// app, a banner offers to update. With the AppUpdate plugin (2.0.2+) the app downloads, checks and opens Android's
// "update this app" screen itself; older installs are shown the download link to open in Chrome.
import { html, ic, toast } from './ui.js';
import { isNative } from './native.js';

const plugin = (name) => window.Capacitor?.Plugins?.[name];
const SNOOZE_KEY = 'rr-update-snooze';
const SNOOZE_MS = 6 * 3600e3;
let shown = false;

async function installedVersion() {
  try {
    const U = plugin('AppUpdate');
    if (U) return Number((await U.info()).versionCode);
    const A = plugin('App');
    if (A) return Number((await A.getInfo()).build);
  } catch {}
  return null;
}

export async function checkForAppUpdate({ force = false } = {}) {
  if (!isNative() || shown) return;
  try {
    if (!force && Date.now() - Number(localStorage.getItem(SNOOZE_KEY) || 0) < SNOOZE_MS) return;
  } catch {}
  let latest;
  try {
    const r = await fetch('/download/latest.json', { cache: 'no-store' });
    if (!r.ok) return;
    latest = await r.json();
  } catch { return; }
  const current = await installedVersion();
  if (!current || !(Number(latest.versionCode) > current)) return;
  showBanner(latest);
}

function showBanner(latest) {
  shown = true;
  const url = new URL(latest.url, location.origin).href;
  const canInstall = !!plugin('AppUpdate');
  const box = document.createElement('div');
  box.className = 'update-banner';
  box.setAttribute('role', 'alertdialog');
  box.setAttribute('aria-label', 'App update available');
  box.innerHTML = String(html`
    <div class="ub-icon">${ic('download')}</div>
    <div class="ub-text">
      <b>Update available: version ${latest.versionName}</b>
      <span data-ub-msg>${latest.notes || 'A newer version of Rider Requests is ready.'} Your jobs and sign-in are kept.</span>
      <div class="ub-bar" hidden><span></span></div>
    </div>
    <div class="ub-actions">
      <button type="button" class="btn sm" data-ub-later>Later</button>
      <button type="button" class="btn primary sm" data-ub-go>${canInstall ? 'Update' : 'Copy link'}</button>
    </div>`);
  document.body.append(box);
  const msg = box.querySelector('[data-ub-msg]');
  const bar = box.querySelector('.ub-bar');
  const go = box.querySelector('[data-ub-go]');
  box.querySelector('[data-ub-later]').addEventListener('click', () => {
    try { localStorage.setItem(SNOOZE_KEY, String(Date.now())); } catch {}
    box.remove(); shown = false;
  });
  if (!canInstall) {
    msg.textContent = `Open ${url} in Chrome, download it and tap Install. It updates this app; your jobs and sign-in are kept.`;
    go.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(url); toast('Link copied. Paste it into Chrome.'); } catch { toast(url, 'warn'); }
    });
    return;
  }
  go.addEventListener('click', async () => {
    const U = plugin('AppUpdate');
    go.disabled = true; go.textContent = 'Downloading…';
    bar.hidden = false;
    const sub = await U.addListener('progress', (p) => { if (p.percent >= 0) bar.firstElementChild.style.width = `${p.percent}%`; });
    try {
      await U.install({ url, sha256: latest.sha256 });
      msg.textContent = 'Tap “Update” on the Android screen to finish.';
      go.textContent = 'Update'; go.disabled = false;
    } catch (err) {
      msg.textContent = err.code === 'NEEDS_PERMISSION'
        ? 'Turn on “Allow from this source” for Rider Requests, come back, and tap Update again.'
        : err.message || 'The update could not be downloaded. Try again.';
      go.textContent = 'Update'; go.disabled = false; bar.hidden = true;
    } finally {
      sub?.remove?.();
    }
  });
}
