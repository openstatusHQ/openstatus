import type { ComponentType } from "react";

import { CodeListFixture } from "./code-list";
import { EmptyStateFixture } from "./empty-state";
import { EventTypeBadgesFixture } from "./event-type-badges";
import { FieldsFixture } from "./fields";
import { FormCardFixture } from "./form-card";
import { InlineFixture } from "./inline";
import { MonthTableFixture } from "./month-table";
import { NoteFixture } from "./note";
import { OptionListFixture } from "./option-list";
import { PrimitivesFixture } from "./primitives";
import { SectionFixture } from "./section";
import { SharePreviewFixture } from "./share-preview";
import { StatusFixture } from "./status";
import { TableCellFixture } from "./table-cell";
import { VariableSuggestionsFixture } from "./variable-suggestions";

/** Rendered at `/kit/<name>` in development and shot by `pnpm ui:shots`. */
export const fixtures: Record<string, ComponentType> = {
  "code-list": CodeListFixture,
  "empty-state": EmptyStateFixture,
  "event-type-badges": EventTypeBadgesFixture,
  fields: FieldsFixture,
  "form-card": FormCardFixture,
  inline: InlineFixture,
  "month-table": MonthTableFixture,
  note: NoteFixture,
  "option-list": OptionListFixture,
  primitives: PrimitivesFixture,
  section: SectionFixture,
  "share-preview": SharePreviewFixture,
  status: StatusFixture,
  "table-cell": TableCellFixture,
  "variable-suggestions": VariableSuggestionsFixture,
};
