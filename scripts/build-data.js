// Join the parsed announcements with the Scryfall snapshot into the files the
// site reads, and check the two sources against each other.
//
// Output (data/):
//   banlist.json        every card Scryfall lists as banned in Commander, with
//                       the announcement and reasoning behind it when we have one
//   game-changers.json  the same for the Game Changers list
//   timeline.json       every Commander announcement, newest first, including
//                       the Rules Committee era (mtgcommander.net)
//   cards.json          every card the site can show details for
//   verification.json   where the announcements and Scryfall disagree
//
// Scryfall is treated as the authority on *current* status; the announcements
// supply dates and reasons. Disagreements are reported, never silently fixed.

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { buildRcHistory } from './lib/rc-history.js';
import { DATA, readJson, writeJson } from './lib/store.js';

const STRICT = process.argv.includes('--strict');

async function loadArticles() {
  const dir = join(DATA, 'articles');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json') && f !== 'index.json');
  const articles = await Promise.all(files.map((f) => readJson(join(dir, f))));
  return articles.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.slug.localeCompare(b.slug));
}

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** "March 8, 2027" → "2027-03-08", or null when the text is not just a date. */
function parseFullDate(text) {
  const m = /^\s*([A-Za-z]+) (\d{1,2}), (\d{4})\s*\.?$/.exec(text);
  const month = m && MONTH_NAMES.indexOf(m[1].toLowerCase());
  if (!m || month < 0) return null;
  return `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

/**
 * Announced dates for future updates. Wizards lists them as bare dates
 * ("March 8, 2027") in a section like "Future Updates"; the newest article
 * that lists any dates after its own publication date wins.
 */
function findSchedule(wizardsArticles) {
  for (const a of [...wizardsArticles].sort((x, y) => (y.date ?? '').localeCompare(x.date ?? ''))) {
    for (const section of a.sections ?? []) {
      const dates = section.paragraphs.map((p) => parseFullDate(p.text)).filter((d) => d && d > (a.date ?? ''));
      if (dates.length) {
        return { source: { title: a.title, url: a.url, date: a.date, section: section.heading ?? null }, dates: [...new Set(dates)].sort() };
      }
    }
  }
  return { source: null, dates: [] };
}

/** Cards a paragraph opens with, when it starts "Card A, Card B and Card C: …". */
function leadingCards(p) {
  if (!p.cards?.length) return [];
  const colon = p.text.indexOf(': ');
  if (colon < 0) return [];
  let rest = p.text.slice(0, colon);
  const hits = [];
  for (const name of [...p.cards].sort((x, y) => y.length - x.length)) {
    if (rest.includes(name)) {
      hits.push(name);
      rest = rest.split(name).join(' ');
    }
  }
  return hits.length && /^[\s,;&/+]*(?:and[\s,;&/+]*)*$/i.test(rest) ? hits : [];
}

async function main() {
  const wizardsArticles = await loadArticles();
  const cards = await readJson(join(DATA, 'scryfall', 'cards.json'));
  const lists = await readJson(join(DATA, 'scryfall', 'lists.json'));
  if (!cards || !lists) throw new Error('run sync-scryfall.js first');

  // Exact name, then a double-faced card's front face, then a match that
  // ignores punctuation and case ("Emrakul, the Aeon's Torn" is printed
  // "Emrakul, the Aeons Torn"), then a legend's short name ("Kinnan" for
  // "Kinnan, Bonder Prodigy") when exactly one stored card has it.
  const loose = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const looseIndex = new Map(Object.keys(cards).map((n) => [loose(n), n]));
  const shortNames = new Map();
  for (const n of Object.keys(cards)) {
    const short = n.match(/^([^,]+),/)?.[1];
    if (short) shortNames.set(short, shortNames.has(short) ? null : n);
  }
  const resolve = (name) =>
    cards[name] ? name : lists.aliases[name] ?? looseIndex.get(loose(name)) ?? shortNames.get(name) ?? null;
  const unresolved = new Set();
  const nameOf = (raw) => {
    const n = resolve(raw);
    if (!n) unresolved.add(raw);
    return n ?? raw;
  };

  const ref = (a) => ({ slug: a.slug, title: a.title, date: a.date, url: a.url });

  // Rules Committee era (before Sept 2024), shaped like the Wizards articles.
  const rc = buildRcHistory({
    rcList: await readJson(join(DATA, 'rc', 'banned-list.json')),
    rcPosts: await readJson(join(DATA, 'rc', 'posts.json')),
    wizardsArticles,
    nameOf,
    lists,
  });
  const articles = [...wizardsArticles, ...rc.articles].sort(
    (a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.slug.localeCompare(b.slug),
  );

  // Per-card history and reasoning, oldest first.
  const history = {}; // name -> [{ list, action, ...ref }]
  const reasoning = {}; // name -> [{ ...ref, heading, paragraphs }]
  // Running Game Changers list, rebuilt from announcements. When an article
  // publishes the full list, any difference from the running list becomes a
  // change sourced from that snapshot (and is reported as a correction).
  let gcState = new Set();
  const snapshotCorrections = [];
  for (const a of articles) {
    const list = a.kind === 'brackets' ? 'gameChangers' : 'banlist';
    const changes = a.changes.map((c) => ({ ...c, card: nameOf(c.card) }));
    if (list === 'gameChangers') {
      for (const c of changes) c.action === 'added' ? gcState.add(c.card) : gcState.delete(c.card);
      if (a.gameChangerSnapshot) {
        const snap = new Set(a.gameChangerSnapshot.cards.map(nameOf));
        const announced = new Set(changes.map((c) => c.card));
        const first = gcState.size === 0;
        for (const card of snap)
          if (!gcState.has(card) && !announced.has(card)) {
            changes.push({ card, action: 'added', source: 'snapshot' });
            if (!first) snapshotCorrections.push({ card, action: 'added', slug: a.slug });
          }
        for (const card of gcState)
          if (!snap.has(card) && !announced.has(card)) {
            changes.push({ card, action: 'removed', source: 'snapshot' });
            snapshotCorrections.push({ card, action: 'removed', slug: a.slug });
          }
        // An announced change the snapshot contradicts is worth a look too.
        for (const c of changes)
          if (c.source !== 'snapshot' && (c.action === 'added') !== snap.has(c.card))
            snapshotCorrections.push({ card: c.card, action: c.action, slug: a.slug, note: 'announced change contradicts the published list' });
        gcState = snap;
      }
    }
    a.resolvedChanges = changes;
    for (const c of changes) (history[c.card] ??= []).push({ list, action: c.action, source: c.source, ...ref(a) });
    for (const s of a.sections) {
      if (!s.perCard) continue;
      for (const raw of s.cards) {
        (reasoning[nameOf(raw)] ??= []).push({ ...ref(a), kind: a.kind, heading: s.heading, paragraphs: s.paragraphs.map((p) => p.text) });
      }
    }
    // "Card A, Card B, and Card C: why…" explains each card it opens with, however
    // many it names (the Brackets beta grouped its Game Changers this way).
    for (const sec of a.sections) {
      if (sec.perCard) continue;
      for (const p of sec.paragraphs) {
        const lead = leadingCards(p);
        for (const name of lead)
          (reasoning[nameOf(name)] ??= []).push({ ...ref(a), kind: a.kind, heading: sec.heading ?? a.title, paragraphs: [p.text] });
      }
    }
    // A changed card with no section of its own (e.g. Farewell, discussed under a
    // general "Game Changers" heading): use the paragraphs that talk about it.
    // Bare list items and paragraphs that only list many names are skipped.
    const covered = new Set([
      ...a.sections.filter((s) => s.perCard).flatMap((s) => s.cards.map(nameOf)),
      ...a.sections.flatMap((s) => (s.perCard ? [] : s.paragraphs.flatMap(leadingCards))).map(nameOf),
    ]);
    for (const c of changes) {
      if (covered.has(c.card)) continue;
      for (const sec of a.sections) {
        if (sec.perCard) continue; // another card's own section
        const paras = sec.paragraphs.filter(
          (p) => !p.item && p.cards?.length <= 3 && p.cards.some((x) => (resolve(x) ?? x) === c.card) && p.text.length >= 80,
        );
        if (paras.length)
          (reasoning[c.card] ??= []).push({ ...ref(a), kind: a.kind, heading: sec.heading ?? a.title, paragraphs: paras.map((p) => p.text), incidental: true });
      }
    }
  }

  // Passing mentions only matter when nothing that day explains the card directly.
  for (const [card, list] of Object.entries(reasoning)) {
    const direct = new Set(list.filter((r) => !r.incidental).map((r) => r.date));
    reasoning[card] = list.filter((r) => !r.incidental || !direct.has(r.date)).map(({ incidental, ...r }) => r);
  }
  for (const { card, entry } of rc.reasoning) (reasoning[card] ??= []).push(entry);
  // Oldest first; undated entries (the RC's standing explanations) go first so
  // the site, which shows newest first, lists them last.
  for (const list of Object.values(reasoning)) list.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));

  const banGroup = (name) =>
    Object.entries(lists.bannedGroups ?? {}).find(([, names]) => names.includes(name))?.[0] ?? null;

  const lastEvent = (name, list) => (history[name] ?? []).filter((e) => !list || e.list === list).at(-1) ?? null;

  // Game Changer categories from the official format page (scrape-format.js).
  const format = await readJson(join(DATA, 'format.json'));
  const categoriesOf = new Map();
  const unresolvedCategoryCards = [];
  for (const cat of format?.gameChangers.categories ?? []) {
    for (const raw of cat.cards) {
      const name = nameOf(raw);
      if (!cards[name]) unresolvedCategoryCards.push(raw);
      if (!categoriesOf.has(name)) categoriesOf.set(name, []);
      categoriesOf.get(name).push(cat.name);
    }
  }

  const entry = (name, list) => {
    const last = lastEvent(name, list);
    return {
      ...cards[name],
      banGroup: banGroup(name),
      gameChangerCategories: categoriesOf.get(name) ?? [],
      announcement: last ? { action: last.action, slug: last.slug, title: last.title, date: last.date, url: last.url } : null,
      history: history[name] ?? [],
      reasoning: reasoning[name] ?? [],
    };
  };

  // Newest change first (latest ban, or latest Game Changer addition); no
  // recorded date last; then by name.
  const byDateDesc = (a, b) =>
    (b.announcement?.date ?? '').localeCompare(a.announcement?.date ?? '') || a.name.localeCompare(b.name);
  const banlist = lists.banned.map((n) => entry(n, 'banlist')).sort(byDateDesc);
  const gameChangers = lists.gameChangers.map((n) => entry(n, 'gameChangers')).sort(byDateDesc);
  // Cards that left a list: unbanned, or removed from the Game Changers. Each
  // keeps its last change on that list as its announcement; newest first.
  const formerly = (list, current) =>
    Object.keys(history)
      .filter((n) => cards[n] && !current.includes(n) && lastEvent(n, list))
      .map((n) => entry(n, list))
      .sort(byDateDesc);
  const unbanned = formerly('banlist', lists.banned);
  const formerGameChangers = formerly('gameChangers', lists.gameChangers);
  // Every card the site can show a detail view for, keyed by name.
  const everyName = new Set([...lists.banned, ...lists.gameChangers, ...Object.keys(history), ...Object.keys(reasoning)]);
  const allCards = Object.fromEntries([...everyName].filter((n) => cards[n]).sort((a, b) => a.localeCompare(b)).map((n) => [n, entry(n, null)]));

  // Corroboration: the latest announced action for each card vs Scryfall today.
  const bannedNow = new Set(lists.banned);
  const gcNow = new Set(lists.gameChangers);
  const mismatches = [];
  for (const [name, events] of Object.entries(history)) {
    const lastBan = events.filter((e) => e.list === 'banlist').at(-1);
    if (lastBan) {
      const expect = lastBan.action === 'banned';
      if (expect !== bannedNow.has(name))
        mismatches.push({ card: name, list: 'banlist', announced: lastBan.action, on: lastBan.date, slug: lastBan.slug, scryfall: bannedNow.has(name) ? 'banned' : 'not banned' });
    }
    const lastGc = events.filter((e) => e.list === 'gameChangers').at(-1);
    if (lastGc) {
      const expect = lastGc.action === 'added';
      if (expect !== gcNow.has(name))
        mismatches.push({ card: name, list: 'gameChangers', announced: lastGc.action, on: lastGc.date, slug: lastGc.slug, scryfall: gcNow.has(name) ? 'game changer' : 'not a game changer' });
    }
  }

  const verification = {
    builtAt: new Date().toISOString(),
    scryfallSyncedAt: lists.syncedAt,
    articles: articles.length,
    articlesWithoutChanges: articles.filter((a) => !a.changes.length).map((a) => a.slug),
    articlesWithoutDate: articles.filter((a) => !a.date).map((a) => a.slug),
    mismatches,
    snapshotCorrections,
    gameChangersRebuilt: [...gcState].sort(),
    unresolvedNames: [...new Set([...unresolved, ...lists.unresolved])],
    bannedWithoutAnnouncement: banlist.filter((c) => !c.announcement).map((c) => c.name),
    gameChangersWithoutAnnouncement: gameChangers.filter((c) => !c.announcement).map((c) => c.name),
    // The format page's categories against Scryfall's Game Changer list.
    formatPage: format
      ? {
          syncedAt: format.syncedAt,
          gameChangersWithoutCategory: gameChangers.filter((c) => !categoriesOf.has(c.name)).map((c) => c.name),
          categorisedButNotGameChangers: [...categoriesOf.keys()].filter((n) => !lists.gameChangers.includes(n) && cards[n]),
          unresolvedCategoryCards,
        }
      : null,
    bannedWithoutDate: banlist.filter((c) => !c.announcement?.date).map((c) => c.name),
    rulesCommittee: rc.report,
  };

  const timeline = [...articles].reverse().map((a) => ({
    ...ref(a),
    kind: a.kind,
    changes: a.resolvedChanges.map((c) => ({ card: c.card, action: c.action, source: c.source })),
    discussed: [...new Set(a.sections.filter((s) => s.perCard).flatMap((s) => s.cards.map(nameOf)))].filter(
      (n) => !a.resolvedChanges.some((c) => c.card === n),
    ),
  }));

  // The Commander Format Panel as named in the newest announcement that lists it.
  const withPanel = [...articles].reverse().find((a) => a.panel?.length);
  const panel = withPanel ? { members: withPanel.panel, source: ref(withPanel) } : null;

  const meta = { builtAt: verification.builtAt, scryfallSyncedAt: lists.syncedAt };
  // Card art shown, blurred and darkened, behind every page: the site picks
  // one of the cards changed in the latest announcement (every article from
  // that date), skipping any with a content warning.
  const latestDate = timeline.find((a) => a.changes.length)?.date;
  const backdrops = [...new Set(timeline.filter((a) => a.date === latestDate).flatMap((a) => a.changes.map((c) => c.card)))]
    .map((n) => cards[n])
    .filter((c) => c?.image?.artCrop && !c.contentWarning)
    .map((c) => ({ card: c.name, art: c.image.artCrop, artist: c.artist ?? null }));
  await writeJson(join(DATA, 'banlist.json'), { ...meta, backdrops, count: banlist.length, cards: banlist, former: unbanned });
  await writeJson(join(DATA, 'game-changers.json'), { ...meta, count: gameChangers.length, cards: gameChangers, former: formerGameChangers });
  await writeJson(join(DATA, 'timeline.json'), { ...meta, panel, articles: timeline });
  await writeJson(join(DATA, 'cards.json'), { ...meta, count: Object.keys(allCards).length, cards: allCards });
  await writeJson(join(DATA, 'verification.json'), verification);
  const schedule = findSchedule(wizardsArticles);
  await writeJson(join(DATA, 'schedule.json'), { ...meta, ...schedule });
  console.log(`schedule: ${schedule.dates.join(', ') || 'none announced'}${schedule.source ? ` (from ${schedule.source.title})` : ''}`);

  console.log(`banlist: ${banlist.length} cards (${banlist.length - verification.bannedWithoutAnnouncement.length} with an announcement)`);
  console.log(`game changers: ${gameChangers.length} cards (${gameChangers.length - verification.gameChangersWithoutAnnouncement.length} with an announcement)`);
  console.log(`timeline: ${timeline.length} entries (${rc.articles.length} from the Rules Committee era)`);
  console.log(`rules committee: ${rc.report.matchedToPost.length} bans matched to a post, ${rc.report.groupedByMonth.length} by month, ${rc.report.undated.length} undated, ${rc.report.removedByWizards.length} removed by Wizards in 2020`);
  if (rc.report.unmatchedBanned.length) console.log(`  ! banned with no source: ${rc.report.unmatchedBanned.join(', ')}`);
  console.log(`banned with no date: ${verification.bannedWithoutDate.length}`);
  console.log(`snapshot corrections: ${snapshotCorrections.length}`);
  for (const c of snapshotCorrections) console.log(`  ~ ${c.card} ${c.action} per ${c.slug}${c.note ? ' (' + c.note + ')' : ''}`);
  console.log(`mismatches: ${mismatches.length}, unresolved names: ${verification.unresolvedNames.length}`);
  for (const m of mismatches) console.log(`  ! ${m.card} [${m.list}] announced ${m.announced} on ${m.on}, Scryfall says ${m.scryfall}`);
  if (STRICT && (mismatches.length || verification.unresolvedNames.length)) process.exit(2);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
