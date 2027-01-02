// Synthetic training data only. No field operating limits or real well identifiers.
// This pure generator is shared by the offline launcher and the downloadable fixture builder.
export const mustangPad = "MetricBreak Synthetic Mustang Draw — Wolfcamp";
export const mustangWells = Array.from({ length: 4 }, (_, i) => ({
  name: `MetricBreak Synthetic Mustang Draw ${i + 1}H`,
  api: `42-999-7100${i + 1}`,
  formation: ["Wolfcamp A Upper", "Wolfcamp A Lower", "Wolfcamp B Upper", "Wolfcamp B Lower"][i],
}));
export const mustangChannels = [
  ["Treating_Pressure_PSI", "psi"], ["Slurry_Rate_BPM", "bbl/min"],
  ["Blender_Sand_Conc_PPA", "ppa"], ["Bottomhole_Sand_Conc_PPA", "ppa"],
  ["Annulus_Pressure_PSI", "psi"], ["Dry_FR_Rate_LB_MIN", "lb/min"],
  ["Dry_FR_Total_LBS", "lb"], ["Liquid_FR_Rate_GPM", "gal/min"], ["Liquid_FR_Total_GAL", "gal"],
  ["Biocide_Rate_GPM", "gal/min"], ["Biocide_Total_GAL", "gal"],
  ["Scale_Inhibitor_Rate_GPM", "gal/min"], ["Scale_Inhibitor_Total_GAL", "gal"],
  ["Surfactant_Rate_GPM", "gal/min"], ["Surfactant_Total_GAL", "gal"],
  ["Acid_Rate_BPM", "bbl/min"], ["Acid_Volume_Total_BBL", "bbl"],
  ["Clean_Rate_BPM", "bbl/min"], ["Blender_Tub_Level_PCT", "%"],
  ["Active_Pumps_Count", "count"], ["Hydraulic_Horsepower_HHP", "hhp"],
  ["Clean_Volume_Total_BBL", "bbl"], ["Slurry_Volume_Total_BBL", "bbl"], ["Proppant_Total_LBS", "lb"],
] as const;

export type MustangIssue = "dry-fr" | "biocide" | "sand-surge" | "frozen-rows" | "offset-pressure";
export interface MustangTreatment {
  well: number;
  number: number;
  filename: string;
  title: string;
  startMs: number;
  seconds: number;
  issue: MustangIssue | null;
}

export function mustangSchedule(): MustangTreatment[] {
  const result: MustangTreatment[] = [];
  const origin = Date.UTC(2026, 9, 12, 0);
  let startMs = origin;
  for (let pair = 0; pair < 2; pair++) {
    for (let number = 1; number <= 12; number++) {
      for (let side = 0; side < 2; side++) {
        const well = pair * 2 + side + 1;
        const n = String(number).padStart(2, "0");
        const issue: MustangIssue | null = well === 2 && number === 7 ? "dry-fr" :
          well === 2 && number === 10 ? "biocide" : well === 3 && number === 9 ? "sand-surge" :
          well === 4 && number === 4 ? "frozen-rows" : well === 4 && number === 11 ? "offset-pressure" : null;
        // Overlap only the shut-in monitoring of 4H-11 with the neighboring treatment.
        if (issue === "offset-pressure") startMs = result[result.length - 1].startMs + 90 * 60_000;
        const seconds = (issue === "offset-pressure" ? 124 : 116 + (well * 3 + number) % 9) * 60;
        result.push({ well, number, filename: `Mustang_Draw_${well}H_Stage_${n}.csv`,
          title: `Mustang Draw ${well}H — Treatment ${n}`, startMs, seconds, issue });
        startMs += 155 * 60_000;
      }
    }
  }
  return result;
}

