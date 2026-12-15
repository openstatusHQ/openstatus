import { cookies } from "next/headers";

/** The `note_*` cookie keys the user dismissed, to seed `DismissedNotesProvider`. */
export async function getDismissedNotes() {
  const cookieStore = await cookies();
  return cookieStore
    .getAll()
    .filter((c) => c.name.startsWith("note_") && c.value === "false")
    .map((c) => c.name);
}
