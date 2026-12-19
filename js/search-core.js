// Word rules shared by the search index builder (scripts/build-search.js) and
// the site's search box, so queries are cut up exactly like the articles were.

// Shorten a word: drop a possessive "'s", any apostrophe, and a plain plural
// "s" so "cards" finds "card".
function stem(w) {
  w = w.replace(/'s$/, '').replace(/'/g, '');
  if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  return w;
}

// Words far too common to search on. They're left out of the index and out of
// searches, so "cost of hybrid" matches the same as "cost hybrid". Stored in
// shortened form, so "does" (→ "doe") is caught too.
export const STOP = new Set(
  `a about above after again against all also am an and any are aren't as at be because been before being below between both but by
   can can't cannot could couldn't did didn't do does doesn't doing don't down during each either else even ever every few for from
   further get gets got had hadn't has hasn't have haven't having he he's her here here's hers herself him himself his how how's i
   i'd i'll i'm i've if in into is isn't it it's its itself just let's like many may me might more most much must mustn't my myself
   no nor not now of off often on once one's only or other others ought our ours ourselves out over own perhaps quite rather really
   same shall shan't she she'd she'll she's should shouldn't so some such than that that's the their theirs them themselves then
   there there's these they they'd they'll they're they've this those though through thus to too under until up upon us very was
   wasn't we we'd we'll we're we've were weren't what what's when when's where where's whether which while who who's whom whose why
   why's will with within without won't would wouldn't yet you you'd you'll you're you've your yours yourself yourselves`
    .split(/\s+/)
    .filter(Boolean)
    .map(stem),
);

// Lowercase, straighten quotes, split into words and shorten each one.
export function tokens(text) {
  return (text.toLowerCase().replace(/[‘’]/g, "'").match(/[a-z0-9][a-z0-9']*/g) ?? []).map(stem);
}
