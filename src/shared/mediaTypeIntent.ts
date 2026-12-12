import type { MediaType } from "./types";

// A bare "show" often starts an instruction, e.g. "only show verified titles".
const singularTvNounPattern =
  /\b(?:a|an|one|another)\s+(?:(?!(?:request|result|list|option|title)s?\b|(?:and|but|then|only|just|please|actually)\b)[a-z0-9'-]+\s+){0,3}show\b/;

/** Keep quoted titles opaque to constraint parsers, including punctuation.
 * The surrounding word checks distinguish single quotes from contractions.
 */
export function maskQuotedTitles(prompt: string) {
  return prompt.replace(/["“][^"“”\n]+["”]|(?<![\p{L}\p{N}])['‘].+?['’](?![\p{L}\p{N}])/gu, " title ");
}

const exclusion = /\b(no|not|without|less|avoid|exclude)\s+(?:(?:a|an|any)\s+)?(?:(animated|animation|anime|cartoon)\s+)?(movies?|films?|(?:tv|television)(?:\s+(?:series|shows?))?|series|shows?|episodes?|seasons?|mini-?series)\b/;

/** Chat-derived filters take precedence at search time, so both paths must
 * interpret a media type correction in the same way. Parse one prompt at a time.
 */
export function parseMediaTypeIntent(prompt: string) {
  const text = maskQuotedTitles(prompt).toLowerCase().replace(/\btv[-\s]?(?:ma|14|pg|g|y7|y)\b/g, "rating");
  const excluded = new Set<MediaType>();
  const positive = text.split(/[,;:.!?\n]|\b(?:but|and|however)\b/).map((clause) => {
    const match = exclusion.exec(clause);
    if (!match) return clause;
    const [, operator, qualifier, type] = match;
    const tail = clause.slice(match.index + match[0].length).trim();
    // "No movies, a comedy" excludes all films. "No movies I've seen" and
    // "no animated series" neither exclude nor request an entire format.
    if (!qualifier && operator !== "less" && (!tail || /^(?:please|thanks|instead|tonight)$/.test(tail))) {
      excluded.add(/^(?:movie|film)/.test(type) ? "movie" : "tv");
    }
    return clause.slice(0, match.index);
  }).join(", ");
  const mentionsTv = /\b(?:tv|television|series|shows|episodes?|seasons?|single-season|miniseries|mini-series)\b/.test(positive)
    || singularTvNounPattern.test(positive) || /\b(?:short|quick)\s+show\b/.test(positive);
  const mediaTypes: MediaType[] = [];
  if (!excluded.has("movie") && (excluded.has("tv") || /\b(?:movies?|films?)\b/.test(positive))) mediaTypes.push("movie");
  if (!excluded.has("tv") && (excluded.has("movie") || mentionsTv)) mediaTypes.push("tv");
  return { mediaTypes: mediaTypes.length ? mediaTypes : undefined, mentionsTv };
}
