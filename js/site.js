// Shared page chrome and helpers. Every page loads this as a module.

const NAV = [
  { href: 'index.html', label: 'Home' },
  { href: 'banned.html', label: 'Banned list' },
  { href: 'game-changers.html', label: 'Game Changers' },
  { href: 'brackets.html', label: 'Brackets' },
  { href: 'timeline.html', label: 'Timeline' },
  { href: 'announcements.html', label: 'Announcements' },
];

import { ACTION_LABEL, BAN_GROUP_LABEL, KIND_LABEL, cardSlug, esc, formatDate, shareButton } from './format.js';
export { ACTION_LABEL, BAN_GROUP_LABEL, KIND_LABEL, cardSlug, esc, formatDate, shareButton };

const cache = new Map();
export function loadData(name) {
  if (!cache.has(name))
    cache.set(
      name,
      fetch(`data/${name}.json`).then((r) => {
        if (!r.ok) throw new Error(`Could not load ${name} (${r.status})`);
        return r.json();
      }),
    );
  return cache.get(name);
}

// ----- Header and footer -----

function renderHeader() {
  const here = location.pathname.split('/').pop() || 'index.html';
  const header = document.querySelector('header.navbar');
  header.innerHTML = `
    <a class="brand" href="index.html">Commander<span>Log</span></a>
    <button class="menu-toggle" type="button" aria-expanded="false" aria-controls="main-menu" aria-label="Menu">
      <span></span><span></span><span></span>
    </button>
    <nav class="menu" id="main-menu" aria-label="Main">
      ${NAV.map((n) => `<a href="${n.href}"${n.href === here ? ' aria-current="page"' : ''}>${n.label}</a>`).join('')}
    </nav>`;

  // Narrow screens: the links fold into a menu under the header (CSS shows
  // the button only there). Escape or a tap outside closes it.
  const toggle = header.querySelector('.menu-toggle');
  const setOpen = (open) => {
    header.classList.toggle('menu-open', open);
    toggle.setAttribute('aria-expanded', open);
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Menu');
  };
  toggle.addEventListener('click', () => setOpen(!header.classList.contains('menu-open')));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && header.classList.contains('menu-open')) {
      setOpen(false);
      toggle.focus();
    }
  });
  document.addEventListener('click', (e) => {
    if (header.classList.contains('menu-open') && !header.contains(e.target)) setOpen(false);
  });
}

// ----- Shareable filters -----
// Filters keep their state in the query string (?q=…&color=WU), so the
// address can be shared. replaceState keeps Back from filling up with every
// keystroke; the #Card Name hash for an open card is left alone.

export const urlParam = (name) => new URLSearchParams(location.search).get(name) ?? '';

/** Sets (or, for empty values, removes) query parameters in place. */
export function setUrlParams(values) {
  const params = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(values)) v ? params.set(k, v) : params.delete(k);
  const query = params.toString();
  history.replaceState(history.state, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
}

export const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Card art behind the page: a fixed layer, blurred and darkened in CSS, that
// fades in once the image has loaded so it never flashes.
// Which card: 'random' picks a new one on every load (for trying them out);
// 'daily' keeps the same card all day and moves to the next one at midnight.
const BACKDROP_PICK = 'daily';

function pickBackdrop(list) {
  if (!list?.length) return null;
  // Preview a specific card: ?backdrop=Sylvan%20Primordial
  const wanted = new URLSearchParams(location.search).get('backdrop')?.toLowerCase();
  const preview = wanted && list.find((b) => b.card.toLowerCase() === wanted);
  if (preview) return preview;
  if (BACKDROP_PICK === 'daily') {
    const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
    return list[day % list.length];
  }
  return list[Math.floor(Math.random() * list.length)];
}

function renderBackdrop(b) {
  if (!b?.art || matchMedia('(prefers-reduced-data: reduce)').matches) return;
  const layer = document.createElement('div');
  layer.className = 'backdrop';
  layer.setAttribute('aria-hidden', 'true');
  const img = new Image();
  img.onload = () => {
    layer.style.backgroundImage = `url("${img.src}")`;
    document.body.prepend(layer);
    void layer.offsetWidth; // start the fade from opacity 0
    layer.classList.add('shown');
  };
  img.src = b.art;
}

