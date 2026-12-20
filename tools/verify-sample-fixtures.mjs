// Repository maintenance only. No dependencies; never changes telemetry content.
import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifests = ["tests/fixtures/recordings", "archive/samples"];
const args = process.argv.slice(2);
const normalize = args.length === 1 && args[0] === "--normalize-line-endings";
const hash = bytes => createHash("sha256").update(bytes).digest("hex").toUpperCase();
const matches = (bytes, entry) => bytes.length === entry.bytes && hash(bytes) === entry.sha256;
// Latin-1 maps bytes one-to-one; only CRLF pairs change. Never re-encode CSV text.
const toLf = bytes => Buffer.from(bytes.toString("latin1").replace(/\r\n/g, "\n"), "latin1");

function main() {
  if (args.length && !normalize) throw new Error("Usage: node tools/verify-sample-fixtures.mjs [--normalize-line-endings]");
  const pending = [];
  const seen = new Set();
  let count = 0;
  // Preflight every path and checksum before writing anything.
  for (const folder of manifests) {
    const manifest = JSON.parse(readFileSync(resolve(root, folder, "manifest.json"), "utf8"));
    if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.files) || !manifest.files.length)
      throw new Error(`Invalid fixture manifest: ${folder}`);
    for (const entry of manifest.files) {
      const relative = entry.path;
      if (typeof relative !== "string" || !relative.startsWith(folder + "/") || !relative.endsWith(".csv") ||
          relative.includes("\\") || relative.split("/").includes("..") || seen.has(relative))
        throw new Error(`Invalid or duplicate fixture path: ${relative}`);
      seen.add(relative);
      const path = resolve(root, relative);
      if (!path.startsWith(resolve(root, folder) + sep) || !lstatSync(path).isFile())
        throw new Error(`Not a regular fixture file: ${relative}`);
      const bytes = readFileSync(path);
      count++;
      if (matches(bytes, entry)) continue;
      if (normalize && matches(toLf(bytes), entry)) {
        pending.push({ entry, path });
        continue;
      }
      const hint = matches(toLf(bytes), entry) ? " (CRLF only; use --normalize-line-endings)" : " (content differs; not modified)";
      throw new Error(`Fixture checksum mismatch: ${relative}${hint}`);
    }
  }
  for (const { entry, path } of pending) {
    const current = readFileSync(path);
    if (matches(current, entry)) continue;
    const corrected = toLf(current);
    if (!matches(corrected, entry)) throw new Error(`Fixture changed after preflight: ${entry.path}`);
    const temp = path + "." + randomUUID() + ".tmp";
    try {
      writeFileSync(temp, corrected, { flag: "wx" });
      renameSync(temp, path);
    } finally {
      if (existsSync(temp)) unlinkSync(temp);
    }
  }
  console.log(`Verified ${count} historical CSVs against their original SHA-256; normalized ${pending.length} CRLF checkout(s).`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
