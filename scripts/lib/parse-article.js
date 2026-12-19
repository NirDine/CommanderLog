// Turns a magic.wizards.com announcement page into structured data.
//
// Pages are server-rendered. The article body is a flat run of <h2>/<h3>/<p>
// blocks; card names appear as <auto-card>Name</auto-card> inline and as
// <magic-card>Name</magic-card> image blocks under a heading.

import * as cheerio from 'cheerio';

export const PARSER_VERSION = 6;

const ACTION_WORDS = {
  banned: 'banned',
  unbanned: 'unbanned',
  restricted: 'restricted',
  unrestricted: 'unrestricted',
};

const clean = (s) => s.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
const uniq = (xs) => [...new Set(xs)];

/** Which kind of Commander article a slug is, or null if it is not one we track. */
export function classifySlug(slug) {
  if (!/commander/.test(slug)) return null;
  if (/ban|restrict/.test(slug)) return 'banlist';
  if (/bracket|game-changer/.test(slug)) return 'brackets';
  return null;
}

function cardNames($, el, selector = 'auto-card, magic-card') {
  return uniq(
    $(el)
      .find(selector)
      .addBack(selector)
      .map((_, c) => clean($(c).text()))
      .get()
      .filter(Boolean),
  );
}

// The element with the most direct <p> children is the article body.
function findBody($) {
  let best = null;
  let bestCount = 0;
  $('div, section, article').each((_, el) => {
    const n = $(el).children('p').length;
    if (n > bestCount) {
      best = el;
      bestCount = n;
    }
  });
  return best;
}

/** Flatten the body into blocks: heading | p | cards | list. */
function readBlocks($, body) {
  const blocks = [];
  $(body)
    .children()
    .each((_, el) => {
      const tag = el.tagName?.toLowerCase();
      if (/^h[1-6]$/.test(tag)) {
        blocks.push({ type: 'heading', level: Number(tag[1]), text: clean($(el).text()) });
      } else if (tag === 'p' || tag === 'blockquote') {
        // Split on <br> so one-line-per-card summaries stay separate.
        const html = $(el).html() ?? '';
        const lines = html.split(/<br\s*\/?>/i).map((part) => {
          const $part = cheerio.load(`<div>${part}</div>`, null, false);
          return { text: clean($part.root().text()), cards: cardNames($part, $part.root()) };
        });
        const text = clean($(el).text());
        if (text) blocks.push({ type: 'p', text, cards: cardNames($, el), lines });
      } else if (tag === 'ul' || tag === 'ol') {
        $(el)
          .children('li')
          .each((_, li) => {
            const text = clean($(li).text());
            const cards = cardNames($, li);
            if (text) blocks.push({ type: 'p', item: true, text, cards, lines: [{ text, cards }] });
          });
      } else {
        // Layout wrappers (e.g. a grid of category columns) can hide headings;
        // surface them so the previous section ends here.
        const nested = $(el).find('h2, h3, h4');
        if (nested.length) {
          const level = Math.min(...nested.map((_, h) => Number(h.tagName[1])).get());
          const text = clean(nested.map((_, h) => $(h).text()).get().join(' / '));
          blocks.push({ type: 'heading', level, text });
        }
        const magic = cardNames($, el, 'magic-card');
        if (magic.length) blocks.push({ type: 'cards', cards: magic });
        else {
          const text = clean($(el).text());
          const cards = cardNames($, el);
          if (text && cards.length) blocks.push({ type: 'p', text, cards, lines: [{ text, cards }] });
        }
      }
    });
  return blocks;
}

/** Does a heading consist only of card names (from `candidates`) and separators? */
function headingCards(heading, candidates) {
  let rest = ` ${heading} `;
  const hits = [];
  for (const name of [...candidates].sort((a, b) => b.length - a.length)) {
    if (rest.includes(name)) {
      hits.push(name);
      rest = rest.split(name).join(' ');
    }
  }
  // Names may be separated by commas, semicolons ("A; B; and C"), "&", "/", "+" or "and".
  return hits.length && /^[\s,;&/+]*(?:and[\s,;&/+]*)*$/i.test(rest) ? hits : [];
}

