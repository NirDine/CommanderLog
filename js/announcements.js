import { ACTION_LABEL, KIND_LABEL, accordionItem, esc, formatDate, loadData, openCard, setUrlParams, urlParam } from './site.js';
import { STOP, tokens } from './search-core.js';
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

  // Commander Format Panel, as named in the newest announcement that lists it.
  if (timeline.panel) {
    const { members, source } = timeline.panel;
    const SITE = { 'bsky.app': 'Bluesky', 'x.com': 'X', 'twitter.com': 'X' };
    document.getElementById('panel-members').innerHTML = members
      .map((m) => {
        if (!m.url) return `<li><span>${esc(m.name)}</span></li>`;
        const site = SITE[new URL(m.url).hostname.replace(/^www\./, '')] ?? new URL(m.url).hostname;
        return `<li><a href="${esc(m.url)}" target="_blank" rel="noopener nofollow">${esc(m.name)}<small>${esc(site)}&nbsp;↗</small></a></li>`;
      })
      .join('');
    document.getElementById('panel-source').innerHTML = `As listed in <a href="${esc(source.url)}" target="_blank" rel="noopener">${esc(source.title)}</a>.`;
  } else document.getElementById('panel-members').closest('.people-section').hidden = true;

  root.addEventListener('click', (e) => {
    const c = e.target.closest('[data-card]');
    const card = c && all.cards[c.dataset.card];
    if (card) openCard(card, card.commanderLegality === 'banned' ? 'banlist' : 'gameChangers');
  });

  const filters = [...document.querySelectorAll('[data-kind].filter')];
  let kind = 'all';
  const TYPE = { banlist: 'banned', brackets: 'brackets', rc: 'rules-committee' };
  const select = (f) => {
    for (const o of filters) o.setAttribute('aria-pressed', o === f);
    kind = f.dataset.kind;
    for (const item of root.children) item.hidden = kind !== 'all' && item.dataset.kind !== kind;
    setUrlParams({ type: TYPE[kind] ?? '' });
    runSearch();
  };
  for (const f of filters) f.addEventListener('click', () => select(f));
  const wanted = Object.keys(TYPE).find((k) => TYPE[k] === urlParam('type'));
  if (wanted) select(filters.find((f) => f.dataset.kind === wanted));
} catch (err) {
  root.innerHTML = `<p class="muted">Couldn't load the data: ${esc(err.message)}</p>`;
}

// ----- Search inside the announcements -----
// Uses data/search.json, a word index built from every stored article (see
// scripts/build-search.js). It says which articles mention something and
// where, then links to the original; the site never shows the article text.

const box = document.getElementById('article-search');
const results = document.getElementById('search-results');
const count = document.getElementById('search-count');
let index = null;
let indexLoading = null;
const loadIndex = () => (indexLoading ??= loadData('search').then((i) => (index = i)));
const currentKind = () => document.querySelector('[data-kind].filter[aria-pressed="true"]')?.dataset.kind ?? 'all';

// Units (article sections) containing a word. The last word of the query also
// matches longer words while you type ("hybr" finds "hybrid").
function unitsFor(word, isLast) {
  const exact = index.words[word];
  if (exact || !isLast || word.length < 3) return new Map(exact ?? []);
  const merged = new Map();
  for (const [w, list] of Object.entries(index.words))
    if (w.startsWith(word)) for (const [u, c] of list) merged.set(u, (merged.get(u) ?? 0) + c);
  return merged;
}

function search(query) {
  const words = tokens(query).filter((t) => !STOP.has(t));
  if (!words.length) return null;
  const perWord = words.map((w, i) => unitsFor(w, i === words.length - 1 && !/\s$/.test(query)));
  // Adjacent query words must also be adjacent in the text, when the index
  // knows the exact pair; that makes "hybrid mana" a phrase search.
  const phrases = words.slice(1).map((w, i) => index.pairs[`${words[i]} ${w}`]).filter(Boolean).map((l) => new Map(l));
  const byDoc = new Map();
  for (const [u, c0] of perWord[0]) {
    if (!perWord.every((m) => m.has(u))) continue;
    const exactPhrase = words.length > 1 && phrases.length === words.length - 1 && phrases.every((m) => m.has(u));
    const hits = exactPhrase ? Math.min(...phrases.map((m) => m.get(u))) : Math.min(c0, ...perWord.map((m) => m.get(u)));
    const [d, heading] = index.units[u];
    const r = byDoc.get(d) ?? { doc: index.docs[d], hits: 0, phrase: false, headings: [] };
    r.hits += hits;
    r.phrase ||= exactPhrase;
    if (heading && !r.headings.includes(heading)) r.headings.push(heading);
    byDoc.set(d, r);
  }
  // Newest first, like the rest of the page.
  return [...byDoc.values()].sort((a, b) => (b.doc.date ?? '').localeCompare(a.doc.date ?? ''));
}

function render(query, found) {
  const shown = found.filter((r) => currentKind() === 'all' || r.doc.kind === currentKind());
  count.textContent = `${shown.length} article${shown.length === 1 ? '' : 's'}`;
  // A text fragment link scrolls to and highlights the words on the original
  // page, in browsers that support it; others simply open the article.
  const jump = (url) => `${url}#:~:text=${encodeURIComponent(query.trim())}`;
  results.innerHTML = shown.length
    ? `<ol class="search-list">${shown
        .map(
          (r) => `<li class="search-hit element">
          <span class="kind-tag">${esc(KIND_LABEL[r.doc.kind] ?? r.doc.kind)}</span>
          <a class="search-title" href="${esc(jump(r.doc.url))}" target="_blank" rel="noopener">${esc(r.doc.title)}<span aria-hidden="true">&nbsp;↗</span></a>
          <span class="search-meta">${esc(formatDate(r.doc.date))} · ${r.hits} mention${r.hits === 1 ? '' : 's'}${r.phrase || query.trim().split(/\s+/).length < 2 ? '' : ' (words found apart)'}</span>
          ${r.headings.length ? `<span class="search-where">Under ${r.headings.slice(0, 4).map((h) => `<b>${esc(h)}</b>`).join(', ')}${r.headings.length > 4 ? ` and ${r.headings.length - 4} more` : ''}</span>` : ''}
        </li>`,
        )
        .join('')}</ol>`
    : `<p class="muted search-empty">No announcement mentions “${esc(query.trim())}”.</p>`;
}

let timer;
async function runSearch() {
  const query = box.value;
  // A word still being typed counts only from three characters, like the
  // first word: "hybrid m" keeps showing the results for "hybrid".
  const typing = /(\S+)$/.exec(query)?.[1] ?? '';
  if (/\S\s+\S+$/.test(query) && typing.length < 3) return;
  // Nothing happens until there are at least three characters to search for.
  const longEnough = query.trim().length >= 3;
  const active = longEnough && Boolean(tokens(query).filter((t) => !STOP.has(t)).length);
  results.hidden = !active;
  root.hidden = active;
  if (!active) {
    // Only very common words ("what is the"): say so rather than silently ignoring them.
    count.textContent = longEnough ? 'Try a more specific word' : '';
    setUrlParams({ q: '' });
    return;
  }
  setUrlParams({ q: query.trim() });
  await loadIndex();
  render(query, search(query) ?? []);
}

box.addEventListener('focus', loadIndex, { once: true });
box.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(runSearch, 120); });
if (urlParam('q')) { box.value = urlParam('q'); runSearch(); }

