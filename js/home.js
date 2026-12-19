import { accordionItem, cardImage, esc, formatDate, loadData, openCard } from './site.js';

const GROUPS = [
  { action: 'banned', label: 'Banned' },
  { action: 'unbanned', label: 'Unbanned' },
  { action: 'added', label: 'New Game Changers' },
  { action: 'removed', label: 'No longer Game Changers' },
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const FAQ = [
  [
    'What does it mean for a card to be banned in Commander?',
    `<p>A banned card can't be in your deck, and it can't be your commander. Wizards of the Coast has managed the Commander banned list since September 2024, working with the Commander Format Panel. Before that, the list was run by the Commander Rules Committee.</p>`,
  ],
  [
    'What are Game Changers?',
    `<p>Game Changers are cards that Wizards considers strong enough to change what kind of game you're playing. They're part of the Commander Brackets system, which was introduced in February 2025 to help players find games at a similar power level. The lower brackets limit how many Game Changers a deck can include. For the current limits, see the most recent Brackets announcement on the <a href="announcements.html">Announcements</a> page.</p>`,
  ],
  [
    'Why do some bans have no exact date?',
    `<p>Most of the banned list comes from the Commander Rules Committee, which ran the format until September 2024. Its banned list on <a href="https://mtgcommander.net/index.php/banned-list/" target="_blank" rel="noopener">mtgcommander.net</a> records the month of each ban, and its posts from 2020 onward give exact dates. Cards from the earliest lists, along with every ante and Conspiracy card, have no recorded date.</p>`,
  ],
  [
    'Where does this information come from?',
    `<p>Changes and reasoning since September 2024 come from the Commander announcements on <a href="https://magic.wizards.com/en/news/announcements" target="_blank" rel="noopener">magic.wizards.com</a>. Earlier history comes from the Commander Rules Committee's site, <a href="https://mtgcommander.net" target="_blank" rel="noopener">mtgcommander.net</a>. Which cards are currently banned or Game Changers, plus all card images, comes from <a href="https://scryfall.com" target="_blank" rel="noopener">Scryfall</a>. Every day the site checks the announcements against Scryfall and updates when anything changes.</p>`,
  ],
];

document.getElementById('faq-list').innerHTML = FAQ.map(([q, a]) => accordionItem(esc(q), a)).join('');

// Hero: the newest banned-list changes (bans and unbans only), up to three
// card images fanned out at slight angles.
function renderShowcase(timeline, all) {
  const box = document.getElementById('showcase');
  const isBan = (c) => c.action === 'banned' || c.action === 'unbanned';
  const newest = timeline.articles.find((a) => a.changes.some(isBan))?.date;
  if (!newest) { box.hidden = true; return; }
  const articles = timeline.articles.filter((a) => a.date === newest && a.changes.some(isBan));
  const seen = new Set();
  const changes = articles.flatMap((a) => a.changes.filter(isBan)).filter((c) => !seen.has(c.card) && seen.add(c.card) && all.cards[c.card]);
  const shown = changes.slice(0, 3);
  const label = { banned: 'Banned', unbanned: 'Unbanned' };
  const cardsEl = box.querySelector('.showcase-cards');
  cardsEl.dataset.count = shown.length;
  cardsEl.innerHTML = shown
    .map((c, i) => {
      const card = all.cards[c.card];
      return `<button class="showcase-card" style="--i:${i}" data-card="${esc(c.card)}" aria-label="${esc(c.card)}, ${label[c.action].toLowerCase()}">
        ${cardImage(card, { lazy: false })}
        <span class="chip ${c.action}">${label[c.action]}</span>
      </button>`;
    })
    .join('');
  const more = changes.length - shown.length;
  box.querySelector('.showcase-caption').innerHTML = `
    <span class="showcase-label">Latest banned list update</span>
    ${articles.map((a) => `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(formatDate(newest))}<span aria-hidden="true">&nbsp;↗</span></a>`).slice(0, 1).join('')}
    ${more > 0 ? `<a href="timeline.html?show=banned">+${more} more →</a>` : ''}`;
  cardsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-card]');
    const card = btn && all.cards[btn.dataset.card];
    if (card) openCard(card, card.commanderLegality === 'banned' ? 'banlist' : 'gameChangers');
  });
}

