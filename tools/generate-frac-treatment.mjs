// Deterministic, synthetic training signals; not a hydraulic simulator.
// Run with --write to regenerate the two checked-in CSVs; otherwise verify them.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const output = fileURLToPath(new URL("../src/MetricBreak.Web/public/samples/", import.meta.url));
const channels = [
  ["Treating_Pressure_psi", "psi"], ["Wellhead_Pressure_psi", "psi"],
  ["Slurry_Rate_bpm", "bbl/min"], ["Slurry_Rate_Target_bpm", "bbl/min"],
  ["Clean_Rate_bpm", "bbl/min"], ["Active_Pump_Count", "count"],
  ["Blender_Tub_Level_pct", "pct"], ["Suction_Pressure_psi", "psi"],
  ["Proppant_Conc_ppg", "ppg"], ["Proppant_Conc_Target_ppg", "ppg"],
  ["Bottomhole_Proppant_ppg", "ppg"],
  ["Friction_Reducer_Target_gpt", "gpt"], ["Friction_Reducer_gpt", "gpt"],
  ["Biocide_Target_gpt", "gpt"], ["Biocide_gpt", "gpt"],
  ["Scale_Inhibitor_Target_gpt", "gpt"], ["Scale_Inhibitor_gpt", "gpt"],
  ["Dry_Gel_Additive_Target_lb_min", "lb/min"], ["Dry_Gel_Additive_lb_min", "lb/min"],
];
const annotations = [
  [0, "Stage", "Pre-job preparation", "Synthetic pre-treatment interval."],
  [0, "Event", "Rig Up & Pre-Job Safety Meeting", "Crew readiness milestone."],
  [120, "Event", "Prime Pumps", "Preparation milestone before the line test."],
  [240, "Stage", "Surface Line Pressure Test", "Begins at 00:04:00 elapsed; ends at bleed-off."],
  [420, "Stage", "Bleed-off and well preparation", "Test interval has ended."],
  [420, "Event", "Bleed Off Test Pressure", "End of synthetic surface pressure test."],
  [480, "Event", "Equalize & Open Well", "Illustrative well-opening milestone."],
  [600, "Event", "Treatment Start (Pumps Online)", "Pumping into the well begins."],
  [600, "Stage", "Spearhead / Acid", "Illustrative 15% HCl spearhead; no proppant."],
  [720, "Event", "Acid at Perfs / Formation Breakdown", "Planted pressure peak followed by a drop; not an inferred diagnosis."],
  [840, "Stage", "Pad", "Clean fluid interval; no proppant."],
  [960, "Event", "Rate Established", "Nominal target reached."],
  [1320, "Event", "Proppant Start / Sand On", "Beginning of the fine-sand ramp."],
  [1320, "Stage", "100 Mesh Proppant Ramp", "Illustrative 0.25 to 1.0 ppg surface schedule."],
  [2040, "Event", "Mid-Stage Diverter Drop", "Illustrative diverter milestone."],
  [2040, "Stage", "40/70 Mesh Main Proppant", "Illustrative 1.0 to 2.8 ppg surface schedule."],
  [3900, "Event", "Sand Off / Start Flush", "End of scheduled surface proppant."],
  [3900, "Stage", "Flush", "Clean fluid interval; no surface proppant."],
  [4380, "Event", "Treatment End / Pumps Off", "Recorded rate reaches zero."],
  [4380, "Stage", "Shut-In & Pressure Fall-Off", "Illustrative shut-in through 01:28:00 elapsed."],
  [4381, "Event", "ISIP (Instantaneous Shut-In Pressure)", "Illustrative recorded pressure reading; no automatic ISIP calculation."],
  [4680, "Event", "5-min shut-in", "Recorded pressure after five minutes."],
  [4980, "Event", "10-min shut-in", "Recorded pressure after ten minutes."],
  [5280, "Event", "15-min shut-in", "Recorded pressure after fifteen minutes."],
  [5280, "Stage", "Post shut-in / handover", "End of the fifteen-minute fall-off interval."],
  [5340, "Event", "Wellhead Closed / Handover", "Illustrative handover milestone."],
];
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const ramp = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
function sand(t) {
  if (t < 1320 || t >= 3900) return 0;
  if (t < 2040) return 0.25 + 0.75 * ramp(t, 1320, 2039);
  return 1 + 1.8 * ramp(t, 2040, 3899);
}
const csvCell = s => '"' + String(s).replaceAll('"', '""') + '"';
function generate(start, faulty) {
  const timestamp = t => new Date(start + 1000 * t).toISOString();
  const lines = [
    ["Timestamp", ...channels.map(([name]) => name)].join(","),
    ["", ...channels.map(([, unit]) => "[" + unit + "]")].join(","),
  ];
  for (let t = 0; t < 5400; t++) {
    const target = t < 600 || t >= 4380 ? 0 :
      t < 960 ? 5 + 75 * ramp(t, 600, 960) : 80 * (1 - ramp(t, 4320, 4380));
    const noise = Math.sin(t * 0.173) + 0.4 * Math.sin(t * 0.059);
    let rate = target === 0 ? 0 : Math.max(0, target + 0.08 * noise);
    let pumps = Math.ceil(target / 5);
    const propTarget = sand(t);
    const prop = propTarget === 0 ? 0 : propTarget + 0.006 * noise;
    const bottomhole = sand(t - 90);
    // Test and shut-in pressures are deliberately separate from pumping pressure.
    let pressure = 160 + 2 * noise;
    if (t >= 240 && t < 420) pressure += 8400 * ramp(t, 240, 300);
    if (t >= 420 && t < 480) pressure += 8400 * (1 - ramp(t, 420, 470));
    if (t >= 480 && t < 600) pressure = 2000 + 3 * noise;
    if (t >= 600 && t < 4380) {
      pressure = 2000 + 65 * target + 150 * propTarget + 5 * noise;
      pressure += 1600 * Math.max(0, 1 - Math.abs(t - 719) / 40); // planned breakdown transient
      pressure += 160 * Math.max(0, 1 - Math.abs(t - 2040) / 20); // diverter milestone
    }
    if (t >= 4380) pressure = 4200 - 850 * ramp(t, 4380, 5280) + 3 * noise;
    const frTarget = target >= 70 ? 0.8 : 0;
    const bioTarget = target >= 70 ? 0.12 : 0;
    const scaleTarget = target >= 70 ? 0.2 : 0;
    const gelTarget = propTarget > 0 ? 7 : 0;
    let fr = frTarget * (1 + 0.01 * noise);
    if (faulty && t >= 1140 && t < 1200) fr = frTarget * 0.35;
    if (faulty && t >= 1650 && t < 1725) {
      pumps = 10; rate -= 18; pressure -= 700;
    }
    if (faulty && t >= 3480 && t < 3570) {
      const d = t - 3480;
      pressure += d < 45 ? 40 * (d + 1) : 1800 * (1 - ramp(d, 45, 90));
      rate -= d < 45 ? 7 + 0.25 * d : 18 * (1 - ramp(d, 45, 90));
    }
    let wellhead = pressure - 100 + 1.4 * Math.sin(t * 0.23);
    if (faulty && t >= 2700 && t < 2820) wellhead = 8123.456;
    const clean = rate / (1 + 0.045 * prop);
    const values = [pressure, wellhead, rate, target, clean, pumps,
      62 + 0.4 * noise, 34 + 0.2 * noise, prop, propTarget, bottomhole,
      frTarget, fr, bioTarget, bioTarget * (1 + 0.01 * noise),
      scaleTarget, scaleTarget * (1 - 0.01 * noise), gelTarget, gelTarget * (1 + 0.01 * noise)];
    lines.push([timestamp(t), ...values.map(v => v.toFixed(3))].join(","));
  }
  lines.push("", "Timestamp,Type,Name,Description");
  for (const [t, type, name, description] of annotations)
    lines.push([timestamp(t), type, csvCell(name), csvCell(description)].join(","));
  return lines.join("\n") + "\n";
}
for (const [name, start, faulty] of [
  ["frac_stage_17_reference.csv", Date.UTC(2026, 11, 20, 8), false],
  ["frac_stage_18_treatment.csv", Date.UTC(2026, 11, 20, 11), true],
]) {
  const path = join(output, name);
  const csv = generate(start, faulty);
  if (process.argv.includes("--write")) writeFileSync(path, csv);
  else if (readFileSync(path, "utf8").replaceAll("\r\n", "\n") !== csv)
    throw new Error(`Generated recording differs: ${path}`);
  console.log(`${name}: 5,400 samples; ${annotations.length} annotations`);
}
