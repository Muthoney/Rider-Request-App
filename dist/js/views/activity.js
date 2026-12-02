import { api } from '../api.js';
import { html, ic, timeAgo, fmtDay, fmtFull, empty, exportBtn, busy, toast } from '../ui.js';
import { downloadXlsx, stamp } from '../xlsx.js';

const ICONS = {
  created: 'plus', edited: 'edit', assigned: 'bike', unassigned: 'bike', override: 'shield', collected: 'package',
  handover: 'hand', handover_failed: 'alert', delivered: 'checkCircle', cancelled: 'x', run: 'route', run_start: 'play',
  run_finish: 'stop', run_delete: 'trash', shift_added: 'calendar', shift_removed: 'calendar', shift_on: 'power', shift_off: 'power',
  notified: 'send', notify_failed: 'alert', fuel_settings: 'fuel', account_created: 'user',
  account_updated: 'user', password_reset: 'key', password_changed: 'lock', accepted: 'hand2',
  password_reset_sent: 'mail', password_reset_failed: 'alert', password_recovered: 'key',
};
export const activityIcon = (a) => ICONS[a] || 'activity';

const FILTERS = [
  ['all', 'Everything', null],
  ['requests', 'Requests', ['created', 'edited', 'cancelled']],
  ['dispatch', 'Dispatch', ['assigned', 'accepted', 'unassigned', 'override', 'run', 'run_start', 'run_finish', 'run_delete', 'notified', 'notify_failed']],
  ['delivery', 'Delivery', ['collected', 'handover', 'handover_failed', 'delivered']],
  ['overrides', 'Overrides', ['override']],
  ['admin', 'People & shifts', ['shift_added', 'shift_removed', 'shift_on', 'shift_off', 'fuel_settings', 'account_created', 'account_updated',
    'password_reset', 'password_changed', 'password_reset_sent', 'password_reset_failed', 'password_recovered']],
];

const ACTION_LABEL = {
  created: 'Created', edited: 'Edited', cancelled: 'Cancelled', assigned: 'Assigned', accepted: 'Accepted by rider', unassigned: 'Unassigned',
  override: 'Override', collected: 'Collected', handover: 'Handed over', handover_failed: 'Handover failed', delivered: 'Delivered',
  run: 'Added to run', run_start: 'Run started', run_finish: 'Run finished', run_delete: 'Run removed', notified: 'Rider notified',
  notify_failed: 'Notification failed', shift_on: 'On shift', shift_off: 'Off shift', fuel_settings: 'Fuel pricing',
  account_created: 'Account created', account_updated: 'Account updated', password_reset: 'Temporary password', password_changed: 'Password changed',
  password_reset_sent: 'Reset link sent', password_reset_failed: 'Reset link failed', password_recovered: 'Password recovered',
};

/** Saves activity rows as an Excel workbook. */
export function exportActivity(items, stem = 'activity', sheet = 'Activity') {
  if (!items.length) { toast('There is nothing to export yet.', 'warn'); return; }
  downloadXlsx(stamp(stem), {
    sheet,
    columns: [
      { header: 'Date & time', width: 18, value: (a) => new Date(a.createdAt) },
      { header: 'Request', width: 11, value: (a) => a.ref },
      { header: 'By', width: 22, value: (a) => a.user || 'System' },
      { header: 'Event', width: 20, value: (a) => ACTION_LABEL[a.action] || a.action },
      { header: 'Details', width: 90, value: (a) => a.message },
    ],
    rows: items,
  });
  toast(`Exported ${items.length} event${items.length === 1 ? '' : 's'} to Excel`);
}

function groupByDay(items) {
  const groups = new Map();
  for (const a of items) {
    const d = new Date(a.createdAt);
    const key = d.toDateString();
    if (!groups.has(key)) {
      const today = new Date(); const yest = new Date(); yest.setDate(today.getDate() - 1);
      const rel = key === today.toDateString() ? 'Today' : key === yest.toDateString() ? 'Yesterday' : '';
      groups.set(key, { label: fmtDay(a.createdAt), rel, items: [] });
    }
    groups.get(key).items.push(a);
  }
  return [...groups.values()];
}

// Calendar filter: a From/To day range (inclusive) or a quick range. Empty = the latest 300 events.
const dayInput = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const QUICK = [['today', 'Today', 0], ['7', '7 days', 6], ['30', '30 days', 29], ['all', 'All', null]];

