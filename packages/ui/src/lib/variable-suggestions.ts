/** A key the field can suggest, with an optional trailing hint (a truncated value). */
export type VariableSuggestion = {
  key: string;
  detail?: string;
};

/** An unclosed `{{` before the caret: where it starts and the partial key typed after it. */
export type OpenToken = {
  start: number;
  query: string;
};

export const DEFAULT_TRIGGER = "{{";
export const DEFAULT_CLOSING = "}}";

const PARTIAL = /^[A-Za-z0-9_]*$/;
const REST_OF_KEY = /^[A-Za-z0-9_]*/;

/**
 * The open token the caret sits in, or null. Open means the text between the
 * last trigger and the caret is key characters only, so a typed closing, a
 * space or anything else ends it.
 */
export function findOpenToken(
  text: string,
  caret: number,
  trigger: string = DEFAULT_TRIGGER,
): OpenToken | null {
  const before = text.slice(0, caret);
  const start = before.lastIndexOf(trigger);
  if (start === -1) return null;
  const query = before.slice(start + trigger.length);
  if (!PARTIAL.test(query)) return null;
  return { start, query };
}

/** Case-insensitive match on the key: prefix matches first, each group in the given order. */
export function filterSuggestions<T extends VariableSuggestion>(
  suggestions: readonly T[],
  query: string,
): T[] {
  const needle = query.toLowerCase();
  if (!needle) return [...suggestions];
  const prefix: T[] = [];
  const contains: T[] = [];
  for (const suggestion of suggestions) {
    const key = suggestion.key.toLowerCase();
    if (key.startsWith(needle)) prefix.push(suggestion);
    else if (key.includes(needle)) contains.push(suggestion);
  }
  return [...prefix, ...contains];
}

/** The range an accepted key replaces and what goes there; `caret` is where the caret lands. */
export type SuggestionEdit = {
  from: number;
  to: number;
  insert: string;
  value: string;
  caret: number;
};

/**
 * Replaces the open token with `{{KEY}}`. The range runs on over the rest of a
 * key and a closing already after the caret, so `{{AP|I_KEY}}` does not end up
 * as `{{KEY}}I_KEY}}`.
 */
export function applySuggestion(
  text: string,
  token: OpenToken,
  caret: number,
  key: string,
  trigger: string = DEFAULT_TRIGGER,
  closing: string = DEFAULT_CLOSING,
): SuggestionEdit {
  const after = text.slice(caret);
  let to = caret + (REST_OF_KEY.exec(after)?.[0].length ?? 0);
  if (text.startsWith(closing, to)) to += closing.length;
  const insert = `${trigger}${key}${closing}`;
  return {
    from: token.start,
    to,
    insert,
    value: text.slice(0, token.start) + insert + text.slice(to),
    caret: token.start + insert.length,
  };
}
