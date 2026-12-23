# Reusable CSV mappings — first delivery

MetricBreak remembers the **timestamp column and format** for repeated imports from the same logger or export template. Profiles are shared across projects and stored offline by the local MetricBreak API. They do not contain recorded sample values.

## Save a mapping

1. Open the **Recordings** view and choose **Import CSV** (the explicit import wizard).
2. Select the file, confirm its timestamp column and format, and inspect the normalized preview. If detection cannot identify a clock, choose the column and format manually.
3. Check **Save CSV mapping for matching files** and enter a descriptive name, such as "Treatment logger — elapsed seconds".
4. Choose **Continue**. The recording imports as usual; the profile is saved only after a successful import.
5. Select the channels to display and continue the investigation.

The next CSV with the same ordered column names and declared units receives the saved timestamp selection automatically, even through Dashboard quick open. A matching file still shows a confirmation screen so an engineer can review the actual normalized timestamps. If a stored representation fails validation, MetricBreak falls back to normal detection or manual selection rather than forcing it.

To change a mapping, select the correct timestamp settings and check **Update saved CSV mapping** before continuing. To remove unused mappings, go to **Settings → CSV mappings → Manage CSV mappings → Remove**. Removing or changing a profile never modifies a previously imported recording or saved investigation. Workspace reset also deletes the local mapping library.

## Matching and persistence

- The existing CSV parser supplies the header and units; quoted fields and detected preambles are handled consistently with ingestion.
- Matching is exact and case-sensitive across all ordered names and declared units. Renamed, reordered, added or removed columns require a separate mapping; changed declared units do not match. Filename and folder are not used as evidence of format.
- One profile per signature; saving again updates that profile. Up to 100 profiles can be stored in an atomically written versioned file `csv-mappings.json` in the local data directory (including the persistent Docker data volume).
- API: `GET /api/csv-mappings`, `PUT /api/csv-mappings`, and `DELETE /api/csv-mappings/{id}`. The timestamp preview includes the matched profile, applied selection and any mapping warning. Normal session import continues to take an explicit timestamp mapping.
- The saved profile is a convenience, not proof of a recording's clock or units. Always review the preview. Source bytes, names, inferred channel types, calculations, breakpoints, and existing investigation formats are unchanged.

## Subsequent deliveries

This is the first reusable CSV mapping slice, **not** a completed vendor-header auto-mapper. Next work:

1. Add explicit source-column to canonical-channel name and unit mapping, with duplicate/ambiguous mapping detection and preservation of original headers in recording provenance and portable investigations.
2. Add deterministic, editable JSON alias sets, seeded with illustrative frac headers and verified with authorized real vendor exports before describing a template as vendor-compatible. No AI or fuzzy matching.
3. Add mapping-file import/export and reusable mappings in batch triage; expand delimiter/locale, time-zone and metadata support based on actual files.
4. Keep investigation profiles separate: calculated channels, breakpoints, presentation settings and analysis rules are not tied to vendor file syntax.

No product version or release notes are changed by this development increment.
