# Set Sail

**[setsail.video](https://setsail.video/)** - an effortless screen recorder
for Mac and Windows that's fun to use, made by
[Pip Turner](https://pipturner.co.uk/).

Record your whole screen, a window or a region, with a webcam bubble you can
throw, stretch and skim, plus your mic and your computer's own sound. There's
no account, and recordings save as MP4 files on your own computer. Transcripts
are made on your machine too. Free while in beta, then £19.99 once on the Mac
App Store and the Microsoft Store.

[Changelog](https://setsail.video/changelog/) ·
[Support](https://setsail.video/support/) ·
[Privacy policy](https://setsail.video/privacypolicy/)

## This repo

The website for Set Sail. Plain static files, served by GitHub Pages from
`main`.

- `node changelog/build.mjs` rebuilds the changelog page and feed after
  editing `changelog/changelog.md`.
- `node check-seo.mjs` checks the structured data, sitemap and changelog agree.
- `python3 scripts/generate-email-logo.py` redraws the signup email's logo, and
  `python3 scripts/generate-og.py --jpeg` the social card. Both need Chrome; the
  card also needs Pillow.
- `apps-script*.gs` are copies of the signup backend. The live version runs in
  Google Apps Script, so editing them here changes nothing by itself.
- `docs/search.md` is how the site gets found by search engines and AI answers.
