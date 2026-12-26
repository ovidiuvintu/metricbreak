import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const samples = 7200;
export const channels = ["TreatingPressure_psi", "SlurryRate_bpm", "CleanRate_bpm", "ProppantConcentration_ppa",
  "AnnulusPressure_psi", "PumpCount", "BlenderRate_bpm", "FluidTemperature_F", "Density_ppg", "HydraulicHorsepower_hp",
  ...Array.from({ length: 20 }, (_, i) => `Auxiliary${i + 1}`)];
export function sha(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}
export function generate(folder: string, count: number) {
  mkdirSync(folder, { recursive: true });
  const answer = [];
  for (let i = 1; i <= count; i++) {
    const name = `Treatment${String(i).padStart(3, "0")}`;
    const duplicate = i % 5 === 1;
    const lines = [`Timestamp,${channels.join(",")}`];
    for (let s = 0; s < samples; s++) {
      const t = duplicate && s === 2 ? 1 : s;
      // Duplicate at 2 would otherwise create a gap at 3; shift subsequent timestamps.
      const offset = duplicate && s > 2 ? s - 1 : t;
      const time = new Date(Date.UTC(2026, 0, 1) + (i * 10800 + offset) * 1000).toISOString();
      const rate = i % 7 === 0 && s >= 3000 && s < 3030 ? 5 : 75 + Math.sin(s / 40);
      const pressure = i % 6 === 0 && s >= 2400 && s < 2420 ? 8000 + (s - 2400) * 150 : 8000 + 100 * Math.sin(s / 60);
      const prop = i % 8 === 0 && s >= 4000 && s < 4030 ? 0 : 2;
      const values = [pressure, rate, rate * .95, prop, 500, 12, rate, 75, 9, pressure * rate / 40.8,
        ...Array.from({ length: 20 }, (_, j) => 100 + j + Math.sin((s + i) / (j + 5)))];
      if (i % 9 === 0 && s >= 5000 && s < 5030) values[0] = 8100;
      lines.push(`${time},${values.map(v => v.toFixed(3)).join(",")}`);
    }
    const path = join(folder, `${name}.csv`);
    writeFileSync(path, lines.join("\n") + "\n");
    answer.push({ name, path, sha256: sha(path), duplicate, duplicateSequence: duplicate ? 2 : null,
      syntheticPressureRise: i % 6 === 0, syntheticRateDrop: i % 7 === 0,
      syntheticBlenderDrop: i % 8 === 0, syntheticFlatline: i % 9 === 0 });
  }
  return answer;
}
