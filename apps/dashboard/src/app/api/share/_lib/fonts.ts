import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const SANS = "Geist";
export const MONO = "Commit Mono";

const font = (file: string) =>
  readFile(join(process.cwd(), "public/fonts", file));

/**
 * The renderer's font parser throws on a font that carries an `ltag` table
 * ("ltagTable is not defined"), and Commit Mono does. The table only names
 * languages for the font's own name strings, so it is hidden from the parser
 * by renaming its entry in the table directory of the copy held in memory.
 */
function withoutLtag(data: Buffer) {
  const tables = data.readUInt16BE(4);
  for (let i = 0; i < tables; i++) {
    const entry = 12 + i * 16;
    if (data.toString("latin1", entry, entry + 4) === "ltag") {
      data.write("zzzz", entry, "latin1");
    }
  }
  return data;
}

// read once per server instance
const sans = font("Geist-Regular.ttf");
// the dashboard's own mono face, so figures read like they do in the app
const mono = font("CommitMono-400-Regular.otf").then(withoutLtag);

/** Passing fonts replaces the renderer's built-in one, so both faces are listed. */
export async function shareFonts() {
  return [
    { name: SANS, data: await sans, weight: 400, style: "normal" },
    { name: MONO, data: await mono, weight: 400, style: "normal" },
  ] as const;
}
