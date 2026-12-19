// Builds data/search.json: a word index over every stored article, so the site
// can tell visitors which announcements mention something ("hybrid mana")
// and send them to the original. The index holds words and article numbers
// only, never readable text, so the site doesn't republish the articles.
//
//   node scripts/build-search.js
//
// Index units are article sections (a heading and its paragraphs); a Rules
// Committee post is one unit. For each word, and each pair of adjacent words
// (for phrase searches), the index lists [unit, count] pairs.

import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { STOP, tokens } from '../js/search-core.js';

const DATA = 'data';

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));

async function main() {
  const docs = [];
  const units = [];

  // Wizards announcements: one unit per section.
  const dir = join(DATA, 'articles');
  for (const f of (await readdir(dir)).filter((f) => f.endsWith('.json') && f !== 'index.json')) {
    const a = await readJson(join(dir, f));
    const d = docs.push({ title: a.title, url: a.url, date: a.date, kind: a.kind }) - 1;
    units.push({ d, h: null, text: a.title });
    for (const s of a.sections) {
      const text = [s.heading ?? '', ...s.paragraphs.map((p) => p.text)].join(' \n ');
      if (text.trim()) units.push({ d, h: s.heading ?? null, text });
    }
  }

  // Rules Committee posts: one unit each.
  const rc = await readJson(join(DATA, 'rc', 'posts.json'));
  for (const p of rc.posts) {
    const d = docs.push({ title: p.title, url: p.url, date: p.date, kind: 'rc' }) - 1;
    units.push({ d, h: null, text: [p.title, ...p.paragraphs].join(' \n ') });
  }

  const words = {};
  const pairs = {};
  const add = (map, key, u) => {
    const list = (map[key] ??= []);
    const last = list[list.length - 1];
    if (last && last[0] === u) last[1]++;
    else list.push([u, 1]);
  };
  units.forEach((unit, u) => {
    // Paragraph breaks end a phrase: words either side aren't "adjacent".
    for (const chunk of unit.text.split('\n')) {
      const ts = tokens(chunk);
      ts.forEach((t, i) => {
        if (STOP.has(t)) return;
        add(words, t, u);
        const next = ts[i + 1];
        if (next && !STOP.has(next)) add(pairs, `${t} ${next}`, u);
      });
    }
  });

  // Compact, and rewritten only when something changed, so the daily update
  // doesn't commit an identical index.
  const out = JSON.stringify({ docs, units: units.map(({ d, h }) => (h ? [d, h] : [d])), words, pairs });
  const path = join(DATA, 'search.json');
  const old = await readFile(path, 'utf8').catch(() => null);
  if (old !== out) await writeFile(path, out, 'utf8');
  console.log(`search: ${docs.length} articles, ${units.length} sections, ${Object.keys(words).length} words, ${Object.keys(pairs).length} pairs`);
}

await main();
