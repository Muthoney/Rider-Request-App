// Rider performance for dispatchers, managers and administrators: client ratings (overall and by
// criterion), deliveries, delivery time, failed drop-offs, incidents, hours worked and overtime.
import { api } from '../api.js';
import { html, ic, avatar, tagBadges, empty, toast, exportBtn, fmtDateTime } from '../ui.js';
import { downloadXlsx, stamp } from '../xlsx.js';
import { starsShow } from './request-detail.js';

const PERIODS = [[7, '7 days'], [30, '30 days'], [90, '90 days']];
const hrs = (m) => `${(m / 60).toFixed(1)} h`;
const VIEW_KEY = 'rr-perf-view';

export async function render(el, ctx) {
  let days = 30;
  const closed = new Set(); // collapsed sections survive a period change
  let perf, shifts;
  const load = async () => {
    const from = new Date(Date.now() - days * 864e5).toISOString();
    const to = new Date().toISOString();
    [perf, shifts] = await Promise.all([
      api.get(`/api/reports/riders?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
      api.get(`/api/shifts/report?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
    ]);
  };
  await load();

  const rows = () => perf.riders.map((p) => ({ ...p, hours: shifts.riders.find((s) => s.rider.id === p.rider.id) || { minutes: 0, overtimeMinutes: 0, approvedOvertimeMinutes: 0, unapprovedOvertimeMinutes: 0, shifts: 0 } }));
  // Layout: a compact list (fits the card without sideways scrolling) or a grid of tiles. Remembered per device.
  let view = localStorage.getItem(VIEW_KEY) || (matchMedia('(max-width: 700px)').matches ? 'tiles' : 'list');
  const CRITERIA = [['professionalism', 'Professionalism'], ['timeliness', 'Timeliness'], ['communication', 'Communication'], ['handling', 'Handling']];
  const rating = (r) => (r.ratings.count
    ? html`<span class="perf-rate">${ic('starFill', 'sm')}<b>${r.ratings.stars.toFixed(1)}</b><span class="muted">(${r.ratings.count})</span></span>`
    : html`<span class="muted">No ratings</span>`);
  const breakdown = (r) => html`<div class="perf-crit">${CRITERIA.map(([k, l]) => html`<span title="${l}"><i>${l}</i><b>${r.ratings[k] == null ? '—' : r.ratings[k].toFixed(1)}</b></span>`)}</div>`;
  const overtime = (r) => (r.hours.overtimeMinutes
    ? html`${hrs(r.hours.overtimeMinutes)}${r.hours.unapprovedOvertimeMinutes ? html`<div><span class="badge s-failed" title="Not approved">${hrs(r.hours.unapprovedOvertimeMinutes)} unapproved</span></div>` : ''}`
    : html`<span class="muted">—</span>`);
  const who = (r) => html`<span class="row perf-who">${avatar(r.rider.name, 'sm')}<span><b>${r.rider.name}</b><span class="row wrap" style="gap:4px">${tagBadges(r.rider.tags)}</span></span></span>`;
  const table = (list) => html`<table class="table perf">
    <thead><tr><th class="c-rider">Rider</th><th class="c-rate">Rating</th><th class="c-crit hide-sm">Breakdown</th><th>Deliveries</th><th class="hide-sm">Failed · Incidents</th><th>Hours</th><th>Overtime</th></tr></thead>
    <tbody>${list.map((r) => html`<tr>
      <td class="p-who">${who(r)}</td>
      <td class="p-rate">${rating(r)}</td>
      <td class="hide-sm">${r.ratings.count ? breakdown(r) : html`<span class="muted">—</span>`}</td>
      <td data-label="Deliveries"><b>${r.deliveries}</b>${r.avgDeliveryMinutes != null ? html`<div class="muted sub">avg ${r.avgDeliveryMinutes} min</div>` : ''}</td>
      <td class="hide-sm">${r.failedDropoffs} · ${r.incidents}</td>
      <td data-label="Hours"><b>${hrs(r.hours.minutes)}</b><div class="muted sub">${r.hours.shifts} shift${r.hours.shifts === 1 ? '' : 's'}</div></td>
      <td data-label="Overtime">${overtime(r)}</td>
    </tr>`)}</tbody></table>`;
  const tiles = (list) => html`<div class="perf-tiles">${list.map((r) => html`<article class="perf-tile">
      <div class="row between" style="gap:8px">${who(r)}${rating(r)}</div>
      <dl class="perf-nums">
        <div><dt>Deliveries</dt><dd>${r.deliveries}</dd></div>
        <div><dt>Avg time</dt><dd>${r.avgDeliveryMinutes != null ? `${r.avgDeliveryMinutes} min` : '—'}</dd></div>
        <div><dt>Hours</dt><dd>${hrs(r.hours.minutes)}</dd></div>
        <div><dt>Failed</dt><dd>${r.failedDropoffs}</dd></div>
        <div><dt>Incidents</dt><dd>${r.incidents}</dd></div>
        <div><dt>Overtime</dt><dd>${overtime(r)}</dd></div>
      </dl>
      ${r.ratings.count ? breakdown(r) : ''}
    </article>`)}</div>`;

  const paint = () => {
    const list = rows();
    const rated = list.filter((r) => r.ratings.count);
    const avg = rated.length ? rated.reduce((s, r) => s + r.ratings.stars * r.ratings.count, 0) / rated.reduce((s, r) => s + r.ratings.count, 0) : null;
    el.innerHTML = String(html`
      <div class="page-head">
        <div><h1>Rider performance</h1><p>Last ${days} days</p></div>
        <div class="row wrap"><div class="seg" role="group" aria-label="Period">${PERIODS.map(([d, l]) => html`<button data-d="${d}" class="${days === d ? 'on' : ''}">${l}</button>`)}</div>${exportBtn()}</div>
      </div>
      <div class="stats" style="grid-template-columns:repeat(4,minmax(0,1fr))">
        <div class="card stat"><div class="k"><span class="dot s-delivered">${ic('star', 'sm')}</span>Average rating</div><div class="v">${avg ? avg.toFixed(1) : '—'}<small>${rated.reduce((s, r) => s + r.ratings.count, 0)} ratings</small></div></div>
        <div class="card stat"><div class="k"><span class="dot s-collected">${ic('checkCircle', 'sm')}</span>Deliveries</div><div class="v">${list.reduce((s, r) => s + r.deliveries, 0)}</div></div>
        <div class="card stat"><div class="k"><span class="dot s-pending">${ic('clock', 'sm')}</span>Hours worked</div><div class="v">${(list.reduce((s, r) => s + r.hours.minutes, 0) / 60).toFixed(0)}<small>h</small></div></div>
        <div class="card stat"><div class="k"><span class="dot s-failed">${ic('sos', 'sm')}</span>Incidents</div><div class="v">${list.reduce((s, r) => s + r.incidents, 0)}</div></div>
      </div>
      ${list.length ? html`<section class="card"><details class="card-more" data-sec="riders" ${closed.has('riders') ? '' : 'open'}>
        <summary class="card-head"><h2>Riders</h2><span class="row" style="gap:12px"><span class="muted">${list.length}</span>${ic('chevronDown', 'sm')}</span></summary>
        <div class="perf-bar">
          <div class="seg" role="group" aria-label="Layout">
            <button type="button" data-view="list" class="${view === 'list' ? 'on' : ''}" aria-pressed="${view === 'list'}">${ic('list', 'sm')} List</button>
            <button type="button" data-view="tiles" class="${view === 'tiles' ? 'on' : ''}" aria-pressed="${view === 'tiles'}">${ic('grid', 'sm')} Tiles</button>
          </div>
        </div>
        ${view === 'tiles' ? tiles(list) : table(list)}</details></section>` : html`<div class="card">${empty('chart', 'No riders yet')}</div>`}
      ${list.some((r) => r.comments.length) ? html`<section class="card" style="margin-top:20px"><details class="card-more" data-sec="feedback" ${closed.has('feedback') ? '' : 'open'}>
        <summary class="card-head"><h2>Recent client feedback</h2>${ic('chevronDown', 'sm')}</summary>
        <div class="list">${list.flatMap((r) => r.comments.map((c) => ({ ...c, rider: r.rider.name }))).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20).map((c) => html`
          <div class="list-item">${starsShow(c.stars)}<div class="grow"><b>${c.rider}</b> · <span class="mono">${c.ref}</span> · <span class="muted">${fmtDateTime(c.createdAt)}</span><div class="req-sub">“${c.comment}”</div></div></div>`)}</div></details></section>` : ''}`);
    el.querySelectorAll('details[data-sec]').forEach((d) => d.addEventListener('toggle', () => {
      if (d.open) closed.delete(d.dataset.sec); else closed.add(d.dataset.sec);
    }));
    el.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { view = b.dataset.view; localStorage.setItem(VIEW_KEY, view); paint(); }));
    el.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', async () => { days = +b.dataset.d; await load(); paint(); }));
    el.querySelector('[data-export]')?.addEventListener('click', () => {
      downloadXlsx(stamp('rider-performance'), {
        sheet: 'Rider performance',
        columns: [
          { header: 'Rider', width: 22, value: (r) => r.rider.name },
          { header: 'Ratings', width: 9, value: (r) => r.ratings.count },
          { header: 'Average stars', width: 12, value: (r) => r.ratings.stars },
          { header: 'Professionalism', width: 14, value: (r) => r.ratings.professionalism },
          { header: 'Timeliness', width: 11, value: (r) => r.ratings.timeliness },
          { header: 'Communication', width: 14, value: (r) => r.ratings.communication },
          { header: 'Handling', width: 10, value: (r) => r.ratings.handling },
          { header: 'Deliveries', width: 10, value: (r) => r.deliveries },
          { header: 'Avg delivery (min)', width: 16, value: (r) => r.avgDeliveryMinutes },
          { header: 'Failed drop-offs', width: 14, value: (r) => r.failedDropoffs },
          { header: 'Incidents', width: 10, value: (r) => r.incidents },
          { header: 'Hours', width: 8, value: (r) => Math.round((r.hours.minutes / 60) * 100) / 100 },
          { header: 'Overtime (h)', width: 12, value: (r) => Math.round((r.hours.overtimeMinutes / 60) * 100) / 100 },
          { header: 'Approved overtime (h)', width: 18, value: (r) => Math.round((r.hours.approvedOvertimeMinutes / 60) * 100) / 100 },
        ],
        rows: list,
      });
      toast('Exported to Excel');
    });
  };
  paint();
}
