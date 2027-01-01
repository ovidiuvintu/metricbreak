# Reusable CSV mappings

MetricBreak remembers timestamp settings, canonical channel names, and confirmed unit mappings for repeated imports from the same logger or export template. Profiles are shared across projects and stored offline by the local MetricBreak API. They do not contain recorded sample values.

## Save a mapping

1. Open **Recordings → Import recording** (**Treatments → Import treatment** in Hydraulic fracturing) and select a file. The replay toolbar and empty replay view use **Import CSV** for the same wizard. With an active frac well, **Import treatments** can take a folder or several CSVs; confirm the mapping from the CSV that shares the most common header signature in the batch. Files whose ordered headers or declared units differ are skipped.
2. Confirm the timestamp column and format and inspect the normalized timestamp preview.
3. Expand **Map channel names and units (optional)**. Choose a source column and add a mapping. Enter a consistent name, and optionally a target unit. If the CSV does not declare a unit, enter the actual source unit only when you know it.
4. Check **Save CSV mapping for matching files** and name the profile, such as "Treatment logger — elapsed seconds".
5. Choose **Continue** for a single file, or **Import N files** for a bulk batch. The profile is saved only after a successful import. Single-file import then lets you select the channels to display and continue the investigation. Bulk import archives matching files into the active well so they can be reviewed in Well QA/QC.

For example, two independently configured logger profiles can map `TR_PRESS` and `P_TREAT` to the same canonical channel name, `Treating_Pressure_psi`, and target unit `psi`. A recording expressed in kPa can be converted into psi rather than merely relabeled. Presets and calculated-channel definitions in the import wizard use the resulting canonical names. Use consistent units and physical meaning before comparing recordings or reusing a breakpoint.

The next CSV with the same ordered column names and declared units receives the saved mappings automatically in the confirmation screen, even through Dashboard quick open. Review both the timestamp preview and the channel mappings. If the stored timestamp selection fails validation, MetricBreak falls back to normal detection or manual selection. Channel mapping errors must be corrected or the offending mapping removed before proceeding.

To change a mapping, edit it in the wizard and check **Update saved CSV mapping** before continuing. Editing channel mappings clears configured calculations and presets in that import so they can be reconfigured against the new names. To remove a saved mapping, go to **Settings → CSV mappings → Manage CSV mappings → Remove**. Removing or changing a profile never modifies a previously imported recording or saved investigation. Workspace reset also deletes the local mapping library.

## Field CSV compatibility

CSV preview, replay import, manual triage and archived-well scanning share the indexed ingestion parser.

- A bounded, quote-aware probe of the first 256 Ki characters recognizes commas, semicolons and tabs, preferring candidates with a valid header and consistent sample rows. Excel's explicit first-line separator directive is also accepted. Use one separator throughout metadata, samples and the optional annotation section.
- Leading and trailing header whitespace is removed. Repeated names receive numbered suffixes (for example, `Pump Rate (2)`), without colliding with real names, including case variants. Review the resulting channel names before saving or reusing a mapping.
- The optional units row immediately after the header accepts bracketed units, parenthesized units and recognized bare tokens such as `UTC,psi,bpm,ppg,gpm,lb,%`. A numeric/timestamp sample is not consumed as a unit row. Recognized oilfield symbols are preserved verbatim; recognition does **not** imply that a conversion is defined.
- Extra **empty** fields at a row's end are ignored. When a row has a timestamp and at least one remaining CSV field, omitted trailing cells are retained as missing measurements; this assumes the omitted delimiters belonged at the end. Surplus nonempty fields and one-field data rows remain invalid. In-file blank lines are ignored; the recognized annotation header following a blank separator ends the sample block.
- Empty optional channels are retained as numeric channels with no measurements and a warning. They are not filled with zeros.
- Header literals such as `5 1/2" Casing` are accepted with a warning. Properly quoted fields continue to support escaped quotes and embedded newlines; malformed quotes within data values remain errors.
- Existing missing-value tokens remain supported. Common PLC quality words (`bad`, `error`, `err`, `timeout`, `i/o timeout`, `offline`, `comm fail`, `---`, `?`, `undef`) are missing on a confirmed numeric channel, but may be meaningful values on a categorical channel. Numeric sentinels include `-999` (including `-999.0`), `-999.25` and `-9999`. **Review imports if your data contains a legitimate reading of -999**: the default missing-value policy treats it as missing. Custom importer-level numeric sentinel sets can override the defaults; the import UI does not yet expose this option.
- Rows normalized in these ways produce import warnings; raw source bytes are never edited. Reopening a recording with a newer parser may yield a different interpretation of previously malformed rows or newly recognized missing-data values. Confirm saved sample positions and mappings when the warning set changes.

