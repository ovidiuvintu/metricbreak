# Reusable CSV mappings

MetricBreak remembers timestamp settings, canonical channel names, and confirmed unit mappings for repeated imports from the same logger or export template. Profiles are shared across projects and stored offline by the local MetricBreak API. They do not contain recorded sample values.

## Save a mapping

1. Open **Recordings → Import CSV** and select a file.
2. Confirm the timestamp column and format and inspect the normalized timestamp preview.
3. Optionally expand **Map channel names and units**. Choose a source column and add a mapping. Enter a consistent name, and optionally a target unit. If the CSV does not declare a unit, enter the actual source unit only when you know it.
4. Check **Save CSV mapping for matching files** and name the profile, such as "Treatment logger — elapsed seconds".
5. Choose **Continue**. The profile is saved only after successful import. Select the channels to display and continue the investigation.

For example, two independently configured logger profiles can map `TR_PRESS` and `P_TREAT` to the same canonical channel name, `Treating_Pressure_psi`, and target unit `psi`. A recording expressed in kPa can be converted into psi rather than merely relabeled. Presets and calculated-channel definitions in the import wizard use the resulting canonical names. Use consistent units and physical meaning before comparing recordings or reusing a breakpoint.

The next CSV with the same ordered column names and declared units receives the saved mappings automatically in the confirmation screen, even through Dashboard quick open. Review both the timestamp preview and the channel mappings. If the stored timestamp selection fails validation, MetricBreak falls back to normal detection or manual selection. Channel mapping errors must be corrected or the offending mapping removed before proceeding.

To change a mapping, edit it in the wizard and check **Update saved CSV mapping** before continuing. Editing channel mappings clears configured calculations and presets in that import so they can be reconfigured against the new names. To remove a saved mapping, go to **Settings → CSV mappings → Manage CSV mappings → Remove**. Removing or changing a profile never modifies a previously imported recording or saved investigation. Workspace reset also deletes the local mapping library.

## Unit conversion

Supported fixed conversions:

| Quantity | Supported symbols |
| --- | --- |
| Pressure | Pa, kPa, MPa, bar, psi, PSI |
| Volumetric flow | bbl/min, L/min, m3/min, m³/min |
| Volume | bbl, L, m3, m³ |
| Temperature | °C, °F, degC, degF |

Conversions operate on numeric measurements before applying calculations, breakpoints, anomaly scans, or charting. Temperature conversions include offsets; other supported conversions are linear. Unit symbols are case-sensitive. A source unit declared by the file (the existing bracketed or parenthesized units row) cannot be overridden. If a unit is not declared, the user's explicit assertion can supply it. Unknown units may be preserved unchanged; ambiguous strings such as `bpm` are not automatically interpreted as barrels per minute. Units are not inferred from channel names. Incompatible units and nonnumeric conversions are rejected. No gauge/absolute pressure-reference transformation or domain-specific physical correction is implied.

Every final channel name must be unique (case-insensitive), and a timestamp column cannot be mapped as a telemetry channel. Missing measurements, sample sequence, timestamps, discontinuities, and original CSV bytes remain unchanged.

## Matching and persistence

- The existing CSV parser supplies the header and declared units; quoted fields and detected preambles are handled consistently with ingestion.
- Matching is exact and case-sensitive across all ordered names and declared units. Renamed, reordered, added or removed columns require a separate mapping; changed declared units do not match. Filename and folder are not evidence of format.
- One profile per signature; saving again updates that profile. Up to 100 profiles are stored in an atomically written versioned file `csv-mappings.json` in the local data directory (including the persistent Docker data volume). Existing timestamp-only profiles remain valid.
- API: `GET /api/csv-mappings`, `PUT /api/csv-mappings`, and `DELETE /api/csv-mappings/{id}`. The timestamp preview includes the matched profile. Normal session import accepts an explicit timestamp mapping and optional multipart JSON `channelMappings` array, whose fields are `sourceName`, `sourceUnit`, `name`, `unit`, and optional `assumedSourceUnit`.
- Original headers and units are retained in immutable mapping metadata alongside recordings. Saved investigations and portable ZIP files include the exact confirmed mapping snapshot, independent of the profile library. The HTML report includes source-to-canonical mapping provenance. Existing schema-v3 unmapped investigations are supported and continue to export as v3; mapped investigations use schema v4 so older applications cannot silently reopen them as v3. Do not downgrade a workspace containing mapped recordings to an older application.
- A saved profile is a convenience, not proof of a recording's clock, physical units or channel meaning. Always review the settings.

## Subsequent deliveries

This is explicit reusable mapping, **not** a completed vendor-header auto-mapper.

1. Add deterministic, editable JSON alias sets, seeded with illustrative frac headers and verified with authorized real vendor exports before describing a template as vendor-compatible. No AI or fuzzy matching.
2. Add mapping-file import/export and reusable mappings in batch triage; expand delimiter/locale, time-zone and metadata support based on actual files.
3. Keep investigation profiles separate: calculated channels, breakpoints, presentation settings and analysis rules are not tied to vendor file syntax.

No product version or release notes are changed by this development increment.
