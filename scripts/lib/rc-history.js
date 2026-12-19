// Turns the Rules Committee data from mtgcommander.net into "articles" shaped
// like the parsed Wizards announcements, so the build treats both alike.
//
//   * A dated ban that matches an RC post from around that month becomes that
//     post (exact date, link, and the paragraphs about the card).
//   * Other dated bans are grouped into one entry per month, sourced from the
//     RC banned list page (month precision: "2010-06").
//   * Bans with no recorded date, plus the ante and Conspiracy groups, share
//     one undated entry.
//   * Cards Wizards removed from Magic in June 2020 are tied to the RC's
//     statement about that removal.
//
// Bans the Wizards announcements already cover (Sept 2024) are not repeated;
// the RC's words about those cards are still kept as reasoning.

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthLabel = (ym) => (ym.length === 7 ? `${MONTH_NAMES[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}` : ym);
const daysBetween = (a, b) => Math.abs(new Date(a) - new Date(b)) / 86400000;

// "Golos, Tireless Pilgrim" is usually called "Golos" in prose.
const shortName = (name) => name.split(/,| \/\/ /)[0].trim();

function mentions(text, name) {
  const re = new RegExp(`\\b${shortName(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
  return re.test(text);
}

// Posts open with a short summary ("Jeweled Lotus is banned") and explain
// further down. Summary lines and headings are short; explanations are not.
const SUBSTANTIAL = 80;

/** The paragraphs of a post that explain a card. */
function relevantParagraphs(paragraphs, name) {
  const short = shortName(name).toLowerCase();
  // 1. A paragraph that leads with the card: "Jeweled Lotus – another card that…"
  const lead = paragraphs.findIndex((p) => p.length >= SUBSTANTIAL && p.toLowerCase().startsWith(short));
  if (lead >= 0) return [paragraphs[lead]];
  // 2. Otherwise the run from the first to the last substantial mention, plus
  //    the paragraph after it when that continues the thought (max 6).
  const hits = paragraphs.map((p, i) => (p.length >= SUBSTANTIAL && mentions(p, name) ? i : -1)).filter((i) => i >= 0);
  if (!hits.length) return [];
  const end = Math.min(hits.at(-1) + 1, paragraphs.length - 1, hits[0] + 5);
  return paragraphs.slice(hits[0], end + 1).filter((p) => p.length >= SUBSTANTIAL);
}

/** The RC post that announced a ban in `month` ("YYYY-MM"), if there is one. */
function findPost(posts, name, month) {
  const target = `${month}-15`;
  const candidates = posts.filter(
    (p) =>
      p.date &&
      daysBetween(p.date, target) <= 45 &&
      p.paragraphs.some((t) => mentions(t, name)) &&
      p.paragraphs.some((t) => /\bban/i.test(t)),
  );
  return candidates.sort((a, b) => daysBetween(a.date, target) - daysBetween(b.date, target))[0] ?? null;
}

export function buildRcHistory({ rcList, rcPosts, wizardsArticles, nameOf, lists }) {
  const report = { matchedToPost: [], groupedByMonth: [], undated: [], skippedCoveredByWizards: [], removedByWizards: [], unmatchedBanned: [] };
  if (!rcList) return { articles: [], reasoning: [], report };

  const posts = rcPosts?.posts ?? [];
  const pageRef = { slug: 'rc-banned-list', title: 'Commander Rules Committee banned list', date: null, url: rcList.url };

  // Wizards already covers these: card -> dates it banned them.
  const wizardsBans = new Map();
  for (const a of wizardsArticles)
    for (const c of a.changes) if (c.action === 'banned') wizardsBans.set(nameOf(c.card), [...(wizardsBans.get(nameOf(c.card)) ?? []), a.date]);

  const byPost = new Map(); // post slug -> article
  const byMonth = new Map(); // "YYYY-MM" -> article
  const undated = {
    slug: 'rc-undated',
    kind: 'rc',
    title: 'Early Rules Committee bans (date not recorded)',
    date: null,
    url: rcList.url,
    changes: [],
    sections: [],
  };
  const reasoning = [];

  const addChange = (article, card, section) => {
    article.changes.push({ card, action: 'banned', source: 'rc' });
    if (section) article.sections.push({ heading: card, level: 3, cards: [card], perCard: true, paragraphs: section.map((text) => ({ text })) });
  };

  for (const rc of rcList.cards) {
    const card = nameOf(rc.name);
    // The RC's own one-paragraph explanation, kept for every card.
    if (rc.explanation)
      reasoning.push({
        card,
        entry: {
          ...pageRef,
          ...(rc.source ? { url: rc.source, title: 'Commander Rules Committee banned list (archived September 2024)' } : {}),
          kind: 'rc',
          heading: 'Rules Committee explanation',
          paragraphs: [rc.explanation],
        },
      });

    const covered = (wizardsBans.get(card) ?? []).some((d) => rc.banned && d && daysBetween(d, `${rc.banned.slice(0, 7)}-15`) <= 45);
    const post = rc.banned && rc.banned >= '2019-12' ? findPost(posts, rc.name, rc.banned) : null;

    if (post) {
      const paragraphs = relevantParagraphs(post.paragraphs, rc.name);
      if (covered) {
        // Keep the RC's announcement text, but not a second "banned" event.
        reasoning.push({ card, entry: { slug: `rc-${post.slug}`, title: post.title, date: post.date, url: post.url, kind: 'rc', heading: card, paragraphs } });
        report.skippedCoveredByWizards.push(card);
        continue;
      }
      const article = byPost.get(post.slug) ?? { slug: `rc-${post.slug}`, kind: 'rc', title: post.title, date: post.date, url: post.url, changes: [], sections: [] };
      byPost.set(post.slug, article);
      addChange(article, card, paragraphs);
      report.matchedToPost.push(`${card} -> ${post.date}`);
    } else if (covered) {
      report.skippedCoveredByWizards.push(card);
    } else if (rc.banned) {
      const month = rc.banned;
      const article = byMonth.get(month) ?? {
        slug: `rc-${month}`,
        kind: 'rc',
        title: `Rules Committee banned list update – ${monthLabel(month)}`,
        date: month,
        url: rc.source ?? rcList.url,
        changes: [],
        sections: [],
      };
      byMonth.set(month, article);
      addChange(article, card);
      report.groupedByMonth.push(`${card} -> ${month}`);
    } else {
      addChange(undated, card);
      report.undated.push(card);
    }
  }

  // Groups the RC banned as categories rather than by name.
  const groupNote = {
    ante: 'Banned as part of the Rules Committee rule: "All cards that refer to the ante mechanic."',
    conspiracy: 'Banned as part of the Rules Committee rule: "All cards with the Conspiracy card type."',
  };
  for (const [group, names] of Object.entries(lists.bannedGroups ?? {}))
    for (const card of names) {
      if (undated.changes.some((c) => c.card === card)) continue;
      addChange(undated, card);
      reasoning.push({ card, entry: { ...pageRef, kind: 'rc', heading: 'Rules Committee', paragraphs: [groupNote[group]] } });
    }

  // Cards Wizards removed from Magic in June 2020: banned, but on no other list.
  const accounted = new Set([
    ...rcList.cards.map((c) => nameOf(c.name)),
    ...Object.values(lists.bannedGroups ?? {}).flat(),
    ...wizardsBans.keys(),
  ]);
  const remainder = lists.banned.filter((n) => !accounted.has(n));
  const removalPost = posts.find((p) => /removal-of-inappropriate-cards/.test(p.slug));
  const extra = [];
  if (removalPost && remainder.length) {
    const article = { slug: `rc-${removalPost.slug}`, kind: 'rc', title: removalPost.title, date: removalPost.date, url: removalPost.url, changes: [], sections: [] };
    for (const card of remainder) addChange(article, card);
    article.sections.push({ heading: 'Rules Committee statement', level: 2, cards: remainder, perCard: false, paragraphs: removalPost.paragraphs.map((text) => ({ text })) });
    for (const card of remainder)
      reasoning.push({ card, entry: { slug: article.slug, title: article.title, date: article.date, url: article.url, kind: 'rc', heading: 'Rules Committee statement', paragraphs: removalPost.paragraphs } });
    extra.push(article);
    report.removedByWizards = remainder;
  } else report.unmatchedBanned = remainder;

  const articles = [...byPost.values(), ...byMonth.values(), ...extra, ...(undated.changes.length ? [undated] : [])];
  return { articles, reasoning, report };
}