Mixed separators, comma-decimal numeric values and native Excel workbooks are not supported. The fixed conversion families below are unchanged.

## Timestamp formats

The import wizard previews normalized UTC instants (or elapsed seconds), then applies **one selected timestamp format to the entire recording**, including its event and stage timestamps.

| Timestamp format | Example |
| --- | --- |
| ISO-8601 | `2026-05-14T14:22:05.123456789Z` |
| Year-first calendar | `2026/05/14 14:22:05`, `2026-05-14 14:22` |
| Month-first calendar | `5/14/2026 2:22:05.500 PM` |
| Day-first calendar | `14/5/2026 14:22:05`, `14.05.2026 14:22` |
| Named-month calendar (English) | `14-May-2026 14:22:05` |
| Excel serial date (1900 system) | `46156.5` → 2026-05-14 12:00 UTC |
| Excel serial date (1904 system) | `44694.5` → 2026-05-14 12:00 UTC |
| Unix epoch | Seconds, milliseconds, microseconds or nanoseconds |
| Relative elapsed seconds | `0`, `0.25`, `1.5` |

Calendar formats accept optional seconds, up to nine fractional second digits, 24-hour or AM/PM time and explicit numeric UTC offsets. Numeric dates accept slash, dash or dot separators. Two-digit years use a fixed pivot (00–29 → 2000–2029, 30–99 → 1930–1999). Unzoned dates and Excel serial values are interpreted as UTC wall-clock, **not** as the computer's local time. A local rig clock requires prior conversion or an explicit offset; named timezone and DST interpretation are not yet supported.

- Detection examines up to the first 50 data rows. If both month-first and day-first fit, no calendar interpretation is applied or previewed until a format is chosen. A conflicting recognizable calendar date later in the file rejects the selected calendar mapping rather than silently dropping that sample.
- Modern numeric timestamps in a timestamp-named column may be offered as Excel serial dates, but the 1900/1904 system must be explicitly confirmed unless a header explicitly identifies it (e.g. `ExcelSerial1900`). Otherwise choose the correct numeric format manually. An explicitly named elapsed-seconds or epoch column retains its existing meaning.
- Excel serials are decimal days since the respective base date, converted and rounded to the nearest representable nanosecond. The fictional 1900-02-29 (serial 60 through just before 61), negative serials, and timestamps outside the signed 64-bit nanosecond range are invalid.
- Review the normalized preview before saving a reusable profile. A saved profile or bulk-import mapping assumes a consistent date order and date system across files with matching headers. If a logger changes its clock representation, update the mapping or import separately.
- Single date-only or time-only columns, local time zone selection, split numeric Excel serial/fractional-day cells and native .xlsx workbooks remain outside this increment.

### Separate date and time columns

When the header names separate calendar dates and clock times (e.g. `Date,Time,Pressure` or `LogDate,LogTime,Pressure`), MetricBreak can detect the pair from the first 50 samples. Select **Time column (optional)** to configure other header names manually; the primary selection becomes **Date column**. Choose one of the calendar date formats. Date and time may appear in either order and need not be adjacent. Both are excluded from telemetry and channel mappings.

For example:

```csv
Date,Time,Pressure
5/14/2026,23:59:59.123456789,8500
5/15/2026,00:00:00.123456789,8501
```

This yields two UTC timestamps exactly one second apart, including the midnight boundary. Missing or malformed date/time cells are reported as skipped rows, not filled or invented. If the date does not advance at midnight, MetricBreak preserves the recorded clock regression; it does not guess a rollover. Use the normalized preview to confirm date order; AM/PM, fractional seconds and explicit numeric offsets are supported. Both columns and the format are stored in mapping profiles and recording/investigation snapshots. For annotations after the telemetry block, use either `Timestamp,Type,Name,Description` with a combined timestamp in the same calendar family, or `Date,Time,Type,Name,Description`.

