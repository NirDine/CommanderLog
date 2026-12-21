// Assembles the public site in _site/: the pages, styles, scripts and only the
// data files the pages load. It also adds what search engines and link
// previews need (scripts/lib/static-html.js): a static copy of each page's
// content, head tags, a page per card, a sitemap, robots.txt and a 404 page. Everything else in the repository (the scrapers,
// the stored article text in data/articles and data/rc, the raw Scryfall
// lists) stays out of what GitHub Pages publishes.
//
//   node scripts/build-site.js
//
// Used by .github/workflows/deploy-site.yml.

import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

import { SITE, cardPage, faqLd, headTags, insertCopies, notFoundPage, pageCopies, robots, shell, sitemap, websiteLd } from './lib/static-html.js';

const OUT = '_site';
const json = async (name) => JSON.parse(await readFile(join('data', `${name}.json`), 'utf8'));
const attr = (html, re) => (re.exec(html)?.[1] ?? '').replace(/&amp;/g, '&');

// Data files the pages load with loadData('name'). When a page starts using a
// new one, add it here; the check below stops the build if one is missing.
const DATA = ['banlist', 'game-changers', 'cards', 'timeline', 'format', 'schedule', 'search'];

function banlistDescription({ count, cards, former = [] }) {
  const last = [...cards, ...former].flatMap((c) => c.history ?? [])
    .filter((h) => h.list === 'banlist' && /^\d{4}-\d{2}-\d{2}$/.test(h.date)).map((h) => h.date).sort().at(-1);
  const when = last ? new Date(`${last}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : null;
  return `The current Commander (EDH) banlist: all ${count} banned cards, when each was banned, and why.${when ? ` Last changed ${when}.` : ''}`;
}

async function main() {
  // Every loadData('name') in the site's scripts must be published.
  const used = new Set();
  for (const f of (await readdir('js')).filter((f) => f.endsWith('.js'))) {
    const src = await readFile(join('js', f), 'utf8');
    for (const m of src.matchAll(/loadData\('([a-z-]+)'\)/g)) used.add(m[1]);
    for (const m of src.matchAll(/\[([^\]]+)\]\.map\(loadData\)/g))
      for (const n of m[1].matchAll(/'([a-z-]+)'/g)) used.add(n[1]);
  }
  const missing = [...used].filter((n) => !DATA.includes(n));
  if (missing.length) throw new Error(`pages load data not listed in DATA: ${missing.join(', ')}`);

  await rm(OUT, { recursive: true, force: true });
  await mkdir(join(OUT, 'data'), { recursive: true });

  const root = await readdir('.');
  const files = [
    ...root.filter((f) => f.endsWith('.html')),
    ...['favicon.svg', 'og.jpg', 'sw.js', 'CNAME'].filter((f) => root.includes(f)),
  ];
  for (const f of files) await cp(f, join(OUT, f));

  // Static copies and head tags for the main pages.
  const data = {
    banlist: await json('banlist'),
    gameChangers: await json('game-changers'),
    timeline: await json('timeline'),
    format: await json('format'),
    cards: (await json('cards')).cards,
  };
  const copies = pageCopies(data);
  const pages = files.filter((f) => f.endsWith('.html'));
  for (const page of pages) {
    let html = await readFile(page, 'utf8');
    const url = page === 'index.html' ? `${SITE}/` : `${SITE}/${page}`;
    // The banlist's description carries the card count and the date of the last change.
    if (page === 'banned.html') html = html.replace(/(<meta name="description" content=")[^"]*/, `$1${banlistDescription(data.banlist)}`);
    const head = headTags({
      url,
      title: attr(html, /<title>([^<]*)<\/title>/),
      description: attr(html, /<meta name="description" content="([^"]*)"/),
      jsonLd: page === 'index.html' ? [websiteLd(), faqLd()] : [],
    });
    html = insertCopies(html, copies[page]).replace('</head>', `${head}\n</head>`);
    // The card count the intro shows ("The 81 cards…"), filled in for crawlers too.
    const count = { 'banned.html': data.banlist.count, 'game-changers.html': data.gameChangers.count }[page];
    if (count) html = html.replace('<strong data-count>–</strong>', `<strong data-count>${count}</strong>`);
    await writeFile(join(OUT, page), html);
  }

  // A page for every card, a 404 page, the sitemap and robots.txt.
  const frame = shell(await readFile('banned.html', 'utf8'));
  await mkdir(join(OUT, 'cards'), { recursive: true });
  const cardPages = Object.values(data.cards).map((c) => cardPage(c, frame));
  for (const p of cardPages) await writeFile(join(OUT, p.path), p.html);
  const home = await readFile('index.html', 'utf8');
  const links = /<div class="cardHolder">[\s\S]*?\n        <\/div>/.exec(home)?.[0] ?? '';
  await writeFile(join(OUT, '404.html'), notFoundPage(frame, links));
  const day = data.timeline.builtAt?.slice(0, 10);
  const latest = (c) => c.history.map((h) => h.date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? '')).sort().at(-1);
  await writeFile(
    join(OUT, 'sitemap.xml'),
    sitemap([
      ...pages.map((p) => ({ url: p === 'index.html' ? `${SITE}/` : `${SITE}/${p}`, lastmod: day })),
      ...Object.values(data.cards).map((c, i) => ({ url: cardPages[i].url, lastmod: latest(c) })),
    ]),
  );
  await writeFile(join(OUT, 'robots.txt'), robots());

  for (const dir of ['css', 'js', 'fonts']) await cp(dir, join(OUT, dir), { recursive: true });
  for (const name of DATA) await cp(join('data', `${name}.json`), join(OUT, 'data', `${name}.json`));

  // Version stamps. GitHub Pages lets browsers reuse files for 10 minutes, so
  // right after a publish a page could load with last version's CSS or
  // scripts. Every local stylesheet and script address gets ?v=<hash of all
  // of them>, so a new publish means new addresses. Each reference to a
  // script is stamped the same way, so modules still load once.
  const version = await assetVersion();
  const stamp = (text, re) => text.replace(re, (m, a, b) => `${a}?v=${version}${b}`);
  for (const file of await walk(OUT)) {
    if (file.endsWith('.html')) {
      let html = await readFile(file, 'utf8');
      html = stamp(html, /((?:href|src)="(?:css|js)\/[\w-]+\.(?:css|js))(")/g);
      html = stamp(html, /(from '\.\/js\/[\w-]+\.js)(')/g);
      await writeFile(file, html);
    } else if (file.startsWith(join(OUT, 'js')) && file.endsWith('.js')) {
      await writeFile(file, stamp(await readFile(file, 'utf8'), /(from '\.\/[\w-]+\.js)(')/g));
    }
  }

  console.log(`site: ${pages.length} pages, ${cardPages.length} card pages, ${DATA.length} data files, sitemap → ${OUT}/`);
}

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

async function assetVersion() {
  const hash = createHash('sha1');
  for (const dir of ['css', 'js'])
    for (const f of (await readdir(dir)).sort()) hash.update(f).update(await readFile(join(dir, f)));
  return hash.digest('hex').slice(0, 8);
}

await main();
