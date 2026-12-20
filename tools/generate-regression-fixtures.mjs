// Small, deterministic test-only telemetry. Customer demo generation is separate.
// By default check that the committed files agree with the generator; --write
// intentionally replaces only the two owned files and their manifest.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const folder = "tests/fixtures/recordings";
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--write"))
  throw new Error("Usage: node tools/generate-regression-fixtures.mjs [--write]");
const write = args[0] === "--write";
const origin = Date.parse("2026-11-22T14:00:00Z");
const timestamp = (seconds) => new Date(origin + seconds * 1000).toISOString();
const between = (i, start, end) => start <= i && i < end;

function csv(headers, rows) {
  return Buffer.from([headers.join(","), ...rows.map(row => row.join(",")), ""].join("\n"));
}

// Independent, deliberately simple baselines and fixed faults:
// freeze 100..249; additive step at 300; pump drop 420..519;
// negative pressure glitch 600..604; pressure dropout 760..789;
// gap of 12 omitted seconds before sequence 950; gradual ramp 1050..1249.
const anomaly = csv([
  "Timestamp", "Treating_Pressure_psi", "Wellhead_Pressure_psi",
  "Active_Pump_Count", "Slurry_Rate_bpm", "Scale_Inhibitor_Concentration_gpt",
  "Screenout_Pressure_psi",
], Array.from({ length: 1500 }, (_, i) => [
  timestamp(i + (i >= 950 ? 12 : 0)),
  between(i, 760, 790) ? "" : between(i, 600, 605) ? -200 - (i - 600) * 10 : 6000 + i % 3,
  between(i, 100, 250) ? 7150 : 7100 + 10 * (i % 3),
  between(i, 420, 520) ? 13 : 16,
  (between(i, 420, 520) ? 65 : 80) + i % 3,
  i < 300 ? "0" : "0.15",
  1000 + Math.max(0, Math.min(200, i - 1050)) * 20,
]));

// Four independent noisy channels share only the planted 40..59 freeze.
// Pressure drops out at 70..74; rate sticks again at 85..104.
const grouped = csv(["Timestamp", "Pressure_psi", "Rate_bpm", "Motor_Current_A", "Fluid_Temp_C"],
  Array.from({ length: 130 }, (_, i) => {
    const freeze = between(i, 40, 60);
    return [
      timestamp(i),
      between(i, 70, 75) ? "" : freeze ? 120 : 100 + i % 7,
      freeze ? 45 : between(i, 85, 105) ? 50 : 30 + i % 5,
      freeze ? 75 : 50 + i % 9,
      freeze ? 88 : 65 + i % 4,
    ];
  }));

const outputs = new Map([
  [`${folder}/anomaly-regression.csv`, anomaly],
  [`${folder}/grouped-freeze-regression.csv`, grouped],
]);
const files = [...outputs].map(([path, bytes]) => ({
  path, sha256: createHash("sha256").update(bytes).digest("hex").toUpperCase(), bytes: bytes.length,
}));
outputs.set(`${folder}/manifest.json`, Buffer.from(JSON.stringify({ schemaVersion: 1, files }, null, 2) + "\n"));
for (const [path, bytes] of outputs) {
  const destination = resolve(root, path);
  if (write) {
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, bytes);
  } else if (!readFileSync(destination).equals(bytes)) {
    throw new Error(`Generated fixture differs: ${path}. Review before regenerating with --write.`);
  }
}
console.log(`${write ? "Generated" : "Verified"} two deterministic regression recordings and their manifest.`);