function actionIn(text) {
  if (/\bremov\w* from the ban/i.test(text)) return 'unbanned';
  const m = text.match(/\b(unbanned|unrestricted|banned|restricted)\b/i);
  return m ? ACTION_WORDS[m[1].toLowerCase()] : null;
}

function gameChangerCue(text) {
  if (/\b(stayed|remained|remaining on|staying)\b/i.test(text)) return 'none';
  const remove = /\b(coming off|remove|removing|removals?|removed|no longer)\b|\boff the (game changers )?list\b/i.test(text);
  const add = /\b(additions?|adding|added)\b|\b(is|are) now (on the game changers list|a game changer)/i.test(text);
  if (remove && !add) return 'removed';
  if (add && !remove) return 'added';
  return null;
}

// Sentence-level statements such as "Biorhythm will be going on the Game
// Changers list" or "X is no longer a Game Changer". Negations ("is not going
// on the list") are ignored.
function gameChangerStatement(sentence) {
  if (/\bnot\b|n't\b/i.test(sentence)) return null;
  if (
    /\b(is|are) now (on|added to) the game changers list\b|\b(is|are|will be) going (on|onto) the game changers list\b|\b(is|are|will be) (being )?added to the game changers list\b|\b(is|are) now a game changer\b|\bnew (card|addition)s? (on|to) the game changers list\b/i.test(
      sentence,
    )
  )
    return 'added';
  if (/\b(is|are) no longer (a game changer|on the game changers list)\b|\b(is|are|will be) (coming|going) off the game changers list\b/i.test(sentence))
    return 'removed';
  return null;
}

// Commander Format Panel roster: Wizards ends some announcements with the
// members' names, one link per line, each to the member's social profile.
// Returns [{ name, url }], or null.
function panelRoster($, body) {
  if (!/Commander Format Panel/i.test($(body).text())) return null;
  let roster = null;
  $(body)
    .find('p')
    .each((_, el) => {
      const $el = $(el);
      const links = $el.children('a');
      // Only links and line breaks, and at least five of them.
      const onlyLinks = $el.contents().toArray().every((n) => (n.type === 'text' ? !n.data.trim() : ['a', 'br'].includes(n.tagName)));
      if (onlyLinks && links.length >= 5) roster = links
          .map((_, a) => {
            const href = $(a).attr('href') ?? '';
            return { name: clean($(a).text()), url: /^https:\/\//.test(href) ? href : null };
          })
          .get()
          .filter((m) => m.name);
    });
  return roster;
}

function parseDate($, blocks) {
  const announced = blocks.find((b) => b.type === 'p' && /^Announcement date:/i.test(b.text));
  const raw = announced ? announced.text.replace(/^Announcement date:\s*/i, '') : clean($('time').first().text());
  const d = new Date(`${raw} UTC`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/** Group blocks into sections, one per heading. */
function buildSections(blocks, allCards) {
  const sections = [];
  let current = { heading: null, level: 1, parent: null, cards: [], paragraphs: [] };
  let parentH2 = null;
  for (const b of blocks) {
    if (b.type === 'heading') {
      if (b.level === 1) continue;
      sections.push(current);
      if (b.level === 2) parentH2 = b.text;
      current = { heading: b.text, level: b.level, parent: b.level > 2 ? parentH2 : null, cards: [], paragraphs: [] };
    } else if (b.type === 'cards') {
      current.cards.push(...b.cards);
    } else if (b.type === 'p') {
      current.paragraphs.push({ text: b.text, cards: b.cards, lines: b.lines, item: Boolean(b.item) });
    }
  }
  sections.push(current);

  for (const s of sections) {
    s.cards = uniq(s.cards);
    s.subjectCards = [];
    s.headingAction = null;
    if (!s.heading) continue;
    const prefix = s.heading.match(/^(Un)?(banned|restricted)\s*:\s*(.+)$/i);
    const named = headingCards(prefix ? prefix[3] : s.heading, s.cards.length ? s.cards : allCards);
    s.headingAction = prefix ? actionIn(`${prefix[1] ?? ''}${prefix[2]}`) : null;
    // Only a heading that names nothing but cards makes a per-card section.
    s.subjectCards = named;
  }
  return sections;
}

function banChanges(sections) {
  const changes = [];
  const seen = new Set();
  const add = (card, action, source) => {
    if (!action || seen.has(card)) return;
    seen.add(card);
    changes.push({ card, action, source });
  };
  // The summary is everything before the first heading: "X is banned." lines.
  for (const p of sections[0]?.paragraphs ?? []) {
    for (const line of p.lines) {
      if (/^(Announcement|Effective) date/i.test(line.text)) continue;
      const action = actionIn(line.text);
      for (const card of line.cards) add(card, action, 'summary');
    }
  }
  // Fall back to "Banned: X" / "Unbanned: X" headings.
  for (const s of sections) if (s.headingAction) for (const card of s.subjectCards) add(card, s.headingAction, 'heading');
  return changes;
}

function gameChangerChanges(sections) {
  const changes = [];
  const seen = new Set();
  const add = (card, action, source) => {
    if (seen.has(card)) return;
    seen.add(card);
    changes.push({ card, action, source });
  };
  let mode = null;
  let inGcPart = false;
  for (const s of sections) {
    if (s.level === 2) {
      inGcPart = /game changer/i.test(s.heading ?? '');
      mode = null;
    }
    if (!inGcPart) continue;
    // Headings like "Removals", "Additions" or "Cards That Stayed" set the direction.
    if (s.level >= 3 && !s.subjectCards.length) {
      const cue = gameChangerCue(s.heading ?? '');
      if (cue) mode = cue;
    }
    const act = mode === 'added' || mode === 'removed' ? mode : null;
    if (act && s.level >= 3 && s.subjectCards.length) for (const card of s.subjectCards) add(card, act, 'context');
    for (const p of s.paragraphs) {
      const current = mode === 'added' || mode === 'removed' ? mode : null;
      // Bullet lists of bare card names under an addition/removal cue.
      if (p.item && current && headingCards(p.text, p.cards).length) for (const card of p.cards) add(card, current, 'list');
      // Explicit statements about specific cards.
      const sentences = p.text.split(/(?<=[.!?])\s+/);
      for (const sentence of sentences) {
        const direct = gameChangerStatement(sentence);
        if (!direct) continue;
        let named = p.cards.filter((c) => sentence.includes(c));
        // "a new card on the Game Changers list. ... : Farewell." names it in a later sentence.
        if (!named.length && /\bnew (card|addition)/i.test(sentence)) named = p.cards;
        for (const card of named) add(card, direct, 'sentence');
      }
      const cue = gameChangerCue(p.text);
      if (cue && !p.cards.length && !p.item) mode = cue;
    }
  }
  return changes;
}

// A <deck-list deck-title="...Game Changers..."> holds the complete list as of
// that article: one card per line, with or without a leading count.
function gameChangerSnapshot($) {
  const list = $('deck-list')
    .filter((_, el) => /game changers/i.test($(el).attr('deck-title') ?? ''))
    .first();
  if (!list.length) return null;
  const names = list
    .find('main-deck')
    .text()
    .split('\n')
    .map((line) => clean(line.replace(/^\s*\d+x?\s+/, '')))
    .filter(Boolean);
  return { title: list.attr('deck-title'), cards: uniq(names) };
}

export function parseArticle(html, { slug, url }) {
  const $ = cheerio.load(html);
  const body = findBody($);
  if (!body) throw new Error(`no article body found in ${slug}`);
  const title = clean($('h1').first().text());
  const blocks = readBlocks($, body);
  const allCards = uniq(blocks.flatMap((b) => b.cards ?? []));
  const sections = buildSections(blocks, allCards);
  const kind = classifySlug(slug);
  const changes = kind === 'banlist' ? banChanges(sections) : gameChangerChanges(sections);

  return {
    slug,
    url,
    kind,
    title,
    date: parseDate($, blocks),
    parserVersion: PARSER_VERSION,
    changes,
    gameChangerSnapshot: gameChangerSnapshot($),
    panel: panelRoster($, findBody($)),
    mentionedCards: allCards,
    sections: sections
      .filter((s) => s.heading || s.paragraphs.length)
      .map((s) => ({
        heading: s.heading,
        level: s.level,
        parent: s.parent,
        cards: s.subjectCards.length ? s.subjectCards : s.cards,
        perCard: s.subjectCards.length > 0,
        paragraphs: s.paragraphs.map(({ text, cards, item }) => (item ? { text, cards, item } : { text, cards })),
      })),
  };
}