function renderFooter(meta) {
  const backdrop = pickBackdrop(meta?.backdrops);
  renderBackdrop(backdrop);
  const footer = document.getElementById('footer');
  if (!footer) return;
  const synced = meta?.scryfallSyncedAt ? new Date(meta.scryfallSyncedAt).toLocaleDateString('en-US', { dateStyle: 'medium' }) : '—';
  footer.innerHTML = `
    <div class="footer-cols">
      <div class="footer-col">
        <div class="label">COMMANDERLOG</div>
        <span>A central place to follow changes to the Commander format: what is banned, what counts as a Game Changer, and why.</span>
      </div>
      <div class="footer-col">
        <div class="label">SOURCES</div>
        <a href="https://magic.wizards.com/en/news/announcements" target="_blank" rel="noopener">Wizards of the Coast announcements</a>
        <a href="https://mtgcommander.net/" target="_blank" rel="noopener">Commander Rules Committee (mtgcommander.net)</a>
        <a href="https://scryfall.com" target="_blank" rel="noopener">Scryfall (card data and images)</a>
        <span class="small muted">Card data last synced ${esc(synced)}</span>
      </div>
      <div class="footer-col">
        <div class="label">SEE ALSO</div>
        <a href="https://magic.wizards.com/en/banned-restricted-list" target="_blank" rel="noopener">Official banned and restricted lists</a>
        <a href="https://magic.wizards.com/en/formats/commander" target="_blank" rel="noopener">Commander format page</a>
      </div>
    </div>
    <p class="legal">CommanderLog is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards.
    Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
    Card images and data courtesy of Scryfall. Quoted reasoning comes from the linked Wizards of the Coast announcements
    and the Commander Rules Committee. Mana symbols from the <a href="https://mana.andrewgioia.com" target="_blank" rel="noopener">Mana font</a> by Andrew Gioia.${
      backdrop ? ` Background art: ${esc(backdrop.card)}${backdrop.artist ? ` by ${esc(backdrop.artist)}` : ''}.` : ''
    }</p>`;
}

function setupProgress() {
  const bar = document.getElementById('progress');
  if (!bar) return;
  const update = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.setProperty('--scrollAmount', `${max > 0 ? (scrollY / max) * 100 : 0}%`);
  };
  addEventListener('scroll', update, { passive: true });
  update();
}

// ----- Accordion -----

const PLUS = `<svg viewBox="0 0 23 23" fill="none" class="faq-icon" aria-hidden="true">
  <path d="M11.5 0L11.5 23" stroke="var(--accent)" stroke-width="6"></path>
  <path d="M23 11.5L0 11.5" stroke="var(--accent)" stroke-width="6"></path></svg>`;

let accordionId = 0;
/** Markup for one accordion item. `titleHtml` and `bodyHtml` must already be escaped. */
export function accordionItem(titleHtml, bodyHtml, { open = false, id } = {}) {
  const panel = id ?? `acc-${++accordionId}`;
  return `
    <div class="faq-cont element">
      <button class="faq${open ? ' is-open' : ''}" aria-expanded="${open}" aria-controls="${panel}">${titleHtml}${PLUS}</button>
      <div class="faq-a" id="${panel}"${open ? '' : ' hidden'}>${bodyHtml}</div>
    </div>`;
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('.faq');
  if (!btn) return;
  const panel = document.getElementById(btn.getAttribute('aria-controls'));
  const open = btn.getAttribute('aria-expanded') !== 'true';
  btn.setAttribute('aria-expanded', open);
  btn.classList.toggle('is-open', open);
  panel.hidden = !open;
});

// ----- Card detail dialog -----

let dialog;
function ensureDialog() {
  if (dialog) return dialog;
  dialog = document.createElement('dialog');
  dialog.className = 'card-dialog';
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog || e.target.closest('.dialog-close')) dialog.close();
  });
  document.body.append(dialog);
  return dialog;
}

