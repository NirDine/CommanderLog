// Assembles the public site in _site/: the pages, styles, scripts and only the
// data files the pages load. Everything else in the repository (the scrapers,
// the stored article text in data/articles and data/rc, the raw Scryfall
// lists) stays out of what GitHub Pages publishes.
//
//   node scripts/build-site.js
//
// Used by .github/workflows/deploy-site.yml.

import { cp, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const OUT = '_site';

// Data files the pages load with loadData('name'). When a page starts using a
// new one, add it here; the check below stops the build if one is missing.
const DATA = ['banlist', 'game-changers', 'cards', 'timeline', 'format', 'schedule', 'search'];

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
    ...['favicon.svg', 'sw.js', 'CNAME'].filter((f) => root.includes(f)),
  ];
  for (const f of files) await cp(f, join(OUT, f));
  for (const dir of ['css', 'js']) await cp(dir, join(OUT, dir), { recursive: true });
  for (const name of DATA) await cp(join('data', `${name}.json`), join(OUT, 'data', `${name}.json`));

  console.log(`site: ${files.length} files, css/, js/, ${DATA.length} data files → ${OUT}/`);
}

await main();
