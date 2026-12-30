import { Info, Warning } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";

import {
  NoteDismissible,
  NoteDismissibleGroup,
} from "@/components/common/note/dismissible";
import {
  Note,
  NoteButton,
  NoteButtonClose,
} from "@/components/common/note/note";

const COLORS = ["default", "info", "success", "warning", "error"] as const;

export function NoteFixture() {
  return (
    <Stack gap="3">
      {COLORS.map((color) => (
        <Note key={color} color={color}>
          <Info />
          The {color} note carries one sentence.
        </Note>
      ))}
      <Note color="warning" size="sm">
        <Warning />
        The small note sits inside a card.
      </Note>
      <Note variant="ghost">
        <Info />
        The ghost note has no border.
      </Note>
      <Note color="info">
        <Info />
        A note with an action and a close button.
        <NoteButton variant="outline">Upgrade</NoteButton>
        <NoteButtonClose />
      </Note>
      <NoteDismissibleGroup>
        <NoteDismissible cookieKey="note_kit_group_first">
          <Info />
          A group shows only its first note not yet dismissed.
        </NoteDismissible>
        <NoteDismissible cookieKey="note_kit_group_second">
          <Info />
          This note waits until the first one is dismissed.
        </NoteDismissible>
      </NoteDismissibleGroup>
    </Stack>
  );
}