const latestBody = document.getElementById('latest-body');
try {
  const [ban, gc, timeline, all] = await Promise.all(['banlist', 'game-changers', 'timeline', 'cards'].map(loadData));
  document.querySelector('[data-stat=banned]').textContent = ban.count;
  document.querySelector('[data-stat=gc]').textContent = gc.count;

  // Announcements on the newest date (Wizards often posts a banned list and a
  // Brackets update together).
  const withChanges = timeline.articles.filter((a) => a.changes.length);
  const newest = withChanges[0]?.date;
  if (newest) {
    const [ny, nm, nd] = newest.split('-').map(Number);
    document.querySelector('[data-stat=last]').textContent = new Date(ny, nm - 1, nd || 1).toLocaleDateString('en-US', nd ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', year: 'numeric' });
  }
  const latest = withChanges.filter((a) => a.date === newest);

  renderShowcase(timeline, all);

  // One panel for the newest date: what changed, grouped, as small card images.
  const changes = latest.flatMap((a) => a.changes);
  const [y, m, d] = (newest ?? '').split('-');
  latestBody.innerHTML = `
    <header class="latest-head">
      ${newest ? `<div class="tl-date"><span class="tl-day">${d ? Number(d) : MONTHS[Number(m) - 1]}</span><span class="tl-mon">${d ? `${MONTHS[Number(m) - 1]} ` : ''}${y}</span></div>` : ''}
      <div class="latest-sources">
        ${latest.map((a) => `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.title)}<span aria-hidden="true"> ↗</span></a>`).join('')}
      </div>
      <a class="latest-more" href="timeline.html">Full timeline →</a>
    </header>
    ${GROUPS.map((g) => ({ ...g, cards: [...new Set(changes.filter((c) => c.action === g.action).map((c) => c.card))] }))
      .filter((g) => g.cards.length)
      .map(
        (g) => `
      <div class="latest-group ${g.action}">
        <h6 class="tl-group-label"><i></i>${esc(g.label)}<span>${g.cards.length}</span></h6>
        <div class="latest-cards">
          ${g.cards
            .map((n) => {
              const card = all.cards[n];
              const img = card?.image.small ?? card?.image.normal;
              return `<button class="latest-card" data-card="${esc(n)}" title="${esc(n)}">${img ? cardImage(card, { src: img, alt: n, cls: '' }) : esc(n)}</button>`;
            })
            .join('')}
        </div>
      </div>`,
      )
      .join('')}`;

  latestBody.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-card]');
    const card = chip && all.cards[chip.dataset.card];
    if (card) openCard(card, card.commanderLegality === 'banned' ? 'banlist' : 'gameChangers');
  });
} catch (err) {
  latestBody.innerHTML = `<p class="muted">Couldn't load the data: ${esc(err.message)}</p>`;
}

// Countdown to the next update date Wizards announced. Wizards gives only the
// date; its Commander announcements have gone up at 8:00 AM Pacific, so that's
// the target, shown in the visitor's own time zone.
const SHORT = { month: 'short', day: 'numeric' };
const LONG = { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' };
const RELEASE_HOUR = 8; // Pacific time
const DAY = 864e5;

// Minutes Pacific time is ahead of UTC at a moment (-480 in winter, -420 in
// summer), so the target follows daylight saving.
const pacificParts = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
});
function pacificOffset(ms) {
  const p = Object.fromEntries(pacificParts.formatToParts(ms).map((x) => [x.type, Number(x.value)]));
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms) / 6e4;
}
// The moment an update dated `iso` is expected: 8:00 AM Pacific that day.
function releaseAt(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, RELEASE_HOUR);
  return new Date(guess - pacificOffset(guess) * 6e4);
}

try {
  const schedule = await loadData('schedule');
  const box = document.getElementById('countdown');
  if (!schedule.dates.length) throw new Error('no dates');

  // The schedule as periods: from the announcement that set it to the first
  // date, then from each date to the next. Each becomes one bar segment,
  // as wide as the time it covers.
  const stops = [releaseAt(schedule.source.date), ...schedule.dates.map(releaseAt)];
  const periods = stops.slice(1).map((end, i) => ({ start: stops[i], end }));
  const units = Object.fromEntries([...box.querySelectorAll('[data-unit]')].map((el) => [el.dataset.unit, el]));
  const label = box.querySelector('.countdown-label');
  const when = box.querySelector('.countdown-when');
  const track = box.querySelector('.cd-track');
  const source = box.querySelector('.countdown-source');
  source.href = schedule.source.url;
  source.innerHTML = `From the ${esc(formatDate(schedule.source.date))} announcement<span aria-hidden="true">&nbsp;↗</span>`;
  const fmt = (d) => d.toLocaleDateString('en-US', SHORT);

  let shownNext;
  const tick = () => {
    const now = new Date();
    // Stay on an update for 12 hours after its expected time, then move on.
    const nextIdx = periods.findIndex((p) => p.end.getTime() + DAY / 2 > now);
    const next = periods[nextIdx];
    if (nextIdx !== shownNext) {
      shownNext = nextIdx;
      track.innerHTML = periods
        .map((p, i) => {
          const state = i < nextIdx || nextIdx === -1 ? 'past' : i === nextIdx ? 'current' : 'future';
          const days = Math.round((p.end - p.start) / DAY);
          return `<li class="${state}" style="--days:${days}">
            <span class="bar"><i></i></span>
            <span class="dates">${i === 0 ? `<time datetime="${schedule.source.date}">${fmt(p.start)}</time>` : ''}<time class="end" datetime="${schedule.dates[i]}">${fmt(p.end)}</time></span>
          </li>`;
        })
        .join('');
      label.textContent = next ? 'Next scheduled update' : 'No further updates scheduled yet';
      when.innerHTML = next
        ? `${esc(next.end.toLocaleString('en-US', LONG))}<small>Expected time: Wizards gives only the date, and its announcements have gone up at 8:00 AM Pacific.</small>`
        : '';
      box.classList.toggle('done', !next);
    }
    if (!next) return;
    const fill = Math.min(1, Math.max(0, (now - next.start) / (next.end - next.start)));
    track.querySelector('li.current .bar i')?.style.setProperty('width', `${(fill * 100).toFixed(3)}%`);
    const left = Math.max(0, next.end - now);
    if (left === 0) {
      box.classList.add('today');
      label.textContent = 'Scheduled update due now';
    }
    const parts = { d: Math.floor(left / DAY), h: Math.floor(left / 36e5) % 24, m: Math.floor(left / 6e4) % 60, s: Math.floor(left / 1e3) % 60 };
    for (const [k, v] of Object.entries(parts)) units[k].textContent = k === 'd' ? v : String(v).padStart(2, '0');
  };
  tick();
  setInterval(tick, 1000);
} catch {
  // No schedule yet: drop the countdown.
  document.getElementById('countdown').hidden = true;
}
