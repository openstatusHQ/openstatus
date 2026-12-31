// Registers every draftable verb as a side effect: a draft row is looked up
// by its verb name, so the registry must be loaded before any draft verb runs.
import "./registry";

export { announceDraftForReview } from "./announce";
export { type Draftable, type DraftSummary, listDraftables } from "./define";
export { discardDraft } from "./discard";
export {
  type DraftableVerb,
  type Drafted,
  type DraftOptions,
  draftReason,
} from "./draftable";
export { type DraftView, draftVersionOf } from "./internal";
export {
  type DraftDetail,
  type DraftWithRelations,
  type ListDraftsResult,
  getDraft,
  listDrafts,
} from "./list";
export { type PublishDraftResult, publishDraft } from "./publish";
export {
  DiscardDraftInput,
  GetDraftInput,
  ListDraftsInput,
  PublishDraftInput,
  UpdateDraftInput,
} from "./schemas";
export { sweepDrafts } from "./sweep";
export { updateDraft } from "./update";
