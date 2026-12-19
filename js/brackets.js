// Commander Brackets, from the official format page (data/format.json).

import { accordionItem, esc, loadData, slugify } from './site.js';

/** "Around <b>nine turns</b> of setup" → "~9 turns"; "any turn" → "Any turn". */
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
function setupTurns(bracket) {
  const text = bracket.expect.join(' ').replace(/<[^>]+>/g, '');
  const m = /around (\w+) turns/i.exec(text);
  if (m) return `~${WORDS[m[1].toLowerCase()] ?? m[1]} turns`;
  return /any turn/i.test(text) ? 'Any turn' : '—';
}

/**
 * Game Changers page: how many Game Changers each bracket allows. The count is
 * the headline of each tile; the bracket is a small label above it.
 */
export function mountGcLimits(format) {
  const root = document.getElementById('gc-limits');
  if (!root || !format) return;
  const tiles = format.brackets.list.map((b) => {
    const v = ruleValue(b, RULES[0]);
    // "None" reads better as a count here; "Unlimited" as "No limit".
    const count = v.label === 'None' ? '0' : v.open ? 'No limit' : v.label;
    return `
      <li class="b${b.number}">
        <a href="brackets.html#bracket-${b.number}">
          <span class="gl-bracket">Bracket ${b.number} · ${esc(b.name)}</span>
          <strong class="gl-count${v.open ? ' gl-open' : ''}">${esc(count)}</strong>
          <span class="gl-unit">Game Changers</span>
          ${v.sub ? `<span class="gl-sub">${esc(v.sub)}</span>` : ''}
        </a>
      </li>`;
  });
  root.innerHTML = `
    <div class="gc-limits element">
      <div class="gc-limits-head">
        <h4>How many Game Changers can a deck play?</h4>
        <a href="brackets.html">Compare the Brackets →</a>
      </div>
      <ol class="gc-limit-tiles">${tiles.join('')}</ol>
    </div>`;
}

// ----- Brackets page -----

// The rules every bracket is measured on, in the order the page lists them.
// A bracket that doesn't mention a rule has no limit on it.
const RULES = [
  { key: 'gc', label: 'Game Changers', match: /game changer/i },
  { key: 'turns', label: 'Extra turns', match: /extra turn/i },
  { key: 'combos', label: 'Two-card combos', match: /two-card combo/i },
  { key: 'mld', label: 'Mass land denial', match: /land denial/i },
];

/** One rule's value for a bracket: a short label and whether it's restricted. */
function ruleValue(bracket, rule) {
  const html = bracket.limits.find((l) => rule.match.test(l));
  if (!html) return { label: rule.key === 'gc' ? 'Unlimited' : 'Allowed', open: true, full: null };
  const text = html.replace(/<[^>]+>/g, '');
  const range = /(\d+)\s*-\s*(\d+)/.exec(text);
  if (rule.key === 'gc' && range) {
    const fast = /none from the permanent fast mana/i.test(text) ? 'no fast mana' : /up to (\w+) from the permanent fast mana/i.exec(text)?.[1];
    return { label: `${range[1]}–${range[2]}`, sub: fast ? (fast === 'no fast mana' ? 'none from Fast Mana' : `up to ${WORDS[fast] ?? fast} Fast Mana`) : null, open: false, full: text };
  }
  if (range) return { label: `${range[1]}–${range[2]}`, open: false, full: text };
  if (/^no\b/i.test(text)) return { label: rule.key === 'gc' ? 'None' : 'Not allowed', open: false, full: text };
  return { label: text, open: false, full: text };
}

const page = document.getElementById('brackets');
if (page) {
  try {
    const format = await loadData('format');
    const { brackets, gameChangers } = format;
    const synced = new Date(format.syncedAt).toLocaleDateString('en-US', { dateStyle: 'medium' });
    const [lead, ...moreOverview] = brackets.overview;

    const column = (b) => {
      const values = RULES.map((r) => ({ rule: r, ...ruleValue(b, r) }));
      return `
        <article class="bk b${b.number}" id="bracket-${b.number}">
          <header class="bk-head">
            <span class="bk-num">${b.number}</span>
            <h3>${esc(b.name)}</h3>
            <span class="bk-pace">${esc(setupTurns(b))} <small>of setup</small></span>
          </header>
          <ul class="bk-expect">${b.expect.filter((x) => !/turns<\/b> of setup|any turn/i.test(x)).map((x) => `<li>${x}</li>`).join('')}</ul>
          <h6 class="bk-label">Unless agreed upon</h6>
          ${values
            .map(
              (v) => `
            <div class="bk-rule ${v.open ? 'open' : 'limited'}" ${v.full ? `title="${esc(v.full)}"` : ''}>
              <span class="bk-rule-name">${esc(v.rule.label)}</span>
              <span class="bk-rule-value">${esc(v.label)}${v.sub ? `<small>${esc(v.sub)}</small>` : ''}</span>
            </div>`,
            )
            .join('')}
        </article>`;
    };

    page.innerHTML = `
      <p class="bk-lead">${lead ?? ''}</p>

      <div class="bk-scale" aria-hidden="true"><span>Socially focused</span><span>High power &amp; competitive</span></div>
      <div class="bk-grid">${brackets.list.map(column).join('')}</div>
      ${brackets.list
        .filter((b) => b.notes.length)
        .map((b) => `<p class="bk-footnote b${b.number}"><span>Bracket ${b.number}</span> ${b.notes.join(' ')}</p>`)
        .join('')}

      <div class="bk-more">
        ${accordionItem('How the brackets work', moreOverview.map((p) => `<p>${p}</p>`).join(''))}
      </div>

      <div class="part-heading bk-gc-head">
        <h2>Game Changers</h2>
        <p>${gameChangers.overview[0] ?? ''}</p>
      </div>
      <div class="gc-categories">
        ${gameChangers.categories
          .map(
            (c) => `<a class="gc-cat element" href="game-changers.html?category=${esc(slugify(c.name))}">
              <strong>${c.cards.length}</strong><span>${esc(c.name)}</span></a>`,
          )
          .join('')}
      </div>
      ${gameChangers.overview.length > 1 ? `<div class="bk-more">${accordionItem('About the categories', gameChangers.overview.slice(1).map((p) => `<p>${p}</p>`).join(''))}</div>` : ''}

      <p class="source-note">From the official <a href="${esc(format.url)}" target="_blank" rel="noopener">Commander format page</a>, maintained by the Commander Format Panel. Last checked ${esc(synced)}.</p>`;
  } catch (err) {
    page.innerHTML = `<p class="muted">Couldn't load the Brackets: ${esc(err.message)}</p>`;
  }
}
