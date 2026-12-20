export type ProfanityAction = "allow" | "flag" | "block";

export interface ProfanityDecision {
  action: ProfanityAction;
  matches: string[];
}

export interface ProfanityFilter {
  inspect(text: string): ProfanityDecision;
}

/**
 * Placeholder kept for callers that want no filtering.
 * Comment routes use {@link WordListProfanityFilter}.
 */
export class PassthroughProfanityFilter implements ProfanityFilter {
  inspect(_text: string): ProfanityDecision {
    return { action: "allow", matches: [] };
  }
}

const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
  "!": "i",
};

/** Whole-token matches. Substrings such as the letters inside "scunthorpe" are not matches. */
const BLOCKED = [
  "fuck",
  "fucking",
  "motherfucker",
  "shit",
  "bitch",
  "asshole",
  "bastard",
  "cunt",
  "dick",
  "slut",
  "whore",
];

const FLAGGED = ["damn", "hell", "crap", "piss"];

const ALLOWED = new Set([
  "scunthorpe",
  "assassin",
  "classic",
  "assembly",
  "cocktail",
  "hello",
  "shell",
  "sussex",
]);

const SUFFIX = /^(?:s|es|ed|ing|er|ers)$/;

/**
 * Normalizes case, accents, leetspeak, and repeated letters, then matches a
 * small word list on word boundaries. Clean text is allowed, mild profanity
 * is flagged for the moderation queue, and stronger profanity is blocked.
 */
export class WordListProfanityFilter implements ProfanityFilter {
  inspect(text: string): ProfanityDecision {
    const tokens = tokensOf(text);
    const blocked = unique(tokens.flatMap((token) => hits(token, BLOCKED)));
    if (blocked.length > 0) return { action: "block", matches: blocked };
    const flagged = unique(tokens.flatMap((token) => hits(token, FLAGGED)));
    if (flagged.length > 0) return { action: "flag", matches: flagged };
    return { action: "allow", matches: [] };
  }
}

function tokensOf(text: string): string[] {
  const normalized = normalize(text);
  const collapsed = collapseSeparatedLetters(normalized);
  return `${normalized} ${collapsed}`
    .split(/[^a-z]+/)
    .filter((token) => token.length > 0 && !ALLOWED.has(token));
}

function normalize(text: string): string {
  const stripped = text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  let mapped = "";
  for (const char of stripped) {
    mapped += LEET[char] ?? char;
  }
  return mapped.replace(/([a-z])\1{2,}/g, "$1");
}

function collapseSeparatedLetters(value: string): string {
  return value.replace(/\b[a-z](?:[^a-z\s]+[a-z]){2,}\b/g, (match) =>
    match.replace(/[^a-z]/g, ""),
  );
}

function hits(token: string, words: readonly string[]): string[] {
  return words.filter((word) => matchesWord(token, word));
}

function matchesWord(token: string, word: string): boolean {
  if (token === word) return true;
  if (!token.startsWith(word)) return false;
  return SUFFIX.test(token.slice(word.length));
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}
