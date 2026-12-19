// Searchable, filterable card grid shared by the Banned and Game Changers pages.

import { cardImage, esc, loadData, openCard, setUrlParams, slugify, tileReveal, urlParam } from './site.js';

const COLORS = [
  { key: 'W', label: 'White' },
  { key: 'U', label: 'Blue' },
  { key: 'B', label: 'Black' },
  { key: 'R', label: 'Red' },
  { key: 'G', label: 'Green' },
  { key: 'C', label: 'Colorless' },
];

/**
 * @param {object} opts
 * @param {'banlist'|'game-changers'} opts.file  data file to load
 * @param {'banlist'|'gameChangers'} opts.context
 * @param {(card) => string} opts.meta  one line under the card name
 * @param {{ order: string[], of: (card) => string[], about?: Record<string,string> }} [opts.groups]
 *        split the grid into sections; a card can appear in more than one
 * @param {{ title: string, about: string, meta: (card) => string }} [opts.former]
 *        a last section for cards that left the list (data.former); the
 *        search finds them, but they're not counted or category-filtered
 */
export async function mountCardList({ file, context, meta, groups, former }) {
  const root = document.getElementById('card-list');
  let data;
  try {
    data = await loadData(file);
  } catch (err) {
    root.innerHTML = `<p class="empty">${esc(err.message)}</p>`;
    return;
  }

  const current = data.cards;
  const formerCards = former ? data.former ?? [] : [];
  // One index for both, so tiles and deep links work the same way.
  const cards = [...current, ...formerCards];
  const isFormer = (i) => i >= current.length;
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const tile = (i) => {
    const c = cards[i];
    return `
        <div class="mtg-cell">
          <button class="mtg-tile" data-i="${i}">
            ${cardImage(c)}
            <span class="mtg-name">${esc(c.name)}</span>
            <span class="mtg-meta">${esc(isFormer(i) ? former.meta(c) : meta(c))}</span>
          </button>${tileReveal(c)}
        </div>`;
  };
  const all = current.map((_, i) => i);
  let sections = [{ name: null, items: all }];
  if (groups) {
    sections = groups.order.map((name) => ({ name, about: groups.about?.[name], items: all.filter((i) => groups.of(cards[i]).includes(name)) }));
    const rest = all.filter((i) => !groups.order.some((n) => groups.of(cards[i]).includes(n)));
    if (rest.length) sections.push({ name: 'Other', items: rest });
    sections = sections.filter((s) => s.items.length);
  }
  if (formerCards.length)
    sections.push({ name: former.title, about: former.about, former: true, items: formerCards.map((_, k) => current.length + k) });
  document.querySelectorAll('[data-count]').forEach((el) => (el.textContent = current.length));

  root.innerHTML = `
    <div class="toolbar element">
      <input type="search" placeholder="Search ${current.length} cards…" aria-label="Search cards">
      <button class="filters-toggle" type="button" aria-expanded="false" aria-controls="card-filters">Filters<span class="filters-on"></span></button>
      <div class="toolbar-panel" id="card-filters">
      <div class="filters mana-filters" role="group" aria-label="Filter by colour">
        ${COLORS.map(
          (c) =>
            `<button class="filter mana" data-color="${c.key}" aria-pressed="false" aria-label="${c.label}" title="${c.label}"><i class="ms ms-${c.key.toLowerCase()} ms-cost" aria-hidden="true"></i></button>`,
        ).join('')}
      </div>
      <span class="result-count" aria-live="polite"></span>
      ${groups
        ? `<div class="filters category-filters" role="group" aria-label="Filter by category">
        <span class="filters-label">Category</span>
        ${sections
          .filter((s) => s.name && !s.former)
          .map((s) => `<button class="filter" data-category="${esc(s.name)}" aria-pressed="false">${esc(s.name)} <small>${s.items.length}</small></button>`)
          .join('')}
      </div>`
        : ''}
      </div>
    </div>
    ${sections
      .map(
        (s) => `
      <section class="card-group${s.former ? ' former' : ''}" ${s.name ? `id="${esc(slug(s.name))}"` : ''}>
        ${s.name ? `<header class="card-group-head"><h3>${esc(s.name)}</h3><span class="card-group-count"></span>${s.about ? `<p>${esc(s.about)}</p>` : ''}</header>` : ''}
        <div class="mtg-grid">${s.items.map(tile).join('')}</div>
      </section>`,
      )
      .join('')}
    <p class="empty" hidden>No cards match.</p>`;

  const tiles = [...root.querySelectorAll('.mtg-tile')];
  const sectionEls = [...root.querySelectorAll('.card-group')];
  const search = root.querySelector('input[type=search]');
  const colorButtons = [...root.querySelectorAll('[data-color]')];
  const categoryButtons = [...root.querySelectorAll('[data-category]')];

  // Restore filters from the address.
  search.value = urlParam('q');
  const fromUrlColors = urlParam('color').toUpperCase();
  for (const b of colorButtons) b.setAttribute('aria-pressed', String(fromUrlColors.includes(b.dataset.color)));
  const fromUrlCats = urlParam('category').split(',').filter(Boolean);
  for (const b of categoryButtons) b.setAttribute('aria-pressed', String(fromUrlCats.includes(slugify(b.dataset.category))));
  const count = root.querySelector('.result-count');
  const toolbar = root.querySelector('.toolbar');
  const toggle = root.querySelector('.filters-toggle');
  toggle.addEventListener('click', () => {
    const open = !toolbar.classList.contains('filters-open');
    toolbar.classList.toggle('filters-open', open);
    toggle.setAttribute('aria-expanded', open);
  });
  const empty = root.querySelector('.empty');

  // A card matches the colour filter if its identity includes every selected colour.
  const apply = () => {
    const q = search.value.trim().toLowerCase();
    const colors = colorButtons.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.color);
    // Categories combine with "or": show cards in any selected category.
    const cats = categoryButtons.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.category);
    setUrlParams({ q: search.value.trim(), color: colors.join(''), category: cats.map(slugify).join(',') });
    const matches = new Set();
    let anyShown = false;
    tiles.forEach((tile) => {
      const c = cards[Number(tile.dataset.i)];
      const id = c.colorIdentity?.length ? c.colorIdentity : ['C'];
      const ok =
        (!q || c.name.toLowerCase().includes(q) || c.typeLine.toLowerCase().includes(q)) &&
        colors.every((k) => id.includes(k)) &&
        (!cats.length || (!isFormer(Number(tile.dataset.i)) && cats.some((k) => groups.of(c).includes(k))));
      tile.parentElement.hidden = !ok;
      if (ok && !isFormer(Number(tile.dataset.i))) matches.add(c);
      if (ok) anyShown = true;
    });
    for (const el of sectionEls) {
      // A card listed in a category that isn't selected stays out of that section.
      const name = el.querySelector('.card-group-head h3')?.textContent;
      const off = cats.length && name && !cats.includes(name) && !el.classList.contains('former');
      const n = off ? 0 : el.querySelectorAll('.mtg-cell:not([hidden])').length;
      el.hidden = n === 0;
      const counter = el.querySelector('.card-group-count');
      if (counter) counter.textContent = n;
    }
    const shown = matches.size;
    count.textContent = `${shown} of ${current.length}`;
    // Phones fold the filters behind a button; it says how many are on.
    const on = colors.length + cats.length;
    toggle.querySelector('.filters-on').textContent = on ? ` · ${on}` : '';
    toggle.classList.toggle('active', on > 0);
    empty.hidden = anyShown;
  };

  search.addEventListener('input', apply);
  for (const b of [...colorButtons, ...categoryButtons])
    b.addEventListener('click', () => {
      b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true');
      apply();
    });
  root.addEventListener('click', (e) => {
    const tile = e.target.closest('.mtg-tile');
    if (tile) openCard(cards[Number(tile.dataset.i)], context);
  });

  // Deep link: banned.html#Mana%20Crypt opens that card.
  const openFromHash = () => {
    const name = decodeURIComponent(location.hash.slice(1));
    const card = name && cards.find((c) => c.name === name);
    if (card) openCard(card, context);
  };
  addEventListener('hashchange', openFromHash);
  openFromHash();
  apply();
}

