// Scryfall API client.
// Rules (https://scryfall.com/docs/api): send User-Agent and Accept headers,
// and keep to 50-100 ms between requests (about 10 per second at most).
// We use 120 ms to stay safely under that.

import { configureHost, politeFetch } from './polite-fetch.js';

const API = 'https://api.scryfall.com';
configureHost('api.scryfall.com', {
  minIntervalMs: 120,
  headers: { Accept: 'application/json;q=0.9,*/*;q=0.8' },
});

async function getJson(url, init) {
  const res = await politeFetch(url, init);
  return res.json();
}

/** Every card matching a search query, following pagination. */
export async function searchAll(query, { unique = 'cards', order = 'name' } = {}) {
  const cards = [];
  let url = `${API}/cards/search?${new URLSearchParams({ q: query, unique, order })}`;
  while (url) {
    let page;
    try {
      page = await getJson(url);
    } catch (err) {
      if (err.status === 404) return cards; // Scryfall answers 404 for "no results"
      throw err;
    }
    cards.push(...page.data);
    url = page.has_more ? page.next_page : null;
  }
  return cards;
}

/** Look up cards by exact name, 75 per request (Scryfall's collection limit). */
export async function collectionByName(names) {
  const found = [];
  const notFound = [];
  for (let i = 0; i < names.length; i += 75) {
    const identifiers = names.slice(i, i + 75).map((name) => ({ name }));
    const page = await getJson(`${API}/cards/collection`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifiers }),
    });
    found.push(...page.data);
    notFound.push(...(page.not_found ?? []).map((x) => x.name));
  }
  return { found, notFound };
}

/** The slice of a Scryfall card object the site needs. */
export function compactCard(card) {
  const face = card.card_faces?.[0] ?? {};
  const images = card.image_uris ?? face.image_uris ?? {};
  return {
    name: card.name,
    oracleId: card.oracle_id,
    scryfallId: card.id,
    scryfallUri: card.scryfall_uri,
    manaCost: card.mana_cost ?? face.mana_cost ?? '',
    cmc: card.cmc,
    typeLine: card.type_line ?? face.type_line ?? '',
    colorIdentity: card.color_identity,
    commanderLegality: card.legalities?.commander,
    gameChanger: Boolean(card.game_changer),
    edhrecRank: card.edhrec_rank ?? null,
    // Scryfall flags cards whose art or text depicts racism or harmful
    // stereotypes; the site hides their images behind a notice.
    contentWarning: Boolean(card.content_warning),
    image: {
      normal: images.normal ?? null,
      small: images.small ?? null,
      artCrop: images.art_crop ?? null,
    },
    backImage: card.card_faces?.[1]?.image_uris?.normal ?? null,
    artist: card.artist ?? face.artist ?? null,
  };
}