Bulk imports apply the confirmed pair and date order to every selected file with matching headers. Arbitrary column labels, competing clocks or ambiguous month/day order require explicit confirmation. Existing one-column timestamp mappings require no migration. See `tests/fixtures/timestamp-compatibility/split-*.csv` for examples.

Try the small acceptance CSVs in `tests/fixtures/timestamp-compatibility/`.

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

## Suggest mappings using header aliases

In the explicit import wizard, expand **Map channel names and units (optional)**. The bundled **Frac — common header aliases** template identifies candidate mappings from the parsed header and declared unit row. Review the proposed source → canonical name and unit changes, then choose **Apply suggested mappings**. You can edit or remove every suggestion before import. Check **Save CSV mapping for matching files** if you want to reuse the confirmed result.

The bundled alias set contains illustrative treatment telemetry names, such as `TR_PRESS` and `P_TREAT` → `Treating_Pressure` (target psi), and `SLRY_RATE` → `Slurry_Rate` (target bbl/min). It is **not certified for any particular service-company export**. Real vendor compatibility requires verified, authorized example files.

- The matcher uses exact whole-header aliases after case folding and normalization of spaces, underscores and hyphens. It does not use fuzzy matching, arbitrary regular expressions, filenames, values, or AI.
- A template proposes compatible conversions only for declared units. For missing or unrecognized units it can propose a name change while retaining the unit unchanged, and displays a review notice. Incompatible known units are skipped. No assumed source unit is populated by templates, even when a header contains a unit-like suffix. Use unit-neutral canonical names.
- A timestamp column is never offered as a telemetry mapping. Conflicting target names, competing source aliases and collisions with existing names are reported rather than resolved arbitrarily. Previously entered and saved mappings are not overwritten.
- Suggestions are not applied until explicitly selected; the backend still validates the complete mapping and numeric conversions before import. Normal quick-open without timestamp review is unchanged; use **Recordings → Import recording** or **Treatments → Import treatment** to configure new templates. The replay **Import CSV** control opens the same wizard.
- Confirmed mappings persist in the API library and recording/investigation snapshots exactly as manual mappings do. The template itself is not evidence and does not need to accompany a shared investigation.

### Load a custom alias template

Choose **Load alias template** in the mapping panel to read a small local JSON file. It replaces the active suggestion template for that wizard, not existing confirmed/draft mappings. Use **Use built-in template** to return to the bundled template. Keep the JSON file for reuse with other header signatures; save the confirmed profile for automatic reuse on identical signatures.

Example:

```json
{
  "version": 1,
  "name": "Example treatment logger",
  "rules": [
    {
      "canonicalName": "Treating_Pressure",
      "targetUnit": "psi",
      "aliases": ["TR_PRESS", "P_TREAT", "TREATING_PRESSURE"]
    },
    {
      "canonicalName": "Slurry_Rate",
      "targetUnit": "bbl/min",
      "aliases": ["SLRY_RATE", "Q_SLURRY"]
    },
    {
      "canonicalName": "Proppant_Concentration",
      "targetUnit": null,
      "aliases": ["PROP_CONC"]
    }
  ]
}
```

The canonical name is also an implicit alias. Use `targetUnit: null` to preserve the declared unit. The versioned file supports up to 100 rules, 50 literal aliases per rule, and 64 KB total. Duplicate canonical names and aliases shared across different rules are rejected, including after normalization. A failed load leaves the current template in place. It never executes code. The built-in template is maintained at `src/MetricBreak.Web/src/features/recordings/mappingTemplates/frac-common.json` and bundled into the application for offline use.

## Subsequent deliveries

1. Validate additional aliases and separate vendor templates against authorized real exports, rather than asserting support for unverified formats.
2. Add reusable mappings in batch triage and profile-file import/export; expand numeric locale, time-zone and metadata support based on actual files.
3. Keep investigation profiles separate: calculated channels, breakpoints, presentation settings and analysis rules are not tied to vendor file syntax.

No product version or release notes are changed by this development increment.
