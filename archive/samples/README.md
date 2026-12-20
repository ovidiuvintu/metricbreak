# Archive of previous synthetic demos

These recordings were previously in the top-level `samples/fracturing/` directory. They are retained while the deterministic scenario catalog is validated. They are no longer recommended as the primary customer demo pack.

The archive contains 12 legacy fracturing recordings (three-, four-, and eight-hour variants) and their remaining answer keys and audits. [manifest.json](manifest.json) maps each archived CSV to its previous location, exact byte length and SHA-256. The legacy eight-hour audit also references a recording relocated to the regression fixtures.

- [Fracturing recordings](fracturing/)
- [Extended recordings](fracturing/extended/)
- [Historical answer keys and audits](fracturing/answer-keys/)
- [Current sample catalog](../../samples/README.md)
- [Regression fixtures](../../tests/fixtures/recordings/README.md)

Do not delete this archive yet. The retirement decision requires local generation and investigation of the new scenarios, successful .NET/frontend/browser regression tests (including the screenshot workflow), and a review of the remaining documentation links. Preserve a git tag or external backup before permanent removal. Nothing here is required for the built-in pump-trip demo.
