# Set Sail: search and AI answers

How Set Sail gets found, what's already wired up in this repo, and the few
things only Pip can do (they need a login). No paid tools anywhere.

## What's in the repo

- `index.html`: a descriptive `<title>` and description, a canonical
  URL, JSON-LD (`SoftwareApplication`, `WebSite`, `Person`, `FAQPage`), and the
  "Questions" plate below the fold. The `WebSite` block is what gives Google
  the site's name ("Set Sail"), so keep it on the homepage. The H1 carries a
  visually hidden "screen recorder" so it isn't just the name, which clashes
  with other things called Sail. **Keep the FAQ answers and the
  `FAQPage` JSON-LD in step.** Each answer leads with its one-line answer, so
  it can be quoted on its own.
- `changelog/build.mjs`: canonical URL, `<time datetime>` on each
  release, JSON-LD with the current version and every release, and an Atom
  feed (`changelog/feed.xml`) that the landing page and changelog both
  advertise. All generated, so nothing to maintain beyond running the build.
- `robots.txt`: allows everything and points to the sitemap.
- `sitemap.xml`: add any new page to it.
- `404.html`: a plain "lost at sea" page with links home, marked `noindex`.
- `llms.txt`: a plain-text summary for AI tools. Cheap to keep, and its effect
  is unproven. Update it when a headline feature lands.
- `.github/workflows/indexnow.yml` and `ad1499c224dcbf70d020f3d1d6b14004.txt`:
  after each Pages deploy, tells Bing and the other IndexNow engines which
  pages changed. Uses the domain in
  `CNAME`. Don't delete the key.
- `check-seo.mjs`: run `node check-seo.mjs` after editing the landing page or
  the changelog. Its header comment lists what it checks. In the Porthole
  repo, the `seo-aeo-update` skill keeps all of this in step with each release.
- The homepage at pipturner.co.uk is in the `dwarph.github.io` repo. Its
  `Person` JSON-LD shares `@id` and `sameAs` with the landing page's, so
  engines know it's the same Pip. Its `llms.txt` links here too.

## One-off setup (about half an hour)

1. **Google Search Console** (search.google.com/search-console). Add a
   *Domain* property for `setsail.video` and verify with the DNS TXT record
   it gives you, at your domain registrar. Then Sitemaps → submit
   `https://setsail.video/sitemap.xml`, and URL inspection →
   request indexing for `/`.
2. **Bing Webmaster Tools** (bing.com/webmasters). Sign in and choose
   "Import from Google Search Console". That brings the site and sitemap
   across with no second verification. Bing matters more than its market
   share suggests, because ChatGPT search and Copilot draw on its index.
3. **Check the structured data** once it's live:
   search.google.com/test/rich-results and validator.schema.org, for both
   `/` and `/changelog/`.

Set Sail moved from pipturner.co.uk/setsail/ to setsail.video on
2026-12-31, and the old URLs 301 here. Google's Change of Address tool only
works for whole domains, so the new property needs its own sitemap submission
and indexing request rather than a move.

## Every month (20 minutes)

**Search Console and Bing:** note impressions and clicks for `setsail.video`, and
which queries show up. Queries you didn't expect are ideas for notes or FAQ
answers.

**AI check:** ask each of ChatGPT (with search on), Perplexity, Google (the AI
Overview), Copilot and Claude the same questions in a fresh chat, and note
whether Set Sail comes up and whether what they say is right. Wrong facts
usually mean a page needs a clearer sentence.

1. What is Set Sail screen recorder?
2. Simple screen recorder for Mac with no account
3. Screen recorder for Windows that keeps recordings on my computer
4. How do I record my screen with system audio on a Mac?
5. Screen recorder with a webcam bubble for Mac and Windows
6. How can I transcribe a screen recording without uploading it?
7. Is there a free, lightweight screen recorder for Mac?
8. Screen recorder that hides its own windows from the recording
9. Screen recorder where you can throw the webcam bubble around
10. Screen recorder that can make the webcam fill the screen
11. Screen recorder that can remove my webcam background

| Month | Engine | Questions where Set Sail came up | Anything wrong? |
|-------|--------|----------------------------------|-----------------|
|       |        |                                  |                 |
