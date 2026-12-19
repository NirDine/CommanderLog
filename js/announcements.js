import { ACTION_LABEL, KIND_LABEL, accordionItem, esc, formatDate, loadData, openCard, setUrlParams, urlParam } from './site.js';
const root = document.getElementById('timeline');

const chip = (name, cls, label, all) =>
  all.cards[name]
    ? `<button class="chip ${cls}" data-card="${esc(name)}">${esc(label)}</button>`
    : `<span class="chip ${cls}">${esc(label)}</span>`;

try {
  const [timeline, all] = await Promise.all([loadData('timeline'), loadData('cards')]);

  root.innerHTML = timeline.articles
    .map((a, i) => {
      const groups = ['banned', 'unbanned', 'added', 'removed']
        .map((action) => {
          const cards = a.changes.filter((c) => c.action === action);
          if (!cards.length) return '';
          return `<div><h6>${esc(ACTION_LABEL[action])}</h6><div class="change-row">${cards.map((c) => chip(c.card, action, c.card, all)).join('')}</div></div>`;
        })
        .join('');
      const discussed = a.discussed.length
        ? `<div><h6>Also discussed</h6><div class="change-row">${a.discussed.map((n) => chip(n, '', n, all)).join('')}</div></div>`
        : '';
      const body = `
        ${groups || '<p class="muted">No cards were added to or removed from either list in this announcement.</p>'}
        ${discussed}
        <a href="${esc(a.url)}" target="_blank" rel="noopener">${a.kind === 'rc' ? 'Read it on mtgcommander.net' : 'Read the full announcement on magic.wizards.com'} →</a>`;
      const title = `
        <span class="faq-title">
          <span class="kind-tag">${esc(KIND_LABEL[a.kind] ?? a.kind)}</span>
          ${esc(a.title)}
          <small>${esc(formatDate(a.date))} · ${a.changes.length} change${a.changes.length === 1 ? '' : 's'}</small>
        </span>`;
      return `<div data-kind="${esc(a.kind)}">${accordionItem(title, body, { open: i === 0 })}</div>`;
    })
    .join('');

  root.addEventListener('click', (e) => {
    const c = e.target.closest('[data-card]');
    const card = c && all.cards[c.dataset.card];
    if (card) openCard(card, card.commanderLegality === 'banned' ? 'banlist' : 'gameChangers');
  });

  const filters = [...document.querySelectorAll('[data-kind].filter')];
  const TYPE = { banlist: 'banned', brackets: 'brackets', rc: 'rules-committee' };
  const select = (f) => {
    for (const o of filters) o.setAttribute('aria-pressed', o === f);
    for (const item of root.children) item.hidden = f.dataset.kind !== 'all' && item.dataset.kind !== f.dataset.kind;
    setUrlParams({ type: TYPE[f.dataset.kind] ?? '' });
  };
  for (const f of filters) f.addEventListener('click', () => select(f));
  const wanted = Object.keys(TYPE).find((k) => TYPE[k] === urlParam('type'));
  if (wanted) select(filters.find((f) => f.dataset.kind === wanted));
} catch (err) {
  root.innerHTML = `<p class="muted">Couldn't load the data: ${esc(err.message)}</p>`;
}
