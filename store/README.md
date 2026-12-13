# Play Store images

The images for the Google Play listing of Com Sinal (`br.com.comsinal`) in its two languages.
Portuguese (Brazil), the default language, has its images here in `store/`; English (United
States), a translation of the listing, has its images and its text in `store/en-US/`.
`scripts/store-assets.sh` renders both sets of images again.

| File | Size | Play Console field |
|---|---|---|
| `icon-512.png` | 512 x 512, 32-bit PNG with alpha | Main store listing > App icon |
| `feature-1024x500.png` | 1024 x 500, 24-bit PNG, no alpha | Main store listing > Feature graphic |
| `phone-1.png` | 1080 x 1920, 24-bit PNG | Phone screenshots, 1st: the logging screen while recording |
| `phone-2.png` | 1080 x 1920, 24-bit PNG | Phone screenshots, 2nd: the public map zoomed in on a trail |
| `phone-3.png` | 1080 x 1920, 24-bit PNG | Phone screenshots, 3rd: a cell's figures for each carrier |
| `phone-4.png` | 1080 x 1920, 24-bit PNG | Phone screenshots, 4th: the public map zoomed out |
| `phone-5.png` | 1080 x 1920, 24-bit PNG | Phone screenshots, 5th: "Minhas gravações" |
| `phone-6.png` | 1080 x 1920, 24-bit PNG | Phone screenshots, 6th: the warning before the first recording |

Play's limits, checked on 2026-11-16 in [Add preview assets to showcase your
app](https://support.google.com/googleplay/android-developer/answer/9866151): the icon is a 512 x
512 32-bit PNG of at most 1024 KB, which Play shows with rounded corners, so it fills the square;
the feature graphic is a 1024 x 500 JPEG or 24-bit PNG; screenshots are JPEG or 24-bit PNG, 320 to
3840 px on each side, the long side at most twice the short one, two to eight per device type, and
apps with at least four 9:16 screenshots of 1080 x 1920 or more can be featured. There are no
tablet screenshots; the listing works without them.

The captions and the tagline say what the app and the map do today. The map is the public web page
(<https://comsinal.com.br/>), not part of the app, so its screenshots show it
in a browser with that address and their captions say "no mapa do site" ("on the website's map").

## The English listing

In Play Console, on the Main store listing, add your own translation (Manage translations) for
English (United States) – en-US, and fill it in from here:

| Source | Play Console field (en-US) |
|---|---|
| `en-US/listing.md` | App name, Short description and Full description |
| `en-US/feature-1024x500.png` | Feature graphic |
| `en-US/phone-1.png` to `en-US/phone-6.png` | Phone screenshots, in order, the same scenes as the Portuguese ones |

The icon has no words, so the translation keeps the default listing's `icon-512.png`. The English
app screens are the app in English; the map screenshots are the same for both languages: the map page
labels its controls in both.

## Where the pictures come from

No image holds real data. The app screens are rendered on the JVM by
`app/src/test/java/dev/meuquerido/cellsignalmapper/StoreScreensTest.kt` from made-up state:
invented signal readings and invented recordings. The map screenshots are
the page in `map/public/` served by `map/serve.js` with the cells `store/fixtures.mjs` makes up:
four invented trails in the Serra do Mar forest between Angra dos Reis and Mangaratiba, away from
any road or building, with invented counts for TIM, Claro and Vivo. The background map is
OpenFreeMap (OpenStreetMap data), with its attribution in view. `store/render.mjs` draws the
frames, captions and feature graphic in headless Chrome (`store/chrome.mjs`).

The icon is the app's launcher icon, the map's mark: the favicon's signal bars, white over
`#2c7bb6` and a mountain ridge. Its one source is the adaptive icon's layers,
`app/src/main/res/drawable/ic_launcher_background.xml` and `ic_launcher_foreground.xml`;
`StoreScreensTest` renders the middle 72 dp of them, the part a launcher shows, at 512 px.

## Rendering them again

Run `scripts/store-assets.sh` from the repository root. It needs what `scripts/check.sh` needs,
Google Chrome (`CHROME` names another Chromium binary) and the internet, for the background map
and the Inter font. It overwrites the PNGs in `store/` and `store/en-US/`; look at each before
committing.

Two runs in a row write the same bytes. Everything the images draw is fixed: the made-up state and
cells, the phone's size and scale, the São Paulo time zone, and Chrome's glyphs, which snap to
whole pixels (`--disable-font-subpixel-positioning` in `store/chrome.mjs`), since with subpixel
positioning the same text antialiases differently from run to run. Three inputs come from outside
the repository and can change between runs, so a run after any of them changes may write images
that differ from the committed ones:

- the background map: OpenFreeMap publishes new tiles about weekly, which moves pixels in
  `phone-2` to `phone-4` of both listings;
- the Inter font, which `store/render.mjs` loads from Google Fonts on every run and which every
  frame, caption and the feature graphic draw with;
- the installed Chrome (`google-chrome-stable`, or `CHROME`), whose updates can change how it
  rasterises.

When none of them has changed, a change that doesn't touch a scene leaves its image as committed.
