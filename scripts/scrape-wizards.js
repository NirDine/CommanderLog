// Crawl magic.wizards.com/en/news/announcements for Commander ban-list and
// brackets/Game Changer articles, and store each one parsed under data/articles.
//
// First run: walks every listing page (backfill). Later runs: walk pages until
// one has no Commander article we have not seen yet (always at least 3 pages).
// Articles already parsed with the current parser version are never refetched.
//
//   node scripts/scrape-wizards.js            incremental
//   node scripts/scrape-wizards.js --full     walk every listing page again
//   node scripts/scrape-wizards.js --reparse  re-parse every known article

import { join } from 'node:path';
import * as cheerio from 'cheerio';
import { configureHost, politeFetch } from './lib/polite-fetch.js';
import { classifySlug, parseArticle, PARSER_VERSION } from './lib/parse-article.js';
import { CACHE, DATA, readJson, readText, writeJson, writeText } from './lib/store.js';

const BASE = 'https://magic.wizards.com';
const LIST = `${BASE}/en/news/announcements`;
const MIN_PAGES = 3;
const MAX_PAGES = 300;

// No published limit for this site; one request every 1.5 s is gentle.
configureHost('magic.wizards.com', { minIntervalMs: 1500 });

const args = new Set(process.argv.slice(2));
const indexPath = join(DATA, 'articles', 'index.json');
const articlePath = (slug) => join(DATA, 'articles', `${slug}.json`);
const cachePath = (slug) => join(CACHE, 'wizards', `${slug}.html`);

async function fetchText(url) {
  return (await politeFetch(url)).text();
}

function listingLinks(html) {
  const $ = cheerio.load(html);
  const out = new Map();
  $('a[href^="/en/news/announcements/"]').each((_, a) => {
    const slug = $(a).attr('href').split(/[?#]/)[0].replace('/en/news/announcements/', '').replace(/\/$/, '');
    if (slug && !slug.includes('/') && !out.has(slug)) out.set(slug, $(a).text().replace(/\s+/g, ' ').trim());
  });
  return out;
}

async function crawlListing(index) {
  const full = args.has('--full') || !index.backfillComplete;
  const found = [];
  let reachedEnd = false;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = page === 1 ? LIST : `${LIST}?page=${page}`;
    const links = listingLinks(await fetchText(url));
    if (!links.size) {
      reachedEnd = true;
      break;
    }
    let fresh = 0;
    for (const [slug] of links) {
      const kind = classifySlug(slug);
      if (!kind) continue;
      if (!index.articles[slug]) fresh++;
      found.push({ slug, kind, page });
    }
    console.log(`listing page ${page}: ${links.size} links, ${fresh} new Commander articles`);
    if (!full && page >= MIN_PAGES && fresh === 0) break;
  }
  return { found, reachedEnd, full };
}

async function loadArticleHtml(slug, { refetch }) {
  const cached = refetch ? null : await readText(cachePath(slug));
  if (cached) return cached;
  const html = await fetchText(`${LIST}/${slug}`);
  await writeText(cachePath(slug), html);
  return html;
}

async function main() {
  const index = (await readJson(indexPath)) ?? { backfillComplete: false, lastRun: null, articles: {} };
  const { found, reachedEnd, full } = await crawlListing(index);
  if (full && reachedEnd) index.backfillComplete = true;

  // New articles, plus every known one (skipped below unless its parse is stale).
  const slugs = new Set([...found.map((f) => f.slug), ...Object.keys(index.articles)]);
  let parsed = 0;
  for (const slug of slugs) {
    const existing = await readJson(articlePath(slug));
    if (existing && existing.parserVersion === PARSER_VERSION && !args.has('--reparse')) continue;
    const url = `${LIST}/${slug}`;
    const html = await loadArticleHtml(slug, { refetch: false });
    const article = { ...parseArticle(html, { slug, url }), scrapedAt: new Date().toISOString() };
    await writeJson(articlePath(slug), article);
    index.articles[slug] = { kind: article.kind, title: article.title, date: article.date, changes: article.changes.length };
    parsed++;
    console.log(`parsed ${slug}: ${article.changes.length} changes`);
  }

  index.lastRun = new Date().toISOString();
  index.articles = Object.fromEntries(
    Object.entries(index.articles).sort(([, a], [, b]) => (b.date ?? '').localeCompare(a.date ?? '')),
  );
  await writeJson(indexPath, index);
  console.log(`done: ${parsed} parsed, ${Object.keys(index.articles).length} Commander articles known`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
