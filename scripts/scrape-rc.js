// Collect the Commander Rules Committee era history from mtgcommander.net,
// the format's home until Wizards of the Coast took it over in September 2024.
//
// Two sources on that site:
//   /banned-list/         every card the RC banned, with the month it was
//                         banned ("—" for the original list) and a short
//                         explanation per card
//   /category/rules/      RC posts (Dec 2019 – Sept 2024): quarterly updates
//                         and statements, used to pin bans to an exact date
//
// The site is no longer updated, so everything is fetched once and cached;
// pass --refresh to fetch it again.
//
// Output: data/rc/banned-list.json, data/rc/posts.json

import { join } from 'node:path';
import * as cheerio from 'cheerio';
import { configureHost, politeFetch } from './lib/polite-fetch.js';
import { CACHE, DATA, readJson, readText, writeJson, writeText } from './lib/store.js';

const SITE = 'https://mtgcommander.net/index.php';
const BANNED_URL = `${SITE}/banned-list/`;
const CATEGORY_URL = `${SITE}/category/rules/`;
// The live page has dropped cards Wizards unbanned later (e.g. April 2025).
// The Internet Archive's last copy before the September 2024 handover still
// has them; the `id_` form returns the page as originally served.
const ARCHIVE_STAMP = '20240917153516';
const ARCHIVE_URL = `https://web.archive.org/web/${ARCHIVE_STAMP}/${BANNED_URL}`;
const ARCHIVE_RAW = `https://web.archive.org/web/${ARCHIVE_STAMP}id_/${BANNED_URL}`;
const REFRESH = process.argv.includes('--refresh');

// Small volunteer-run site: one request every 2 s.
configureHost('mtgcommander.net', { minIntervalMs: 2000 });
configureHost('web.archive.org', { minIntervalMs: 2000 });

const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const clean = (s) => s.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
// The site uses typographic apostrophes; card data uses plain ones.
const normName = (s) => clean(s).replace(/[\u2018\u2019]/g, "'");

async function fetchCached(url, file) {
  const path = join(CACHE, 'rc', file);
  if (!REFRESH) {
    const cached = await readText(path);
    if (cached) return cached;
  }
  const html = await (await politeFetch(url)).text();
  await writeText(path, html);
  return html;
}

/** "2010-JUN" / "2024- SEP" / "—" -> "2010-06" / "2024-09" / null */
function parseMonth(raw) {
  const m = raw.replace(/\s+/g, '').match(/^(\d{4})-([A-Z]{3})/i);
  if (m && MONTHS[m[2].toUpperCase()]) return `${m[1]}-${String(MONTHS[m[2].toUpperCase()]).padStart(2, '0')}`;
  const y = raw.match(/^(\d{4})/);
  return y ? y[1] : null;
}

function parseBannedList(html) {
  const $ = cheerio.load(html);
  const categories = $('.entry-content li')
    .filter((_, li) => /^All cards/i.test(clean($(li).text())))
    .map((_, li) => ({ label: clean($(li).text()).replace(/\s*\(full list here\)\s*$/i, ''), href: $(li).find('a').attr('href') ?? null }))
    .get();

  const cards = [];
  $('details').each((_, d) => {
    const summary = clean($(d).find('summary').first().text());
    // "Lutri, the Spellchaser (Banned as Companion)" -> name + note
    const noteMatch = summary.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    const name = normName(noteMatch ? noteMatch[1] : summary);
    const body = $(d).clone();
    body.find('summary, img, figure.wp-block-media-text__media').remove();
    const text = cheerio
      .load(body.html().replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|td|div)>/gi, '\n'))
      .text()
      .split('\n')
      .map(clean)
      .filter(Boolean);
    const firstPrinted = text.find((l) => /^First Printed:/i.test(l))?.replace(/^First Printed:\s*/i, '') ?? null;
    // "Banned:" and its value are sometimes on separate lines.
    const bIdx = text.findIndex((l) => /^Banned:/i.test(l));
    let bannedRaw = bIdx >= 0 ? text[bIdx].replace(/^Banned:\s*/i, '') : '';
    let rest = text.slice(bIdx + 1);
    if (!bannedRaw && rest.length && /^(\u2014|-|\d{4})/.test(rest[0])) {
      bannedRaw = rest[0];
      rest = rest.slice(1);
    }
    cards.push({
      name,
      note: noteMatch ? noteMatch[2] : null,
      firstPrinted,
      banned: parseMonth(bannedRaw), // null = on the original list
      bannedRaw: bannedRaw || null,
      explanation: rest.filter((l) => !/^First Printed:/i.test(l)).join(' '),
    });
  });
  return { categories, cards };
}

function listPosts(html) {
  const $ = cheerio.load(html);
  return $('h1.entry-title a')
    .map((_, a) => ({ url: $(a).attr('href'), title: clean($(a).text()) }))
    .get();
}

function parsePost(html, url) {
  const $ = cheerio.load(html);
  const [, y, m, d, slug] = url.match(/\/(\d{4})\/(\d{2})\/(\d{2})\/([^/]+)\/?$/) ?? [];
  const content = $('.entry-content').first();
  const paragraphs = content
    .find('p, li, h2, h3, h4')
    .filter((_, el) => !$(el).parents('li').length)
    .map((_, el) => clean($(el).text()))
    .get()
    .filter((t) => t && !/^Comments are closed/i.test(t));
  return {
    slug,
    url,
    title: clean($('h1.entry-title').first().text()),
    date: y ? `${y}-${m}-${d}` : null,
    paragraphs,
  };
}

async function main() {
  const bannedList = parseBannedList(await fetchCached(BANNED_URL, 'banned-list.html'));
  console.log(`banned list: ${bannedList.cards.length} named cards, ${bannedList.categories.length} categories`);
  const archived = parseBannedList(await fetchCached(ARCHIVE_RAW, `banned-list-${ARCHIVE_STAMP}.html`));
  const live = new Set(bannedList.cards.map((c) => c.name));
  const dropped = archived.cards.filter((c) => !live.has(c.name)).map((c) => ({ ...c, source: ARCHIVE_URL }));
  bannedList.cards.push(...dropped);
  console.log(`archived copy (${ARCHIVE_STAMP}): ${archived.cards.length} named cards, ${dropped.length} no longer on the live page: ${dropped.map((c) => c.name).join(', ')}`);
  for (const c of bannedList.cards) if (c.bannedRaw === null) console.warn(`  ! no ban date found for ${c.name}`);

  const listed = [];
  for (let page = 1; page < 100; page++) {
    const url = page === 1 ? CATEGORY_URL : `${CATEGORY_URL}page/${page}/`;
    let html;
    try {
      html = await fetchCached(url, `category-${page}.html`);
    } catch (err) {
      if (err.status === 404) break; // past the last page
      throw err;
    }
    const posts = listPosts(html);
    if (!posts.length) break;
    listed.push(...posts);
  }
  console.log(`rules category: ${listed.length} posts`);

  const posts = [];
  for (const p of listed) {
    const file = `post-${p.url.replace(/^.*index\.php\//, '').replace(/\/$/, '').replace(/\//g, '-')}.html`;
    posts.push(parsePost(await fetchCached(p.url, file), p.url));
  }
  posts.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));

  const fetchedAt = new Date().toISOString();
  await writeJson(join(DATA, 'rc', 'banned-list.json'), { syncedAt: fetchedAt, url: BANNED_URL, ...bannedList });
  await writeJson(join(DATA, 'rc', 'posts.json'), { syncedAt: fetchedAt, url: CATEGORY_URL, posts });
  console.log(`done: ${posts.length} posts stored`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
