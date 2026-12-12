import { createContentCueMatcher, createQueryCueMatcher } from "./queryCuePolarity";
import { stripCreditBoilerplate } from "./features";

// Keep catalogue identities intact. Only the soft discovery projection uses aliases.
export function normalizeDiscoveryLanguage(query: string) {
  const cues = createQueryCueMatcher(query);
  return query.replace(
    /["“][^"”]*["”]|(?:^|\s)['‘][^'’]*['’]|\b(?:like|similar to)\s+[^,;.\n]+|\b(?:cosy|humour|sci\s*fi|light[- ]hearted|rom[-\s]?coms?|feel\s*good)\b/gi,
    (phrase) => {
      switch (phrase.toLowerCase().replace(/[-\s]+/g, "")) {
        case "cosy": return "cozy";
        case "humour": return "humor";
        case "scifi": return "sci-fi";
        case "lighthearted": return "lighthearted";
        case "romcom":
        case "romcoms": return cues.allows(phrase) ? "romantic comedy" : phrase;
        case "feelgood": return cues.allows(phrase) ? "feel-good" : phrase;
        default: return phrase;
      }
    }
  );
}

const playfulRequest = /\b(?:playful|whimsical|light[- ]?hearted|mischievous)\b/i;
const grittyRequest = /\b(?:gritty|hard[- ]edged|unflinching)\b/i;
const playfulEvidence = /\b(?:playful|whimsical|light[- ]?hearted|mischievous|mischief|madcap|zany|slapstick|hijinks|antics|banter|pranks?|misadventures?|hilarious|wisecracking|screwball|goofy|cheeky|wacky)\b/i;
const grittyEvidence = /\b(?:gritty|hard[- ]edged|unflinching|unsparing|ruthless|brutal(?:ly|ity)?|bloodshed|bleak|merciless|bloodthirsty|blood[- ]soaked|unforgiving|battle[- ]hardened)\b/i;

/** A tone is a soft preference. Genre tags, title words and credit names are not tone evidence. */
export function requestedTone(query: string) {
  const cues = createQueryCueMatcher(query.replace(/["“][^"”]*["”]/g, ""));
  const playful = cues.has(playfulRequest);
  const gritty = cues.has(grittyRequest);
  if (playful === gritty) return undefined;
  return playful ? "playful" : "gritty";
}

export function storyToneAdjustment(summary: string | undefined, requested: "playful" | "gritty") {
  if (!summary) return 0;
  const cues = createContentCueMatcher(stripCreditBoilerplate(summary));
  const playful = cues.has(playfulEvidence);
  const gritty = cues.has(grittyEvidence);
  if (playful === gritty) return 0;
  return (requested === "playful") === playful ? 18 : -18;
}
