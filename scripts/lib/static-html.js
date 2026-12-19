// Static HTML for search engines and link previews, written by
// scripts/build-site.js into the published copy of the site.
//
// The pages draw their content with JavaScript. So that crawlers which don't
// run it (and link previews) still see the content, each page also gets a
// plain copy of it inside the element the script fills. Browsers with
// JavaScript hide that copy from the first paint (.js .static-copy) and the
// script replaces it, so what visitors see doesn't change.

import { ACTION_LABEL, KIND_LABEL, cardSlug, esc, formatDate, shareButton } from '../../js/format.js';
import { FAQ } from '../../js/faq.js';

export const SITE = 'https://commanderlog.com';
export const SITE_NAME = 'CommanderLog';

const cardLink = (name, cards) =>
  cards[name] ? `<a href="cards/${cardSlug(name)}.html">${esc(name)}</a>` : esc(name);
const plain = (html) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const wrap = (html) => `<div class="static-copy">${html}</div>`;

// ----- Page content -----

function cardListCopy(list, cards, verb, former) {
  const items = (xs, v) => xs
    .map((c) => {
      const a = c.announcement;
      const when = a?.date ? ` – ${v} ${esc(formatDate(a.date))}` : '';
      const src = a?.url ? ` (<a href="${esc(a.url)}">${esc(a.title)}</a>)` : '';
      return `<li>${cardLink(c.name, cards)}${when}${src}</li>`;
    })
    .join('');
  const rest = former?.list.length ? `<h3>${esc(former.title)}</h3><ul class="static-list">${items(former.list, former.verb)}</ul>` : '';
  return wrap(`<ul class="static-list">${items(list, verb)}</ul>${rest}`);
}

function articleCopy(a, cards) {
  const changes = a.changes.length
    ? `<ul>${a.changes.map((c) => `<li>${esc(ACTION_LABEL[c.action] ?? c.action)}: ${cardLink(c.card, cards)}</li>`).join('')}</ul>`
    : '<p>No cards were added to or removed from either list.</p>';
  return `<article><h3>${esc(a.title)}</h3><p>${esc(KIND_LABEL[a.kind] ?? a.kind)} · ${esc(formatDate(a.date))}</p>${changes}<p><a href="${esc(a.url)}">Read the original announcement</a></p></article>`;
}

/** Static copies, keyed by page, then by the id of the element they go in. */
export function pageCopies({ banlist, gameChangers, timeline, format, cards }) {
  const latest = timeline.articles.find((a) => a.changes.length);
  const latestDay = timeline.articles.filter((a) => a.date === latest?.date && a.changes.length);
  return {
    'index.html': {
      'latest-body': wrap(latestDay.map((a) => articleCopy(a, cards)).join('')),
      'faq-list': wrap(FAQ.map(([q, a]) => `<h3>${esc(q)}</h3>${a}`).join('')),
    },
    'banned.html': { 'card-list': cardListCopy(banlist.cards, cards, 'banned', { title: 'Unbanned', verb: 'unbanned', list: banlist.former ?? [] }) },
    'game-changers.html': { 'card-list': cardListCopy(gameChangers.cards, cards, 'added', { title: 'No longer Game Changers', verb: 'removed', list: gameChangers.former ?? [] }) },
    'announcements.html': { timeline: wrap(timeline.articles.map((a) => articleCopy(a, cards)).join('')) },
    'timeline.html': { tl: wrap(timeline.articles.filter((a) => a.changes.length).map((a) => articleCopy(a, cards)).join('')) },
    'brackets.html': {
      brackets: wrap(
        format.brackets.list
          .map(
            (b) =>
              `<section><h2>Bracket ${b.number}: ${esc(b.name)}</h2><h3>What to expect</h3><ul>${b.expect.map((x) => `<li>${x}</li>`).join('')}</ul><h3>Deck building</h3><ul>${b.limits.map((x) => `<li>${x}</li>`).join('')}</ul></section>`,
          )
          .join(''),
      ),
    },
  };
}

/** Put each copy inside its element, after the "Loading…" placeholder. */
export function insertCopies(html, copies) {
  for (const [id, copy] of Object.entries(copies ?? {})) {
    const open = new RegExp(`(<[a-z]+[^>]*\\sid="${id}"[^>]*>)`);
    if (!open.test(html)) throw new Error(`no element with id="${id}"`);
    // After the placeholder paragraph when there is one, else right after the opening tag.
    html = html.replace(new RegExp(`(<[a-z]+[^>]*\\sid="${id}"[^>]*>(?:<p class="muted loading-slot">[^<]*</p>)?)`), `$1${copy}`);
  }
  return html;
}

// ----- Head: canonical address, link previews, structured data -----

