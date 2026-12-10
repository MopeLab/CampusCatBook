import { glob, rename } from "node:fs/promises";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Next.js can export nested segment files on Windows, while its router requests dotted filenames.
// https://github.com/vercel/next.js/issues/92339
if (process.platform === "win32") {
  const output = fileURLToPath(new URL("../out/", import.meta.url));
  for await (const file of glob("**/__next.*/**/*.txt", { cwd: output })) {
    const parts = file.split(sep);
    const segment = parts.findIndex((part) => part.startsWith("__next."));
    const corrected = join(
      output,
      ...parts.slice(0, segment),
      parts.slice(segment).join("."),
    );
    await rename(join(output, file), corrected);
  }
}
