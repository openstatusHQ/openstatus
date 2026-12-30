import type { ComponentType } from "react";

import { ActionCardFixture } from "./action-card";
import { AppShellFixture } from "./app-shell";
import { BillingOverlayFixture } from "./billing-overlay";
import { ChartEmptyFixture } from "./chart-empty";
import { ChatFixture } from "./chat";
import { CodeListFixture } from "./code-list";
import { CreateButtonFixture } from "./create-button";
import { EmptyStateFixture } from "./empty-state";
import { EventRowFixture } from "./event-row";
import { EventTypeBadgesFixture } from "./event-type-badges";
import { FieldsFixture } from "./fields";
import { FlowFixture } from "./flow";
import { FormCardFixture } from "./form-card";
import { InlineFixture } from "./inline";
import { MessageProseFixture } from "./message-prose";
import { MonthTableFixture } from "./month-table";
import { NoteFixture } from "./note";
import { OptionListFixture } from "./option-list";
import { PanelFormFixture } from "./panel-form";
import { PrimitivesFixture } from "./primitives";
import { PropertiesFixture } from "./properties";
import { SectionFixture } from "./section";
import { SharePreviewFixture } from "./share-preview";
import { SidebarPanelFixture } from "./sidebar-panel";
import { StatusFixture } from "./status";
import { TableCellFixture } from "./table-cell";
import { TabsStackFixture } from "./tabs-stack";
import { VariableSuggestionsFixture } from "./variable-suggestions";

/** Rendered at `/kit/<name>` in development and shot by `pnpm ui:shots`. */
export const fixtures: Record<string, ComponentType> = {
  "action-card": ActionCardFixture,
  "app-shell": AppShellFixture,
  "billing-overlay": BillingOverlayFixture,
  "chart-empty": ChartEmptyFixture,
  chat: ChatFixture,
  "code-list": CodeListFixture,
  "create-button": CreateButtonFixture,
  "empty-state": EmptyStateFixture,
  "event-row": EventRowFixture,
  "event-type-badges": EventTypeBadgesFixture,
  fields: FieldsFixture,
  flow: FlowFixture,
  "form-card": FormCardFixture,
  inline: InlineFixture,
  "message-prose": MessageProseFixture,
  "month-table": MonthTableFixture,
  note: NoteFixture,
  "option-list": OptionListFixture,
  "panel-form": PanelFormFixture,
  primitives: PrimitivesFixture,
  properties: PropertiesFixture,
  section: SectionFixture,
  "share-preview": SharePreviewFixture,
  "sidebar-panel": SidebarPanelFixture,
  status: StatusFixture,
  "table-cell": TableCellFixture,
  "tabs-stack": TabsStackFixture,
  "variable-suggestions": VariableSuggestionsFixture,
};
