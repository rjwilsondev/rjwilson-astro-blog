export type ProfanityAction = "allow" | "flag" | "block";

export interface ProfanityDecision {
  action: ProfanityAction;
  matches: string[];
}

export interface ProfanityFilter {
  inspect(text: string): ProfanityDecision;
}

/**
 * Placeholder. The comments feature replaces this with the word list and
 * the block-versus-flag rules. Until then every string is allowed.
 */
export class PassthroughProfanityFilter implements ProfanityFilter {
  inspect(_text: string): ProfanityDecision {
    return { action: "allow", matches: [] };
  }
}
