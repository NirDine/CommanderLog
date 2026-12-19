// Pull the current Commander ban list and Game Changers list from Scryfall,
// plus every card named in a stored announcement, and keep a local copy in
// data/scryfall so the site never has to query Scryfall itself.
//
// A run costs a handful of requests: two searches plus one collection call per
// 75 extra cards, all spaced 120 ms apart by the Scryfall client.

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { collectionByName, compactCard, searchAll } from './lib/scryfall.js';
import { DATA, readJson, writeJson } from './lib/store.js';

const OUT = join(DATA, 'scryfall');

async function articleCardNames() {
  const dir = join(DATA, 'articles');
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith('.json') && f !== 'index.json');
  const names = new Set();
  for (const f of files) {
    const a = await readJson(join(dir, f));
    for (const c of a.changes) names.add(c.card);
    for (const s of a.sections) if (s.perCard) for (const c of s.cards) names.add(c);
    for (const c of a.gameChangerSnapshot?.cards ?? []) names.add(c);
  }
  // Cards on the Rules Committee's banned list (including ones unbanned since).
  const rc = await readJson(join(DATA, 'rc', 'banned-list.json'));
  for (const c of rc?.cards ?? []) names.add(c.name);
  return names;
}

async function main() {
  console.log('scryfall: banned:commander');
  const banned = await searchAll('banned:commander');
  console.log(`  ${banned.length} cards`);
  console.log('scryfall: is:gamechanger');
  const gameChangers = await searchAll('is:gamechanger');
  console.log(`  ${gameChangers.length} cards`);

  // Banned groups the Rules Committee listed as categories, not by name.
  console.log('scryfall: banned ante and Conspiracy cards');
  const ante = await searchAll('banned:commander o:/\\bante\\b/');
  const conspiracy = await searchAll('banned:commander t:conspiracy');
  console.log(`  ${ante.length} ante, ${conspiracy.length} Conspiracy`);

  const cards = {};
  for (const c of [...banned, ...gameChangers]) cards[c.name] = compactCard(c);

  // Articles may use a double-faced card's front name; map those to the full name.
  const aliases = {};
  const known = (name) => cards[name] || aliases[name];
  const indexAliases = () => {
    for (const c of Object.values(cards)) {
      const front = c.name.split(' // ')[0];
      if (front !== c.name) aliases[front] = c.name;
    }
  };
  indexAliases();

  const wanted = [...(await articleCardNames())].filter((n) => !known(n));
  console.log(`scryfall: looking up ${wanted.length} other cards named in announcements`);
  const { found, notFound } = await collectionByName(wanted);
  for (const c of found) cards[c.name] = compactCard(c);
  indexAliases();

  const sortByName = (xs) => xs.map((c) => c.name).sort((a, b) => a.localeCompare(b));
  await writeJson(join(OUT, 'cards.json'), Object.fromEntries(Object.entries(cards).sort(([a], [b]) => a.localeCompare(b))));
  await writeJson(join(OUT, 'lists.json'), {
    syncedAt: new Date().toISOString(),
    banned: sortByName(banned),
    gameChangers: sortByName(gameChangers),
    bannedGroups: { ante: sortByName(ante), conspiracy: sortByName(conspiracy) },
    aliases,
    unresolved: notFound,
  });
  console.log(`done: ${Object.keys(cards).length} cards stored, ${notFound.length} unresolved${notFound.length ? ': ' + notFound.join(', ') : ''}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