export async function render(el, ctx) {
  let from = ctx.query.get('from') || '';
  let to = ctx.query.get('to') || '';
  const rangeQs = (limit) => {
    const p = new URLSearchParams({ limit: String(limit) });
    if (from) p.set('from', new Date(`${from}T00:00`).toISOString());
    if (to) { const end = new Date(`${to}T00:00`); end.setDate(end.getDate() + 1); p.set('to', end.toISOString()); }
    return `/api/activity?${p}`;
  };
  // With a date range, show everything in it (up to 5000); otherwise the latest 300.
  const fetchActivity = async () => (await api.get(rangeQs(from || to ? 5000 : 300))).activity;
  let activity = await fetchActivity();
  let filter = ctx.query.get('f') || 'all';
  let q = '';
  const quickOn = () => {
    if (!from && !to) return 'all';
    const today = dayInput(Date.now());
    if (to !== today) return null;
    const hit = QUICK.find(([, , back]) => back != null && from === dayInput(Date.now() - back * 864e5));
    return hit ? hit[0] : null;
  };
  // Collapsible day groups: the first day starts open, the rest folded. Remembered per label.
  const openDays = new Set();
  let firstPaint = true;
  const paint = () => {
    const f = FILTERS.find((x) => x[0] === filter);
    const items = activity.filter((a) => (!f[2] || f[2].includes(a.action)) &&
      (!q || `${a.message} ${a.ref || ''}`.toLowerCase().includes(q.toLowerCase())));
    el.innerHTML = String(html`
      <div class="page-head">
        <div><h1>Activity</h1></div>
        <div class="row wrap">
          <div class="search" style="width:280px">${ic('search', 'sm')}<input id="aq" placeholder="Filter activity…" value="${q}" aria-label="Filter activity"></div>
          ${exportBtn()}
        </div>
      </div>
      <form class="card log-filter act-filter" id="act-range" novalidate>
        <div class="field"><label for="af-from">${ic('calendar', 'sm')} From</label><input class="input" type="date" id="af-from" name="from" value="${from}" max="${to || dayInput(Date.now())}"></div>
        <div class="field"><label for="af-to">To</label><input class="input" type="date" id="af-to" name="to" value="${to}" min="${from}" max="${dayInput(Date.now())}"></div>
        <div class="seg" role="group" aria-label="Quick range">${QUICK.map(([k, l]) => html`<button type="button" data-quick="${k}" class="${quickOn() === k ? 'on' : ''}">${l}</button>`)}</div>
        <span class="muted act-range-note">${from || to ? `${items.length} event${items.length === 1 ? '' : 's'} ${from && to && from === to ? `on ${fmtDay(`${from}T12:00`)}` : `${from ? `from ${fmtDay(`${from}T12:00`)}` : ''}${to ? ` to ${fmtDay(`${to}T12:00`)}` : ''}`}` : 'Latest 300 events'}</span>
      </form>
      <div class="tabs" role="tablist">${FILTERS.map(([k, label, acts]) => html`
        <button role="tab" class="${k === filter ? 'on' : ''}" aria-selected="${k === filter}" data-f="${k}">${label}<span class="n">${activity.filter((a) => !acts || acts.includes(a.action)).length}</span></button>`)}</div>
      ${items.length ? groupByDay(items).map((g, gi) => {
        if (firstPaint && gi === 0) openDays.add(g.label);
        const count = html`<span class="muted">${g.items.length} event${g.items.length > 1 ? 's' : ''}</span>`;
        const head = html`<h3>${g.rel ? html`${g.rel} <span class="muted">·</span> ` : ''}${g.label}</h3>`;
        const body = html`<div class="timeline">${g.items.map((a) => html`
            <div class="tl a-${a.action}"><span class="ic">${ic(activityIcon(a.action))}</span>
              <div class="row between" style="align-items:flex-start">
                <div><div class="msg">${a.message}</div>
                  <div class="when">${ic('calendar', 'sm')} ${fmtFull(a.createdAt)} · ${timeAgo(a.createdAt)}${a.user ? ` · ${a.user}` : ''}</div></div>
                ${a.ref ? html`<a class="btn sm ghost mono" href="#/requests/${a.requestId}">${a.ref}</a>` : ''}
              </div></div>`)}</div>`;
        return html`<section class="card" style="margin-bottom:16px"><details class="card-more" data-day="${g.label}" ${openDays.has(g.label) ? 'open' : ''}>
              <summary class="card-head">${head}<span class="row" style="gap:12px">${count}${ic('chevronDown', 'sm')}</span></summary>${body}</details></section>`;
      }) : html`<div class="card">${empty('activity', from || to ? 'No events in these dates' : 'No events')}</div>`}`);
    firstPaint = false;
    el.querySelectorAll('details[data-day]').forEach((d) => d.addEventListener('toggle', () => {
      if (d.open) openDays.add(d.dataset.day); else openDays.delete(d.dataset.day);
    }));
    el.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.f; paint(); }));
    const reload = async () => {
      try { activity = await fetchActivity(); } catch (err) { toast(err.message, 'err'); return; }
      openDays.clear(); firstPaint = true;
      if (ctx.isCurrent()) paint();
    };
    const range = el.querySelector('#act-range');
    range.addEventListener('submit', (e) => e.preventDefault());
    range.addEventListener('change', (e) => {
      if (!['from', 'to'].includes(e.target.name)) return;
      const f = range.from.value, t = range.to.value;
      if (f && t && f > t) { toast('Start date is after the end date.', 'warn'); return; }
      from = f; to = t; reload();
    });
    el.querySelectorAll('[data-quick]').forEach((b) => b.addEventListener('click', () => {
      const back = QUICK.find(([k]) => k === b.dataset.quick)[2];
      if (back == null) { from = ''; to = ''; } else { from = dayInput(Date.now() - back * 864e5); to = dayInput(Date.now()); }
      reload();
    }));
    el.querySelector('[data-export]').addEventListener('click', (e) => busy(e.currentTarget, async () => {
      try {
        // Export the full history (not just the 300 shown), with the current tab and search applied.
        const { activity: all } = await api.get(rangeQs(5000));
        const keep = all.filter((a) => (!f[2] || f[2].includes(a.action)) && (!q || `${a.message} ${a.ref || ''}`.toLowerCase().includes(q.toLowerCase())));
        exportActivity(keep, `${filter === 'all' ? 'activity' : `activity-${filter}`}${from ? `-${from}` : ''}${to && to !== from ? `-to-${to}` : ''}`);
      } catch (err) { toast(err.message, 'err'); }
    }));
    const input = el.querySelector('#aq');
    input.addEventListener('input', () => { q = input.value; const pos = input.selectionStart; paint(); const i = el.querySelector('#aq'); i.focus(); i.setSelectionRange(pos, pos); });
  };
  paint();
  ctx.poll(async () => {
    if (el.querySelector('#aq') === document.activeElement || el.querySelector('#act-range:focus-within')) return;
    try { activity = await fetchActivity(); paint(); } catch {}
  }, 30000);
}
