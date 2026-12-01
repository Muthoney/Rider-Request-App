import { api } from '../api.js';
import {
  html, ic, statusBadge, categoryBadge, urgentBadge, avatar, timeAgo, fmtDateTime, greeting, firstName, empty, routeMini, tagBadges,
  canRequest, readOnlyChip, isUpcoming, scheduleBadge,
} from '../ui.js';

const STAFF = ['admin', 'manager', 'dispatcher'];

export async function render(el, ctx) {
  const staff = STAFF.includes(ctx.user.role);
  const load = () => Promise.all([
    api.get('/api/stats'),
    api.get('/api/requests?status=open'),
  ]);
  let [stats, { requests }] = await load();

  const queueItem = (r) => html`
    <a class="list-item" href="#/requests/${r.id}">
      <span class="stop-n" style="display:grid;place-items:center;width:38px;height:38px;border-radius:12px;background:var(--surface-3)">${ic(r.category === 'triangle' ? 'triangle' : r.category === 'finance' ? 'coins' : 'box')}</span>
      <div class="grow">
        <div class="row wrap" style="gap:6px"><span class="req-title">${r.title}</span>${urgentBadge(r.priority)}${categoryBadge(r.category)}${scheduleBadge(r)}</div>
        <div class="req-sub"><span class="mono">${r.ref}</span>·<span>${r.dropoffs.length} drop-off${r.dropoffs.length > 1 ? 's' : ''}</span>·<span>${r.scheduledAt ? `Pickup ${fmtDateTime(r.scheduledAt)}` : `Requested ${timeAgo(r.createdAt)}`}</span></div>
      </div>
      ${ic('chevronRight', 'sm')}
    </a>`;

  const movingCard = (moving) => html`
    <section class="card">
      <div class="card-head"><h2>On the move</h2></div>
      ${moving.length ? html`<div class="grid g-2" style="padding:16px">${moving.map((r) => html`
        <a class="req-card ${r.priority === 'urgent' ? 'urgent' : ''} cat-${r.category}" href="#/requests/${r.id}">
          <div class="row between"><span class="mono muted">${r.ref}</span>${statusBadge(r.status)}</div>
          <b>${r.title}</b>
          ${routeMini(r, 1)}
          <div class="row" style="gap:8px">${avatar(r.rider?.name, 'sm')}<span class="muted" style="font-size:13px">${r.rider?.name}</span></div>
        </a>`)}</div>`
      : empty('bike', 'Nothing on the road')}
    </section>`;

  /** Requester home: one big call to action, WhatsApp import, then their deliveries. */
  const requesterHtml = () => {
    const s = stats.byStatus;
    const queue = requests.filter((r) => r.status === 'pending').slice(0, 6);
    const moving = requests.filter((r) => r.status !== 'pending').slice(0, 6);
    const upcoming = requests.filter(isUpcoming).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)).slice(0, 5);
    return html`
    <div class="page-head">
      <div>
        <h1>${greeting()}, ${firstName(ctx.user.name)}</h1>
        <p>${new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      </div>
    </div>

    <section class="cta-hero" aria-label="Request a delivery">
      <div class="cta-copy">
        <h2>Need something delivered?</h2>
        <p>Add the pickup and drop-offs. A rider takes it from there.</p>
      </div>
      <div class="cta-actions">
        <a class="cta-btn" href="#/requests/new">${ic('plus', 'lg')}<span>Request a delivery</span></a>
        <div class="cta-links">
          <a href="#/requests/new?schedule=1">${ic('calendarPlus', 'sm')} Schedule for later</a>
          <a href="#/requests/new?import=1">${ic('whatsapp', 'sm')} Import from WhatsApp</a>
        </div>
      </div>
    </section>

    <div class="stats four">
      <div class="card stat hero">
        <div class="k"><span class="dot">${ic('clock', 'sm')}</span>Waiting for a rider</div>
        <div class="v">${s.pending || 0}</div>
      </div>
      <div class="card stat">
        <div class="k"><span class="dot s-scheduled">${ic('calendar', 'sm')}</span>Scheduled</div>
        <div class="v">${stats.scheduled || 0}</div>
      </div>
      <div class="card stat">
        <div class="k"><span class="dot s-collected">${ic('package', 'sm')}</span>In transit</div>
        <div class="v">${s.collected || 0}</div>
      </div>
      <div class="card stat">
        <div class="k"><span class="dot s-delivered">${ic('checkCircle', 'sm')}</span>Delivered today</div>
        <div class="v">${stats.deliveredToday}</div><div class="s">${s.delivered || 0} all time</div>
      </div>
    </div>

    <div class="grid g-main-wide">
      <div class="stack">
        <section class="card">
          <div class="card-head">
            <h2>Unassigned</h2>
            <a class="btn sm ghost" href="#/requests?status=pending">View all ${ic('chevronRight', 'sm')}</a>
          </div>
          ${queue.length ? html`<div class="list">${queue.map(queueItem)}</div>`
            : empty('checkCircle', 'All assigned')}
        </section>
        ${movingCard(moving)}
      </div>
      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>Upcoming</h2><a class="btn sm ghost" href="#/requests?status=scheduled">All ${ic('chevronRight', 'sm')}</a></div>
          ${upcoming.length ? html`<div class="list">${upcoming.map((r) => html`
            <a class="list-item" href="#/requests/${r.id}">
              <span class="date-chip"><b>${new Date(r.scheduledAt).getDate()}</b><small>${new Date(r.scheduledAt).toLocaleDateString([], { month: 'short' })}</small></span>
              <div class="grow"><span class="req-title">${r.title}</span><div class="req-sub"><span class="mono">${r.ref}</span>·${fmtDateTime(r.scheduledAt)}${r.rider ? html`·${r.rider.name}` : ''}</div></div>
              ${statusBadge(r.status)}
            </a>`)}</div>`
          : html`<div class="card-body muted" style="font-size:13px">None booked</div>`}
        </section>
      </div>
    </div>`;
  };

  const paint = () => {
    if (!staff) {
      el.innerHTML = String(requesterHtml());
      return;
    }
    const s = stats.byStatus;
    const queue = requests.filter((r) => r.status === 'pending').slice(0, 6);
    const moving = requests.filter((r) => r.status !== 'pending').slice(0, 6);
    const onShift = stats.riders.filter((r) => r.onShift).length;
    el.innerHTML = String(html`
    <div class="page-head">
      <div>
        <h1>${greeting()}, ${firstName(ctx.user.name)}</h1>
        <p>${new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })} · ${onShift} of ${stats.riders.length} riders on shift</p>
      </div>
      <div class="row wrap">
        ${ctx.user.role === 'manager' ? readOnlyChip() : ''}
        <a class="btn" href="#/dispatch">${ic('board', 'sm')} Dispatch</a>
        ${canRequest(ctx.user) ? html`<a class="btn" href="#/requests/new?schedule=1">${ic('calendarPlus', 'sm')} Schedule</a>
          <a class="btn primary" href="#/requests/new">${ic('plus', 'sm')} New request</a>` : ''}
      </div>
    </div>

    <div class="stats">
      <div class="card stat hero">
        <div class="k"><span class="dot">${ic('clock', 'sm')}</span>Waiting for a rider</div>
        <div class="v">${s.pending || 0}</div>
        <div class="s">${stats.reservedWaiting ? `${stats.reservedWaiting} reserved` : ''}</div>
      </div>
      <div class="card stat">
        <div class="k"><span class="dot s-assigned">${ic('bike', 'sm')}</span>Assigned</div>
        <div class="v">${s.assigned || 0}</div>
      </div>
      <div class="card stat">
        <div class="k"><span class="dot s-collected">${ic('package', 'sm')}</span>In transit</div>
        <div class="v">${s.collected || 0}</div>
      </div>
      <div class="card stat">
        <div class="k"><span class="dot s-delivered">${ic('checkCircle', 'sm')}</span>Delivered today</div>
        <div class="v">${stats.deliveredToday}</div><div class="s">${s.delivered || 0} all time</div>
      </div>
      <div class="card stat">
        <div class="k"><span class="dot p-urgent">${ic('flag', 'sm')}</span>Urgent open</div>
        <div class="v">${stats.urgentOpen}</div>
        <div class="s">${stats.avgMinutes ? `Avg. ${stats.avgMinutes} min (7d)` : ''}</div>
      </div>
    </div>

    <div class="grid g-main-wide">
      <div class="stack">
        <section class="card">
          <div class="card-head">
            <h2>Priority queue</h2>
            <a class="btn sm ghost" href="#/requests?status=pending">View all ${ic('chevronRight', 'sm')}</a>
          </div>
          ${queue.length ? html`<div class="list">${queue.map(queueItem)}</div>`
          : empty('checkCircle', 'Queue is clear')}
        </section>
        ${movingCard(moving)}
      </div>

      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>Riders</h2><a class="btn sm ghost" href="#/shifts">Shifts</a></div>
          <div class="list">${stats.riders.map((r) => html`
            <div class="list-item">
              ${avatar(r.name)}
              <div class="grow">
                <div class="row" style="gap:6px"><b>${r.name}</b>${tagBadges(r.tags)}</div>
                <div class="req-sub"><span class="${r.onShift ? 'onshift' : 'offshift'}"></span>${r.onShift ? 'On shift' : 'Off shift'} · ${r.openJobs} open · ${r.doneToday} done today</div>
                <div class="load"><i style="width:${Math.min(100, r.openJobs * 25)}%"></i></div>
              </div>
            </div>`)}</div>
        </section>
      </div>
    </div>`);
  };
  paint();
  ctx.poll(async () => {
    try { [stats, { requests }] = await load(); if (ctx.isCurrent()) { paint(); ctx.refreshBadges(); } } catch {}
  }, 30000);
}
