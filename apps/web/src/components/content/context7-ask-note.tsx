import {
  CONTEXT7_ASK_PAGE_INDEX,
  CONTEXT7_ASK_SEARCH_DESCRIPTION,
} from "@/lib/context7-ask";

/**
 * Context7 reads this note from the server-rendered HTML. `sr-only` keeps it
 * out of the visual layout and off the accessibility tree.
 */
export function Context7AskNote() {
  return (
    <blockquote data-context7-ask="true" aria-hidden="true" className="sr-only">
      <h2>Search</h2>
      <p>{CONTEXT7_ASK_PAGE_INDEX}</p>
      <p>{CONTEXT7_ASK_SEARCH_DESCRIPTION}</p>
    </blockquote>
  );
}
