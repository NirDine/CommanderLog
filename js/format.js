// Text helpers shared by the pages (through js/site.js) and the build
// scripts that write static HTML. No DOM here, so Node can import it.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** "2026-12-14" -> "December 14, 2026"; "2010-06" -> "June 2010"; "2010" -> "2010". */
export function formatDate(iso, { empty = 'Date not recorded' } = {}) {
  if (!iso) return empty;
  if (/^\d{4}$/.test(iso)) return iso;
  const month = /^\d{4}-\d{2}$/.test(iso);
  return new Date(`${month ? `${iso}-01` : iso}T00:00:00Z`).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    ...(month ? {} : { day: 'numeric' }),
    timeZone: 'UTC',
  });
}

export const BAN_GROUP_LABEL = { ante: 'Ante card', conspiracy: 'Conspiracy card' };

export const KIND_LABEL = { banlist: 'Banned list', brackets: 'Brackets and Game Changers', rc: 'Rules Committee era' };

export const ACTION_LABEL = {
  banned: 'Banned',
  unbanned: 'Unbanned',
  added: 'Added to Game Changers',
  removed: 'Removed from Game Changers',
};

/** "Mana Crypt" -> "mana-crypt": a card's page address under /cards/. */
export const cardSlug = (name) =>
  name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const LINK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

/** "Copy link" for a card's page; js/site.js does the copying. */
export const shareButton = (name) =>
  `<button type="button" class="share-card" data-share="cards/${cardSlug(name)}.html">${LINK_ICON}<span aria-live="polite">Copy link</span></button>`;