const round = (v: number) => Math.round(v * 1000) / 1000;
const noise = (seed: number, t: number, channel: number) => {
  let x = Math.imul(seed + channel * 101, 0x9e3779b1) ^ Math.imul(t + 1, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  return ((x ^ (x >>> 15)) >>> 0) / 4294967295 * 2 - 1;
};
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const stamp = (ms: number) => new Date(ms).toISOString();
const within = (t: number, start: number, end: number) => t >= start && t < end;

export function generateMustangTreatment(treatment: MustangTreatment) {
  const { well, number, startMs, seconds, issue } = treatment;
  const identity = mustangWells[well - 1];
  const seed = well * 100 + number;
  // The offset monitoring example adds a shut-in period and uses shorter post-treatment monitoring.
  const delay = issue === "offset-pressure" ? 14 * 60 : 0;
  const cut = delay + 102 * 60;
  const flushEnd = cut + 210;
  const totals = { dryFr: 0, liquidFr: 0, biocide: 0, scale: 0, surfactant: 0, acid: 0, clean: 0, slurry: 0, proppant: 0 };
  const rows: string[] = [
    `# Well Name,${identity.name}`, `# Well API,${identity.api}`, `# Treatment Name,${treatment.title}`,
    `# Stage Number,${number}`, `# Pad Name,${mustangPad}`, `# Formation,${identity.formation}`,
    `# Treatment Start,${stamp(startMs)}`, "# Sample Interval,1 second", "# Data Status,Synthetic demonstration — not field data", "",
    ["Timestamp", ...mustangChannels.map(c => c[0])].join(","),
    ["", ...mustangChannels.map(c => `[${c[1]}]`)].join(","),
  ];
  const volume: number[] = [], sand: number[] = [];
  let lagIndex = 0;
  let frozen: string | null = null;
  let peakPressure = 0, peakSand = 0, dryFrDeficit = 0, biocideDeficit = 0;
  let firstPressureMatch: number | null = null;
  let samples = 0;
  for (let t = 0; t < seconds; t++) {
    const s = t - delay;
    const pumping = s >= 270 && t < flushEnd;
    const sandPhase = s >= 1320 && t < cut;
    let rate = 0, pressure = 310 + noise(seed, t, 0) * 4, ppa = 0;
    if (within(s, 30, 150)) pressure = 10500 + noise(seed, t, 0) * 8;
    else if (within(s, 150, 270)) pressure = 10500 - (s - 150) / 120 * 10100;
    if (pumping) {
      if (s < 360) { rate = 18; pressure = 8750; }
      else if (s < 660) { rate = 14; pressure = 8200; }
      else if (s < 1320) { rate = 20 + 75 * clamp((s - 660) / 480, 0, 1); pressure = 6800 + rate * 21; }
      else if (sandPhase) {
        const progress = (t - delay - 1320) / (cut - delay - 1320);
        ppa = progress < .30 ? .5 : progress < .48 ? 1 : progress < .65 ? 1.5 : progress < .82 ? 2 : progress < .94 ? 2.5 : 3;
        rate = 95 + (number % 5 - 2) * .24;
        pressure = 8700 + progress * 390 + (well - 1) * 65 + (number % 4) * 25;
      } else { rate = 285 * 60 / 210; pressure = 8150; }
      if (t < cut) rate += noise(seed, t, 1) * .28;
      pressure += noise(seed, t, 2) * 19;
    } else if (t >= flushEnd) {
      pressure = 5900 + well * 25 - 1450 * (1 - Math.exp(-(t - flushEnd) / 500)) + noise(seed, t, 2) * 6;
    }
    if (issue === "dry-fr" && within(t, 2880, 3720)) {
      const rise = clamp((t - 2880) / 90, 0, 1);
      pressure += 1430 * rise;
      rate -= 16 * clamp((t - 3480) / 15, 0, 1);
    }
    if (issue === "sand-surge") {
      if (within(t, 3960, 4095)) ppa = 3.85 + noise(seed, t, 3) * .012;
      if (within(t, 4140, 4385)) pressure += 1810 * clamp((t - 4140) / 210, 0, 1);
      if (within(t, 4385, 4510)) { rate = 52 + noise(seed, t, 1) * .2; ppa = 0; pressure = 9250 - (t - 4385) * 5; }
    }
    const clean = round(rate / (1 + ppa / 22));
    rate = round(rate);
    let annulus = 320 + (pumping ? 30 : 0) + noise(seed, t, 4) * 3;
    if (issue === "offset-pressure" && within(t, 150, 840)) {
      const rise = clamp((t - 150) / 30, 0, 1);
      annulus += 870 * rise;
      pressure += 410 * rise;
    }
    const dryDesign = clean * .0525;
    const biocideDesign = clean * .0147;
    const dry = issue === "dry-fr" && within(t, 2880, 3720) ? 0 : round(dryDesign);
    const biocide = issue === "biocide" && within(t, 2100, 4800) ? 0 : round(biocideDesign);
    const liquid = round(clean * .021), scale = round(clean * .0105), surfactant = round(clean * .021);
    const acid = within(s, 360, 660) ? rate : 0;
    if (issue === "dry-fr" && within(t, 2880, 3720)) dryFrDeficit += dryDesign / 60;
    if (issue === "biocide" && within(t, 2100, 4800)) biocideDeficit += biocideDesign / 60;
    totals.dryFr += dry / 60; totals.liquidFr += liquid / 60; totals.biocide += biocide / 60;
    totals.scale += scale / 60; totals.surfactant += surfactant / 60; totals.acid += acid / 60;
    totals.clean += clean / 60; totals.slurry += rate / 60; totals.proppant += clean * 42 * ppa / 60;
    volume.push(totals.slurry); sand.push(ppa);
    while (lagIndex + 1 < volume.length && volume[lagIndex + 1] <= totals.slurry - 285) lagIndex++;
    const bottomhole = totals.slurry >= 285 ? sand[lagIndex] : 0;
    let values = [pressure, rate, ppa, bottomhole, annulus, dry, totals.dryFr, liquid, totals.liquidFr,
      biocide, totals.biocide, scale, totals.scale, surfactant, totals.surfactant, acid, totals.acid,
      clean, 72 + noise(seed, t, 5) * 1.4, pumping ? Math.ceil(rate / 6) : 0,
      pressure * rate / 40.8, totals.clean, totals.slurry, totals.proppant].map(round).join(",");
    if (issue === "frozen-rows") {
      if (t === 2470) frozen = values;
      if (within(t, 2470, 2665) && frozen !== null) values = frozen;
      if (within(t, 2665, 2669)) continue;
    }
    if (rate > 80 && pressure > 10400 && firstPressureMatch === null) firstPressureMatch = t;
    if (pumping) peakPressure = Math.max(peakPressure, pressure);
    peakSand = Math.max(peakSand, ppa);
    rows.push(`${stamp(startMs + t * 1000)},${values}`);
    samples++;
  }
  const events = [
    [delay + 30, "Event", "Surface line pressure test", "Synthetic test and bleed-off"],
    [delay + 270, "Stage", "Breakdown", "Formation breakdown"],
    [delay + 360, "Stage", "Acid spearhead", "Acid interval"],
    [delay + 660, "Stage", "Slickwater pad", "Ramp up"],
    [delay + 1320, "Stage", "Proppant ramp", "Scheduled sand concentration increases"],
    [cut, "Stage", "Flush", "Sand cut and clean fluid"],
    [flushEnd, "Stage", "Shut-in", "Pumps off and ISIP falloff"],
  ] as const;
  rows.push("", "", "Timestamp,Type,Name,Description");
  for (const [t, type, name, description] of events)
    rows.push(`${stamp(startMs + t * 1000)},${type},${name},${description}`);
  return { csv: rows.join("\n") + "\n", samples, events,
    evidence: { peakPumpingPressurePsi: round(peakPressure), peakBlenderSandPpa: round(peakSand),
      dryFrDeficitLb: issue === "dry-fr" ? round(dryFrDeficit) : 0,
      biocideDeficitGal: issue === "biocide" ? round(biocideDeficit) : 0,
      firstPressureMatch, cleanBbl: round(totals.clean), slurryBbl: round(totals.slurry), proppantLb: round(totals.proppant) } };
}
