# Deeksha Dental Care website

This folder is Jekyll source. Local edits stay on this computer. GitHub Pages builds the published branch after an approved upload. Preview the generated `_site` folder, then check the deployment result in GitHub Actions.

## Change hours, phone number, address or doctors
1. Open `_data/clinic.yml` on GitHub and click the pencil.
2. Change the text between the quote marks. Times use the 24-hour clock, so 4 PM is "16:00".
3. Click **Commit changes**.

Every page updates, including the "Open now" line and what Google reads.

The English and Hindi home pages share `_includes/home-intro.html`. The date links use the same clinic clock and opening days as the request form. A date expresses a preference. The clinic confirms the appointment in WhatsApp.

## Change a price
Open `_data/prices.yml` and change it once. It updates the home page, the price list and the treatment page.
If you change a price in a table, check the `headline` above it too.
The consultation and X-ray prices are in the first entry, `consultation`. The sentences that mention them update by themselves.

## Change the menu
Open `_data/menu.yml`. The "What's bothering you?" links on the home pages are in `_data/help.yml`. Both files hold the English and Hindi names.

Each "What's bothering you?" item has a small drawing, set by its `art:` line. The drawings and their names are in `_includes/art.html`.

## The Hindi pages
Hindi pages are in the `hi` folder, under the same file name as the English page. `rct.html` and `hi/rct.html` are the same page in two languages, and the हिन्दी and English buttons switch between them.

- **Update by themselves in both languages:** hours, phone number, address and prices.
- **Change in both files:** any other wording. If you edit the text of `rct.html`, edit `hi/rct.html` too.
- **Hindi names of treatments and price rows:** the lines ending in `_hi` in `_data/prices.yml`.
- **If the opening days or a doctor's title change:** also change `open_days_hi` and `title_hi` in `_data/clinic.yml`.

These English pages have no Hindi version yet: the guides list, implant or bridge, children's teeth, brushing and flossing, and what to eat or do after a root canal, implant or braces. Their हिन्दी button opens the closest Hindi page, set by the `hindi:` line near the top.

To add one, put a file with the same name in `hi`, with `lang: hi` near the top. The buttons and Google's language links then connect by themselves. Also remove the `hindi:` line from the English page.

## Show languages and registration numbers on the Doctors page
In `_data/clinic.yml`, fill in `languages` and `registration` for each dentist. They stay hidden while empty.

## Show that a dentist has checked a guide
Add these two lines near the top of the guide, under `order:`:

    checked_by: Dr. Rohit Swami
    checked_on: January 2027

## The drawings and photos
- **The doctors** at the top of the home pages are in `_includes/doctors.html`. Their photos are the files ending `-cut.webp` (560 x 700) and `-cut-small.webp` (320 x 400) in `assets/img`, with the background removed. The page draws the circles behind them. To change a photo, replace both files and keep their names.
- **The treatment drawings** are in `_includes/art.html`. Each one acts out its treatment once when it comes into view, and again when someone points at it. Nothing moves for people whose phone or computer is set to reduce motion.
- **The picture shown when someone shares a link** is `assets/img/share.jpg` (1200 x 630). It has the doctors' names and photos in it, so make a new one if those change.
- **Fonts** are served from `assets/fonts`. Hindi uses Baloo 2 for both text and headings so the two scripts share a single type family. Anek Devanagari remains available as a fallback. Keep both SIL Open Font License notices with them. The variable weight files are the Latin subset from Fontsource Anek Latin 6.0.1, the Devanagari subset from Anek Devanagari 6.0.0 and both subsets from Baloo 2 6.0.1.

## Booking and privacy

The form prepares a WhatsApp request. The visitor must send it in WhatsApp and wait for the clinic to confirm. There is no booking database. If the script cannot run, the section offers a direct message and a phone link.

The map loads only after a visitor chooses to show it. Google Analytics defaults to off. The footer choice appears on the configured production origin only. The preference is stored under `clinic-analytics` in the browser. Avoid tracking booking text, messages or full outgoing URLs.

## Clinic details for launch

The PIN, rating and number of reviews come from the clinic's Google listing. Check them there now and then, and change them in `_data/clinic.yml`. The shared map query finds the clinic by name and city. Confirm the physical entrance before adding coordinates. The clinic's previous website said its patient video and photos are shared with patient consent. Before publishing, check that each patient has agreed in writing to the named quote, photos and videos, and keep those records.

The implant price and the two usual totals come from the clinic's own treatment page. If they change, update the implant headline and both total rows in `_data/prices.yml`, and the implant check in `_checks/verify_build.py`. The scan is charged separately.

All four clips have background music and no spoken clinical instructions. Translated summaries accompany the clips. The English and Hindi WebVTT files in assets/captions describe the music. When replacing media, update the corresponding tracks and summaries. Keep the form for routine enquiries only.

The exclusions in _config.yml protect the publish folder if source is overlaid on the previous main branch. They do not remove files from repository history. Keep the old deployed commit for rollback. Do not publish temporary folders, reports or backups.

## Local checks before an approved release

Build from this directory with the GitHub Pages Jekyll builder. The local review used `ghcr.io/actions/jekyll-build-pages:v1.0.13`, a clean copy of the source mounted at `/github/workspace`, and a fresh `_site` destination. Keep test outputs outside the published directory. The `_checks` folder and this guide are excluded from the build.

Use Python 3.10+ with lxml and Node with puppeteer-core, axe-core and Chrome. The browser scripts can use Lighthouse's installed dependencies on Windows. Set `CHROME_PATH` if Chrome is installed elsewhere. From a built copy run the following commands, keeping the preview server in its own terminal.

```text
node --check assets/site.js
node --check assets/analytics.js
python -B _checks/verify_build.py _site
python -B _checks/serve.py _site 8774
node _checks/booking-test.cjs http://127.0.0.1:8774/
node _checks/visit-test.cjs http://127.0.0.1:8774/
node _checks/review.cjs http://127.0.0.1:8774/ ../review-screens
node _checks/consent.cjs _site
```

The checks intercept WhatsApp, Maps and tracking requests. They cannot confirm delivery or the physical map pin. Update the expected details in the checks when the clinic approves a change. Keep the previous production revision available for rollback. Recheck the domain, forms, redirects and search settings after any approved deployment.

## Change the text of a page
Open the page, for example `rct.html`. Leave the lines between the two `---` marks in place.

The "On this page" links on treatment and guide pages come from the headings, so they update when you change one. On phones they're hidden on pages with `first_aid: true` near the top, so urgent advice comes first.

## If the site stops updating
GitHub emails the account owner and keeps the last working version online. The cause is usually a missing quote mark in the last file you changed.
