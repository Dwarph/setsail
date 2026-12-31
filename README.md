# Set Sail site

The website for Set Sail, a screen recorder for macOS and Windows. Plain
static files, served by GitHub Pages from `main`.

- `node changelog/build.mjs` rebuilds the changelog page and feed after
  editing `changelog/changelog.md`.
- `node check-seo.mjs` checks the structured data, sitemap and changelog agree.
- `python3 scripts/generate-email-logo.py` redraws the signup email's logo, and
  `python3 scripts/generate-og.py --jpeg` the social card. Both need Chrome; the
  card also needs Pillow.
- `apps-script*.gs` are copies of the signup backend. The live version runs in
  Google Apps Script, so editing them here changes nothing by itself.
