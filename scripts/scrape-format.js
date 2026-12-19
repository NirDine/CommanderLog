// Reads the official Commander format page, which the Commander Format Panel
// keeps up to date: the Brackets overview, the five brackets, the Game
// Changer limits and the Game Changer categories.
//
// The page is a Nuxt app. Its wiki sections are in the embedded payload as
// entries of the form  topic:"Bracket 1: Exhibition",copy:"<html>".
//
//   node scripts/scrape-format.js            fetch the page (one request)
//   node scripts/scrape-format.js --cached   reuse the cached copy

import * as cheerio from 'cheerio';
import { join } from 'node:path';
import { configureHost, politeFetch } from './lib/polite-fetch.js';
import { CACHE, DATA, readText, writeJson, writeText } from './lib/store.js';

const URL_ = 'https://magic.wizards.com/en/formats/commander';
const CACHE_FILE = join(CACHE, 'wizards', 'format-commander.html');

configureHost('magic.wizards.com', { minIntervalMs: 1500 });

/** A JS string literal body from the payload, unescaped. */
const unescape = (s) => JSON.parse(`"${s}"`);

/** Text of an element as safe HTML, keeping only bold emphasis. */
function richText($, el) {
  let out = '';
  $(el)
    .contents()
    .each((_, node) => {
      if (node.type === 'text') out += $('<i>').text(node.data).html();
      else if (node.type === 'tag' && /^(b|strong)$/.test(node.name)) out += `<b>${$('<i>').text($(node).text()).html()}</b>`;
      else if (node.type === 'tag') out += richText($, node);
    });
  return out.replace(/\s+/g, ' ').trim();
}

const plain = (html) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"');

function wikiEntries(page) {
  const entries = new Map();
  const re = /topic:"((?:[^"\\]|\\.)*)",copy:"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(page))) entries.set(unescape(m[1]).trim(), unescape(m[2]));
  return entries;
}

/** Splits an entry into blocks: headings, paragraphs and list items. */
function blocks(html) {
  const $ = cheerio.load(html, null, false);
  const out = [];
  $('h2, h3, h4, p, li').each((_, el) => {
    const text = richText($, el);
    if (!text) return;
    if (/^h/.test(el.name)) out.push({ type: 'heading', text: plain(text) });
    else out.push({ type: el.name === 'li' ? 'item' : 'para', html: text, text: plain(text) });
  });
  return out;
}

function parseBracket(topic, html) {
  const m = /^Bracket (\d+):\s*(.+)$/.exec(topic);
  const bracket = { number: Number(m[1]), name: m[2].trim(), expect: [], limits: [], notes: [] };
  let section = null;
  for (const b of blocks(html)) {
    if (b.type === 'heading') section = /expect/i.test(b.text) ? 'expect' : /unless|agreed/i.test(b.text) ? 'limits' : null;
    else if (b.type === 'item' && section) bracket[section].push(b.html);
    // "No deck restrictions." stands in for the list in Bracket 5.
    else if (/restriction/i.test(b.text) && b.text.length < 40) bracket.limits.push(b.html);
    else bracket.notes.push(b.html);
  }
  return bracket;
}

function parseCategory(topic, html) {
  const groups = [];
  for (const b of blocks(html)) {
    if (b.type === 'heading') groups.push({ color: b.text, cards: [] });
    else if (b.type === 'item') {
      if (!groups.length) groups.push({ color: null, cards: [] });
      groups.at(-1).cards.push(b.text);
    }
  }
  return { name: topic, groups, cards: groups.flatMap((g) => g.cards) };
}

async function main() {
  let page = process.argv.includes('--cached') ? await readText(CACHE_FILE) : null;
  if (!page) {
    const res = await politeFetch(URL_);
    if (!res.ok) throw new Error(`format page: HTTP ${res.status}`);
    page = await res.text();
    await writeText(CACHE_FILE, page);
  }

  const entries = wikiEntries(page);
  const overview = entries.get('Commander Brackets Overview');
  const gcOverview = entries.get('What are Game Changers?');
  if (!overview || !gcOverview) throw new Error('format page: Brackets or Game Changers section not found; the page layout may have changed');

  const brackets = [...entries]
    .filter(([topic]) => /^Bracket \d+:/.test(topic))
    .map(([topic, html]) => parseBracket(topic, html))
    .sort((a, b) => a.number - b.number);

  // Game Changer categories are the entries named in the overview's
  // "sorted into five categories: A, B, …" sentence.
  const gcBlocks = blocks(gcOverview);
  const listed = gcBlocks.map((b) => /categories:\s*([^.]+)\./i.exec(b.text ?? '')).find(Boolean);
  const categoryNames = listed ? listed[1].split(/,\s*(?:and\s+)?|\s+and\s+/).map((s) => s.trim()).filter(Boolean) : [];
  const categories = categoryNames.filter((n) => entries.has(n)).map((n) => parseCategory(n, entries.get(n)));

  const limitsAt = gcBlocks.findIndex((b) => /limit game changers/i.test(b.text ?? ''));
  const limits = [];
  for (let i = limitsAt + 1; limitsAt >= 0 && i < gcBlocks.length && gcBlocks[i].type === 'item'; i++) limits.push(gcBlocks[i].html);

  const data = {
    syncedAt: new Date().toISOString(),
    url: URL_,
    brackets: {
      overview: blocks(overview).filter((b) => b.type === 'para').map((b) => b.html),
      list: brackets,
    },
    gameChangers: {
      overview: gcBlocks.filter((b) => b.type === 'para' && !/limit game changers/i.test(b.text)).map((b) => b.html),
      limits,
      categories,
    },
  };
  await writeJson(join(DATA, 'format.json'), data);

  console.log(`brackets: ${brackets.map((b) => `${b.number} ${b.name}`).join(', ')}`);
  console.log(`game changer categories: ${categories.map((c) => `${c.name} (${c.cards.length})`).join(', ')}`);
  if (brackets.length !== 5 || categories.length !== categoryNames.length || !categories.length)
    console.warn('warning: expected 5 brackets and every named category; check the format page');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