export function headTags({ url, title, description, image = `${SITE}/og.jpg`, imageAlt = 'CommanderLog', type = 'website', jsonLd = [] }) {
  const tags = [
    `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:site_name" content="${SITE_NAME}">`,
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:image" content="${esc(image)}">`,
    `<meta property="og:image:alt" content="${esc(imageAlt)}">`,
    `<meta name="twitter:card" content="${image.endsWith('og.jpg') ? 'summary_large_image' : 'summary'}">`,
    ...jsonLd.map((d) => `<script type="application/ld+json">${JSON.stringify(d).replace(/</g, '\\u003c')}</script>`),
  ];
  return tags.map((t) => `  ${t}`).join('\n');
}

export const websiteLd = () => ({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: SITE_NAME,
  url: `${SITE}/`,
  description: 'The Commander (EDH) banned list and Game Changers, with every change and the reasoning behind it.',
});

export const faqLd = () => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: plain(a) } })),
});

const breadcrumbLd = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: url })),
});

// ----- Card pages -----

/** The head and page frame every generated page shares, from a real page. */
export function shell(sourceHtml) {
  const head = sourceHtml.slice(sourceHtml.indexOf('<head>') + 6, sourceHtml.indexOf('<script type="module" src="js/site.js">'));
  const keep = head
    .replace(/\s*<meta name="description"[^>]*>/, '')
    .replace(/\s*<title>[^<]*<\/title>/, '');
  return ({ title, description, extraHead = '', main }) => `<!DOCTYPE html>
<html lang="en">
<head>
  <base href="/">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">${keep.trimEnd()}
${extraHead}
  <script type="module" src="js/site.js"></script>
</head>
<body>
  <div id="progress"></div>
  <div class="content-wrapper">
    <header class="navbar"></header>
    <main>
${main}
      <div class="footer element" id="footer"></div>
    </main>
  </div>
</body>
</html>
`;
}

const onDate = (d) => `${/^\d{4}-\d{2}-\d{2}$/.test(d) ? 'on' : 'in'} ${formatDate(d)}`;

function statusLine(card) {
  const lastBan = [...card.history].reverse().find((h) => h.list === 'banlist');
  const lastGc = [...card.history].reverse().find((h) => h.list === 'gameChangers');
  const parts = [];
  if (card.commanderLegality === 'banned')
    parts.push(`${card.name} is banned in Commander${lastBan?.action === 'banned' && lastBan.date ? `, since ${formatDate(lastBan.date)}` : ''}.`);
  else if (lastBan?.action === 'unbanned') parts.push(`${card.name} is legal in Commander. It was unbanned ${onDate(lastBan.date)}.`);
  else parts.push(`${card.name} is legal in Commander.`);
  if (card.gameChanger) parts.push(`It is a Game Changer${lastGc?.action === 'added' && lastGc.date ? `, since ${formatDate(lastGc.date)}` : ''}.`);
  else if (lastGc?.action === 'removed') parts.push(`It was removed from the Game Changers ${onDate(lastGc.date)}.`);
  return parts.join(' ');
}

// The words people search with ("griselbrand unban", "mana crypt banned edh"):
// the card's most recent change on either list, and both names for the format.
function headline(card) {
  const dated = card.history.filter((h) => h.date);
  const day = dated.at(-1)?.date;
  const that = dated.filter((h) => h.date === day);
  const ban = that.filter((h) => h.list === 'banlist').at(-1);
  const gc = that.filter((h) => h.list === 'gameChangers').at(-1);
  const on = day ? ` – ${formatDate(day)}` : '';
  const gcPhrase = gc && (gc.action === 'added' ? 'made a Game Changer' : 'removed from the Game Changers');
  if (ban) return `${card.name} ${ban.action} in Commander (EDH)${gc ? ` and ${gcPhrase}` : ''}${on}`;
  if (gc) return `${card.name} ${gc.action === 'added' ? 'added to' : 'removed from'} Commander (EDH) Game Changers${on}`;
  return card.commanderLegality === 'banned' ? `${card.name} banned in Commander (EDH)` : `${card.name} in Commander (EDH)`;
}

const CW_TEXT = "This card's art or text depicts racism or harmful stereotypes, so its image isn't shown here.";