function reasonHtml(r) {
  const who = r.kind === 'rc' ? 'Commander Rules Committee' : 'Wizards of the Coast';
  return `
    <article class="reason">
      <header>
        <h6>${esc(r.heading)}</h6>
        <span class="reason-meta">${esc(who)}${r.date ? ` · ${esc(formatDate(r.date))}` : ''}</span>
      </header>
      ${r.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
      <a class="source" href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)} →</a>
    </article>`;
}

// ----- Content warnings -----
// Scryfall flags cards whose art or text depicts racism or harmful stereotypes
// (card.contentWarning). Their images sit behind an opaque cover until the
// visitor chooses to see them; the choice lasts for the browser session.

const CW_KEY = 'commanderlog-cw-revealed';
const CW_INFO = 'https://scryfall.com/docs/faqs/why-do-some-cards-have-content-warnings-20';
const CW_ICON = '<svg class="cw-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 2.5 20h19L12 3.5Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 9.5v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="17.2" r="1.05" fill="currentColor"/></svg>';

function revealedCards() {
  try { return new Set(JSON.parse(sessionStorage.getItem(CW_KEY) ?? '[]')); } catch { return new Set(); }
}
function revealCard(name) {
  const set = revealedCards();
  set.add(name);
  try { sessionStorage.setItem(CW_KEY, JSON.stringify([...set])); } catch {}
  for (const el of document.querySelectorAll('.cw[data-cw], .tile-cw-layer[data-cw]')) if (el.dataset.cw === name) el.classList.add('revealed');
}

/**
 * A card image. `full` is for the card dialog: a flagged card's cover there
 * explains itself and offers "View anyway"; elsewhere it's a compact cover
 * (the tile is already a button that opens the dialog).
 */
export function cardImage(card, { src = card.image.normal, alt = '', lazy = true, cls = 'mtg-img', full = false } = {}) {
  const img = `<img class="${cls}"${lazy ? ' loading="lazy"' : ''} src="${esc(src)}" alt="${esc(alt)}">`;
  if (!card.contentWarning) return img;
  const revealed = revealedCards().has(card.name) ? ' revealed' : '';
  const cover = full
    ? `<span class="cw-cover">${CW_ICON}
        <span class="cw-text">This card's art or text depicts racism or harmful stereotypes, so its image is hidden.</span>
        <span class="cw-actions">
          <button type="button" class="cw-show">View anyway</button>
          <a href="${CW_INFO}" target="_blank" rel="noopener">More information<span aria-hidden="true">&nbsp;↗</span></a>
        </span>
      </span>`
    : `<span class="cw-cover" title="Image hidden: content warning">${CW_ICON}<span class="cw-label">Content warning</span></span>`;
  return `<span class="cw${full ? ' cw-full' : ''}${revealed}" data-cw="${esc(card.name)}">${img}${cover}</span>`;
}

/**
 * "Show card" for a flagged card in a grid. It sits next to the tile button
 * (a button can't hold another), laid over the cover by CSS (.tile-cw-layer).
 */
export function tileReveal(card) {
  if (!card.contentWarning) return '';
  const revealed = revealedCards().has(card.name) ? ' revealed' : '';
  return `<span class="tile-cw-layer${revealed}" data-cw="${esc(card.name)}"><button type="button" class="cw-show" data-cw="${esc(card.name)}" aria-label="Show ${esc(card.name)}">Show card</button></span>`;
}

// ----- Copy a card page's link -----
// Clipboard API where the page is secure (https, localhost); a hidden text
// field and the copy command elsewhere (the dev server on the home network).

// The field goes next to the button: inside an open dialog, the rest of the
// page is inert and a field there can't be selected.
async function copyText(text, near) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  const field = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
  field.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
  (near.closest('dialog') ?? document.body).append(field);
  field.select();
  const ok = document.execCommand('copy');
  field.remove();
  if (!ok) throw new Error('copy failed');
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('.share-card');
  if (!btn) return;
  const url = new URL(btn.dataset.share, document.baseURI).href;
  const label = btn.querySelector('span');
  try {
    await copyText(url, btn);
    label.textContent = 'Link copied';
    btn.classList.add('copied');
  } catch {
    // Couldn't copy: show the address so it can be copied by hand.
    prompt('Copy this link:', url);
    return;
  }
  clearTimeout(btn.resetTimer);
  btn.resetTimer = setTimeout(() => {
    label.textContent = 'Copy link';
    btn.classList.remove('copied');
  }, 2000);
});

