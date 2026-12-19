// Visual timeline: one panel per date, cards grouped by what changed.

import { cardImage, esc, loadData, openCard, setUrlParams, urlParam } from './site.js';

const GROUPS = [
  { action: 'banned', label: 'Banned', short: 'banned', list: 'banlist' },
  { action: 'unbanned', label: 'Unbanned', short: 'unbanned', list: 'banlist' },
  { action: 'added', label: 'New Game Changers', short: 'Game Changers', list: 'gameChangers' },
  { action: 'removed', label: 'No longer Game Changers', short: 'removed from Game Changers', list: 'gameChangers' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Calendar block for "2026-12-14", "2010-06" or null. */
function dateBlock(date) {
  if (!date) return `<div class="tl-date tl-date--none" aria-label="Date not recorded"><span class="tl-day">?</span><span class="tl-mon">No date</span></div>`;
  const [y, m, d] = date.split('-');
  const month = MONTHS[Number(m) - 1];
  const label = d ? `${MONTHS_LONG[Number(m) - 1]} ${Number(d)}, ${y}` : `${MONTHS_LONG[Number(m) - 1]} ${y}`;
  return d
    ? `<div class="tl-date" aria-label="${label}"><span class="tl-day">${Number(d)}</span><span class="tl-mon">${month} ${y}</span></div>`
    : `<div class="tl-date tl-date--month" aria-label="${label}"><span class="tl-day">${month}</span><span class="tl-mon">${y}</span></div>`;
}

const root = document.getElementById('tl');
const count = document.querySelector('.result-count');

try {
  const [timeline, all] = await Promise.all([loadData('timeline'), loadData('cards')]);

  // Merge announcements published on the same date into one stop.
  const stops = [];
  for (const a of timeline.articles) {
    if (!a.changes.length) continue;
    let stop = stops.at(-1);
    if (!stop || stop.date !== a.date) stops.push((stop = { date: a.date, sources: [], changes: [] }));
    stop.sources.push({ title: a.title, url: a.url });
    for (const c of a.changes) if (!stop.changes.some((x) => x.card === c.card && x.action === c.action)) stop.changes.push(c);
  }

  const yearOf = (date) => (date ? date.slice(0, 4) : null);
  const perYear = new Map();
  for (const s of stops) perYear.set(yearOf(s.date), (perYear.get(yearOf(s.date)) ?? 0) + s.changes.length);

  const tile = (name) => {
    const card = all.cards[name];
    return `<button class="tl-card" data-card="${esc(name)}" title="${esc(name)}">
      ${card?.image.normal ? cardImage(card) : '<span class="mtg-img"></span>'}
      <span class="tl-name">${esc(name)}</span>
    </button>`;
  };

  let lastYear;
  root.innerHTML = stops
    .map((s) => {
      const year = yearOf(s.date);
      const divider =
        year !== lastYear
          ? `<div class="tl-year" data-year="${esc(year ?? 'undated')}">
               <h2>${esc(year ?? 'Undated')}</h2>
               <span class="tl-year-rule"></span>
               <span class="tl-year-count">${perYear.get(year)} changes</span>
             </div>`
          : '';
      lastYear = year;

      const groups = GROUPS.map((g) => ({ ...g, cards: s.changes.filter((c) => c.action === g.action).map((c) => c.card).sort((a, b) => a.localeCompare(b)) })).filter(
        (g) => g.cards.length,
      );

      return `${divider}
        <article class="tl-stop element">
          <header class="tl-head">
            ${dateBlock(s.date)}
            <div class="tl-meta">
              <div class="tl-sources">${s.sources
                .map((src) => `<a href="${esc(src.url)}" target="_blank" rel="noopener">${esc(src.title)}<span aria-hidden="true"> ↗</span></a>`)
                .join('')}</div>
              <div class="tl-summary">${groups
                .map((g) => `<span class="tl-count ${g.action}" data-list="${g.list}"><i></i>${g.cards.length} ${esc(g.short)}</span>`)
                .join('')}</div>
            </div>
          </header>
          ${groups
            .map(
              (g) => `
            <section class="tl-group ${g.action}" data-list="${g.list}">
              <h3 class="tl-group-label"><i></i>${esc(g.label)}<span>${g.cards.length}</span></h3>
              <div class="tl-cards">${g.cards.map(tile).join('')}</div>
            </section>`,
            )
            .join('')}
        </article>`;
    })
    .join('');

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('.tl-card');
    const card = btn && all.cards[btn.dataset.card];
    if (card) openCard(card, card.commanderLegality === 'banned' ? 'banlist' : 'gameChangers');
  });

  // Filter by list: hide the other list's groups and summary counts, then any
  // date or year left empty.
  const filters = [...document.querySelectorAll('.filter[data-list]')];
  const apply = (list) => {
    let shown = 0;
    const show = (el) => list === 'all' || el.dataset.list === list;
    for (const stop of root.querySelectorAll('.tl-stop')) {
      let visible = 0;
      for (const el of stop.querySelectorAll('.tl-count')) el.hidden = !show(el);
      for (const g of stop.querySelectorAll('.tl-group')) {
        g.hidden = !show(g);
        if (!g.hidden) visible += g.querySelectorAll('.tl-card').length;
      }
      stop.hidden = visible === 0;
      shown += visible;
    }
    for (const y of root.querySelectorAll('.tl-year')) {
      let next = y.nextElementSibling;
      let any = false;
      while (next && !next.classList.contains('tl-year')) {
        if (!next.hidden) any = true;
        next = next.nextElementSibling;
      }
      y.hidden = !any;
    }
    count.textContent = `${shown} changes`;
  };
  const SHOW = { banlist: 'banned', gameChangers: 'game-changers' };
  const select = (f) => {
    for (const o of filters) o.setAttribute('aria-pressed', o === f);
    setUrlParams({ show: SHOW[f.dataset.list] ?? '' });
    apply(f.dataset.list);
  };
  for (const f of filters) f.addEventListener('click', () => select(f));
  const wanted = Object.keys(SHOW).find((k) => SHOW[k] === urlParam('show')) ?? 'all';
  select(filters.find((f) => f.dataset.list === wanted) ?? filters[0]);
} catch (err) {
  root.innerHTML = `<p class="muted">Couldn't load the timeline: ${esc(err.message)}</p>`;
}