export function cardPage(card, frame) {
  const slug = cardSlug(card.name);
  const url = `${SITE}/cards/${slug}.html`;
  const status = statusLine(card);
  const listPage = card.commanderLegality === 'banned' ? ['Banned list', 'banned.html'] : card.gameChanger ? ['Game Changers', 'game-changers.html'] : ['Announcements', 'announcements.html'];
  const badges = [
    card.commanderLegality === 'banned' ? '<span class="chip banned">Banned in Commander</span>' : '<span class="chip unbanned">Legal in Commander</span>',
    card.gameChanger ? '<span class="chip gc">Game Changer</span>' : '',
    ...(card.gameChanger ? card.gameChangerCategories ?? [] : []).map((c) => `<span class="chip category">${esc(c)}</span>`),
  ].join('');
  const history = card.history.length
    ? `<ul class="history">${card.history
        .map((h) => `<li><time>${esc(formatDate(h.date))}</time><span class="chip ${esc(h.action)}">${esc(ACTION_LABEL[h.action] ?? h.action)}</span><a href="${esc(h.url)}" target="_blank" rel="noopener">${esc(h.title)}<span aria-hidden="true">&nbsp;↗</span></a></li>`)
        .join('')}</ul>`
    : '<p class="note">No announcement for this card has been found yet.</p>';
  const reasons = [...card.reasoning]
    .reverse()
    .map((r) => {
      const who = r.kind === 'rc' ? 'Commander Rules Committee' : 'Wizards of the Coast';
      return `<article class="reason"><header><h3 class="h6">${esc(r.heading)}</h3><span class="reason-meta">${esc(who)}${r.date ? ` · ${esc(formatDate(r.date))}` : ''}</span></header>${r.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}<a class="source" href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)} →</a></article>`;
    })
    .join('');
  const image = card.contentWarning
    ? `<p class="note">${CW_TEXT}</p>`
    : `<img class="mtg-img loaded" src="${esc(card.image.normal)}" alt="${esc(card.name)}" width="488" height="680">${card.backImage ? `<img class="mtg-img loaded" src="${esc(card.backImage)}" alt="${esc(card.name)} (back face)" width="488" height="680" loading="lazy">` : ''}`;

  const head = headline(card);
  const title = `${head} – ${SITE_NAME}`;
  const rc = card.history.some((h) => h.slug?.startsWith('rc-')) || card.reasoning.some((r) => r.kind === 'rc');
  const description = `${status} Its full Commander (EDH) ban and Game Changer history, and what Wizards of the Coast${rc ? ' and the Commander Rules Committee' : ''} said about it.`;
  const headHtml = headTags({
    url,
    title: head,
    description,
    image: card.contentWarning ? `${SITE}/og.jpg` : card.image.normal,
    imageAlt: card.contentWarning ? SITE_NAME : card.name,
    type: 'article',
    jsonLd: [breadcrumbLd([[SITE_NAME, `${SITE}/`], [listPage[0], `${SITE}/${listPage[1]}`], [card.name, url]])],
  });

  return {
    path: `cards/${slug}.html`,
    url,
    html: frame({
      title,
      description,
      extraHead: headHtml,
      main: `      <section>
        <nav class="crumbs" aria-label="Breadcrumb"><a href="index.html">Home</a> / <a href="${listPage[1]}">${listPage[0]}</a> / <span>${esc(card.name)}</span></nav>
        <article class="card-page element">
          <div class="dialog-body">
            <div class="dialog-images">
              ${image}
              <div class="card-actions">
                ${shareButton(card.name)}
                <a class="scryfall-link" href="${esc(card.scryfallUri)}" target="_blank" rel="noopener">View on Scryfall ↗</a>
              </div>
            </div>
            <div class="dialog-info">
              <div class="dialog-head">
                <h1 class="h3">${esc(card.name)}</h1>
                <span class="type-line">${esc(card.typeLine)}</span>
                <div class="badges">${badges}</div>
              </div>
              <p class="card-status">${esc(status)}</p>
              <section class="dialog-section">
                <h2 class="dialog-label">History</h2>
                ${history}
              </section>
              ${reasons ? `<section class="dialog-section"><h2 class="dialog-label">Why</h2><div class="reasons">${reasons}</div></section>` : ''}
            </div>
          </div>
        </article>
      </section>`,
    }),
  };
}

/** `links` is the home page's "What's here" cards, so the 404 page offers the same ways in. */
export function notFoundPage(frame, links = '') {
  return frame({
    title: `Page not found – ${SITE_NAME}`,
    description: 'This page does not exist.',
    extraHead: '  <meta name="robots" content="noindex">',
    main: `      <section class="not-found">
        <div class="not-found-head">
          <div class="page-heading part-heading">
            <h1><span class="color-effect">Page not found</span></h1>
            <p>There's nothing at this address. It may have moved, or the link may have a typo. Try one of these instead.</p>
          </div>
          <div class="not-found-links"><a class="primary-button" href="index.html">Go to the home page</a></div>
          <span class="not-found-code" aria-hidden="true">404</span>
        </div>
        ${links}
      </section>`,
  });
}

// ----- Sitemap and robots.txt -----

export function sitemap(entries) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.map((e) => `  <url><loc>${esc(e.url)}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`;
}

export const robots = () => `User-agent: *
Allow: /

Sitemap: ${SITE}/sitemap.xml
`;