document.addEventListener('click', (e) => {
  const show = e.target.closest('.cw-show');
  if (show) revealCard(show.dataset.cw ?? show.closest('.cw').dataset.cw);
});

/**
 * Show a card's details. `card` is an entry from banlist.json or
 * game-changers.json; `context` is 'banlist' or 'gameChangers'.
 */
export function openCard(card, context) {
  const d = ensureDialog();
  const status = [];
  if (card.commanderLegality === 'banned') status.push('<span class="chip banned">Banned in Commander</span>');
  else status.push('<span class="chip unbanned">Legal in Commander</span>');
  if (card.gameChanger) status.push('<span class="chip gc">Game Changer</span>');
  for (const cat of card.gameChanger ? card.gameChangerCategories ?? [] : []) status.push(`<span class="chip category">${esc(cat)}</span>`);

  const history = card.history.length
    ? `<ul class="history">${card.history
        .map((h) => `<li><time>${esc(formatDate(h.date))}</time><span class="chip ${esc(h.action)}">${esc(ACTION_LABEL[h.action] ?? h.action)}</span><a href="${esc(h.url)}" target="_blank" rel="noopener">${esc(h.title)}<span aria-hidden="true">&nbsp;↗</span></a></li>`)
        .join('')}</ul>`
    : '';

  const noAnnouncement =
    context === 'banlist'
      ? 'No record of when this card was banned has been found yet.'
      : 'No announcement for this card has been found yet.';

  d.innerHTML = `
    <button class="dialog-close" aria-label="Close">✕</button>
    <div class="dialog-body">
      <div class="dialog-images">
        ${cardImage(card, { alt: card.name, lazy: false, full: true })}
        ${card.backImage ? cardImage(card, { src: card.backImage, alt: `${card.name} (back face)`, full: true }) : ''}
        <div class="card-actions">
          ${shareButton(card.name)}
          <a class="scryfall-link" href="${esc(card.scryfallUri)}" target="_blank" rel="noopener">View on Scryfall ↗</a>
        </div>
      </div>
      <div class="dialog-info">
        <div class="dialog-head">
          <h3>${esc(card.name)}</h3>
          <span class="type-line">${esc(card.typeLine)}</span>
          <div class="badges">${status.join('')}</div>
        </div>
        <section class="dialog-section">
          <h6 class="dialog-label">History</h6>
          ${history || `<p class="note">${esc(noAnnouncement)}</p>`}
        </section>
        ${card.reasoning.length ? `<section class="dialog-section"><h6 class="dialog-label">Why</h6><div class="reasons">${[...card.reasoning].reverse().map(reasonHtml).join('')}</div></section>` : ''}
      </div>
    </div>`;
  d.showModal();
  d.querySelector('.dialog-close').focus();
}

// ----- Boot -----

// Fade card images in as they load (see "Motion" in structure.css). Load
// events don't bubble, so listen in the capture phase for every image,
// including ones added later; images that are already done get marked too.
const IMG = 'img.mtg-img, .latest-card img';
const markLoaded = (img) => img.classList.add('loaded');
document.addEventListener('load', (e) => e.target.matches?.(IMG) && markLoaded(e.target), true);
document.addEventListener('error', (e) => e.target.matches?.(IMG) && markLoaded(e.target), true);
new MutationObserver(() => {
  for (const img of document.querySelectorAll(IMG)) if (img.complete && !img.classList.contains('loaded')) markLoaded(img);
}).observe(document.body, { childList: true, subtree: true });

renderHeader();
setupProgress();
// Keep fonts and data on the device between visits (see sw.js).
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
loadData('banlist').then(renderFooter, () => renderFooter(null));
