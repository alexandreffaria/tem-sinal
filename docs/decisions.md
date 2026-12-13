# Decisions

Issue numbers here written before the move to tem-sinal are the archive's,
`alexandreffaria/CellSignalMapper#n` (see `plans/README.md`, "Numbers from before the move").

Settled decisions, newest first. Each links the president card it came from (`decisions/`).

## 2026-12-13: Tower coverage is estimated over the terrain, never in circles

The owner chose a terrain-aware estimate of where each tower's signal reaches (card
`20261213rg4e`, option `terrain`); circles by band are ruled out, because in the mountains the
app is for they paint valleys behind ridges as covered. `map/estimate.js` computes it offline:
for each tower site, line of sight over SRTM elevation (AWS Terrain Tiles' 1 arc-second `skadi`
tiles, an open dataset on the Registry of Open Data on AWS; SRTM is public domain from NASA and
USGS, and the tiles credit their sources), with the antenna assumed at 30 m and the phone at
1.5 m, then free-space or plane-earth loss, whichever is greater, plus knife-edge diffraction
past the highest horizon, from an assumed 30 dBm per LTE reference signal, to Android's LTE level
0 to 4. The link budget takes its figures from published planning values, never fitted to measured
cells: ITU-R M.2292's macro rural site (30 dBm EIRP per reference signal, three sectors with the
ITU-R F.1336 pattern tilted 3° down, the phone assumed 30° off the nearest sector's axis, -3 dBi
phone antenna, 4 dB body loss), and a fade margin so the level holds in 90% of places, the share
the map asks of measured readings: 1.28 times 3GPP TR 38.901's 8 dB rural shadow fading. A clutter
loss at the phone comes from the land cover at the centre of its cell, read from ESA WorldCover
2021 (v200, 10 m, 3° GeoTIFF tiles on the Registry of Open Data on AWS, `esa-worldcover`; CC BY 4.0,
credited, as ESA asks, "© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data
(2021) processed by ESA WorldCover consortium"): tree cover and mangroves cost ITU-R P.833-10
(09/2021)'s excess woodland loss, equation (1), A_m·(1 − exp(−d·γ/A_m)), with d the length of the
path just before the phone that lies in tree cover or mangroves, read from the land cover every
30 m along the path as the elevation is; A_m = 0.18·f^0.752 dB, the most woodland adds (equation
(2), f in MHz, measured among tropical trees in Rio de Janeiro from 900 to 1800 MHz, so the loss at
700 MHz and below, 25 dB at 700 MHz, is extrapolated); γ, the loss per metre, from Table 1 (mixed
forest near St. Petersburg, 0.12 dB/m at 466 MHz to 0.34 dB/m at 2118 MHz, interpolated in the
logarithm of frequency, 0.15 dB/m at 700 MHz), as P.833 gives none for tropical trees; built-up land costs the median terrestrial clutter loss of ITU-R
P.2108-1 (09/2021), section 3.2, equations (3a), (4a), (5a) and (6), the version those numbers come
from, since P.2108-2 (11/2026) replaced it (18 to 23 dB at 700 MHz from 0.25 to 2 km); every other
class is open land and costs nothing. Against measured cells, all within 5 km of a tower, it still
says signal in every cell measured emergency-only (#332); the clutter loss brought its level, where both have LTE signal, from
1.2 levels too high on average to within 0.1 of the measured one (#348), and taking the woodland
loss from the depth of trees on the path left it 0.4 levels too high, 1.0 in tree cover, where the
phone taken as deep in the trees had it 0.2 too low (#373). No published γ for tropical forest
near our bands fits equation (1), so Table 1's stays (#385): Tewari, Swarup and Roy's Indian
rain-forest measurements from 50 to 800 MHz (IEEE Trans. Antennas Propag. 38(4), 1990) fit a
lateral-wave model whose attenuation rate is not P.833's γ, Meng, Lee and Ng's in Singapore
forest fit power laws of depth or log-distance loss (as their review, PIER B 17, 2009, gives
them), and Silva, Siqueira and Castellanos's among tropical trees in Pará at 700 to 800 MHz
(JMOe 17(1), 2018) fit log-distance loss with no γ. Each operator counts on the lowest band it licenses at a site, out to 30 km. It writes one
file per map tile of the cells with an estimated level, never mixed with measured cells. It is
still a guess: where the map shows it, it is off by default, labelled "estimativa", and drawn
under measured cells. No elevation or land-cover data is committed.

Since measured cells near towers can't tell whether the estimate holds in the backcountry, the
owner chose to keep the script but leave it off the map (card `20261213ce7v`, option
`hold-layer`): the map layer (#271) and the published estimate files (#333) wait until enough
cells are measured more than 5 km from a carrier's sites to compare against (#349).

## 2026-12-13: Only a change to the app publishes a release

The Release workflow runs only for pushes to `main` that touch what the Gradle build reads:
`app/`, `gradle/` (the wrapper, the version catalog and the dependency checksums),
`build.gradle.kts`, `settings.gradle.kts`, `gradle.properties`, `gradlew`, and the workflow
itself. Any other change, such as the map, the functions, docs or `.gitignore`, never releases,
so each version code is a different app. A new file the build reads goes on the list in the
same pull request.

## 2026-12-13: The map page saves areas for use offline

To check signal on the trail without a connection, the website works offline rather than the app
getting a map of its own. The page is an installable web app (a manifest and a service worker);
once visited, the page, its scripts and the MapLibre and h3-js libraries load offline. "Salvar
esta área" keeps, for the view and only on a tap, the base map (style, TileJSON, sprites, the
Latin glyphs and the vector tiles from the view's zoom to 14, which draw the deeper zooms), the
measured tiles, the whole overview and the towers, in a Cache Storage cache per area. The page
shows an estimate before saving and the progress while saving, asks for persistent storage, lists
the saved areas with a delete button each, and says the browser can clear them if the phone runs
low on space. With no connection the service worker answers from the newest saved copy, so the
map, its cells, its towers and "Sinal mais perto" work from what was saved. Base-map tiles are
kept without the version in their path (OpenFreeMap's changes about weekly), so an area saved
before an update still draws under a newer area's style. Only public data is saved.

OpenFreeMap's terms (openfreemap.org/tos, read 2026-12-13) forbid collecting its data in
automated ways except offline downloads in an app that lets users download areas, each download
at most 3,000 tiles and 50 MB, made with at most 4 parallel requests, with a unique User-Agent
identifying the app; larger areas are several downloads, each started by the user. The page
refuses a view whose base-map files pass 3,000 (it asks to zoom in), stops and deletes an area
that passes 50 MB in all, and fetches 4 files at a time. A page can't set its User-Agent; its
requests carry the site's address as their Origin and Referer instead. The owner chose to keep
saving on as it is without asking OpenFreeMap about the User-Agent, since the page keeps every
limit it can set.

Issues #288 and #320. Cards: `20261213of3m` (choice: web-offline) and `20261213ua5k` (choice:
as-is).

## 2026-12-13: The map names carriers worldwide from Wikipedia's MCC/MNC tables

The app goes worldwide (#276), so the map names every network by its PLMN from the list that
already names the towers outside Brazil: Wikipedia's "Mobile network codes in ITU region" tables,
whose text is under CC BY-SA 4.0 (the map credits "Operadoras: Wikipedia (CC BY-SA 4.0)"). The
Pages workflow fetches their wikitext at build time, and `map/towers.js` turns it into one list:
the brand, else the operator, of each PLMN, with the country in Portuguese after a name that
networks of more than one country have ("Claro (Chile)"); Brazil's networks keep the names
Anatel's sites have ("Algar", not "Algar Telecom") and no country. The towers use that list and
the page loads it as `carriers.json`, so a tower's operator matches the carrier chosen on the
map. A PLMN the list doesn't name is "Operadora" with its code ("Operadora 734-4"), alike for its
measured cells and its towers.
If the wikitext names no Brazilian network, the build fails and the published page stays as it
was. Nothing from Wikipedia is committed but a short fixture for the local server.

## 2026-12-13: Towers outside Brazil come from OpenCelliD

The owner wants towers worldwide (#277). Outside Brazil the map's towers come from OpenCelliD's
full export (`cell_towers.csv.gz`, cells seen in the last 18 months), downloaded by the Pages
workflow with the `OPENCELLID_TOKEN` secret, at most once a day (a token may download each file
twice a day) and kept in the Actions cache. OpenCelliD's data is under CC BY-SA 4.0; the map
credits "Torres: Anatel; OpenCelliD, agrupado (CC BY-SA 4.0)", saying the data was changed. The
published tower files adapt OpenCelliD's cells, so they are under CC BY-SA 4.0 too. Its positions
are estimated from crowd measurements, so `map/towers.js` groups an operator's cells into one site per H3 resolution-10
hexagon (about 150 m across), at the hexagon's centre, with the generations seen there and no
bands (OpenCelliD doesn't know them); each site says its source, and the popup says an
OpenCelliD position is an estimate. Brazil's networks (MCC 724) are left out, so Brazil keeps
Anatel's licensed sites only. Networks are named from Wikipedia's "Mobile network codes in ITU
region" tables (brand, else operator), fetched as wikitext at build time; a network they don't
list is shown as "Operadora <MCC>-<MNC>". If OpenCelliD's file can't be read, or the tower files
would pass 900 MB (GitHub Pages publishes up to 1 GB), the build leaves OpenCelliD out with a
warning and publishes Anatel's sites. No OpenCelliD or Wikipedia data is committed.

## 2026-12-13: Com Sinal is published everywhere but the EU, EEA, UK and Switzerland

The first production release (1.0.1073, 2026-12-11) targeted Brazil only, under the LGPD alone. The
owner then asked for the app and its towers worldwide. Play now targets every country except the EU,
the EEA, the UK and Switzerland: the GDPR and the UK GDPR would bring an EU and a UK representative
(art. 27) and more legal text, worth a lawyer's look, which can be added later. The privacy page and
the app's texts no longer name only the LGPD: consent is the basis wherever people are, they can ask
for access, correction and deletion, withdraw consent and complain to their own data protection
authority, and the LGPD and the ANPD are named for Brazil. Play also leaves out Gibraltar, which has
UK-style GDPR, and its "Rest of world" bucket, which includes EU outermost regions such as Réunion
and Martinique. Play applies the same targeting to the unused open-testing track; the closed test
keeps its own 178 countries. Decided by the owner on card `20261213wd9p` (#275).

## 2026-12-13: The map's towers come from Anatel's licensed stations

The map's towers are Anatel's licensed mobile base stations (SMP), from its open data
(`estacoes_smp.zip` on anatel.gov.br/dadosabertos, linked from dados.gov.br "Estações
Licenciadas"), published under Brazil's open data policy (Decreto 8.777/2016); the dataset's
exact license wasn't found on dados.gov.br, so the map credits Anatel. `map/towers.js` keeps only
each site's position (to about a metre), operators, generations and bands, one site per position,
and writes one file per map tile. The Pages workflow builds them on each deploy and every Monday;
no Anatel data is committed. A tower means a licensed station, not coverage.

## 2026-12-13: The app asks for the battery exemption through the settings screen

With the screen off on battery, logging only kept going once the phone exempted the app from
battery optimization; the wake lock alone wasn't enough (the owner's test, #256). When logging
starts without the exemption, the app explains why and offers to open the system's battery
optimization list, where the person allows it; logging runs either way. It never declares
`REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, which Play restricts to listed use cases, and
`scripts/check.sh` fails a release manifest that does. Decided by the owner on card
`20261213bt7x` (#257).

## 2026-12-06: The app takes two Testers Community suggestions

The closed test's Testers Community report found no crashes or bugs. From its suggestions the
app takes two. One is an "Avaliar no Google Play" row in the links card that opens the Play
listing (#258). It shows no review pop-up and uses no Play Core library, so GitHub APK installs
work the same. The other is a dark Neblina theme that follows the phone's dark mode (#259).
The first-run walkthrough isn't taken, since the screen already warns before the first
recording. The longer store description is Play Console text.

Decided by the owner in chat on 2026-12-06, withdrawing card `202612061nn2`.

## 2026-11-25: The application id is `br.com.comsinal`

The app's application id is `br.com.comsinal`, matching the domain `comsinal.com.br`, and the app
is a new Play app, "Com Sinal", on the same developer account. It replaces
`dev.meuquerido.temsinal` (the 2026-11-16 entry). A new id costs least now: the Tem Sinal closed
test's opt-in link was never shared and the paid tester service hadn't started, so only a few
test phones have the old id. The owner left the choice to the sessions in chat on 2026-11-25.

The new id is its own Firebase Android app in project `cellsignalmapper-a9da1`
(`1:1048309727525:android:a82578b1429bc81e299acc`), with the release signing certificate and the
project's API key, and `app/google-services.json` carries only its config. The Tem Sinal Firebase
app stays registered, so an installed old-id copy keeps uploading. To Android the new id is a
different app: it installs beside the old one and doesn't upgrade it, and samples still on the old
app upload from the old app. The Tem Sinal Play app is never deleted, since a deleted app's id can
never be reused. The Kotlin package and the Gradle `namespace` stay
`dev.meuquerido.cellsignalmapper`.

Decided in chat on 2026-11-25; no card.

## 2026-11-24: The app is renamed Com Sinal

The app is named Com Sinal ("with signal"), because the owner holds `comsinal.com.br`;
`temsinal.com.br` was taken. The name changes wherever a person reads it: the display name and
lowercase wordmark, the map, privacy and delete pages, the store art, the docs, the release asset
names and the uploader's `User-Agent`. The map moves to `comsinal.com.br`, served by the same
GitHub Pages site, and the repo is renamed `com-sinal` once no released build links to the
github.io address. The application id changes to `br.com.comsinal` (#247), a new Play app,
while the closed test's opt-in link isn't shared yet. This replaces the name part of "The code
goes public in a new repo, as Tem Sinal".

Decided by the owner in chat on 2026-11-24; no card.

## 2026-11-23: The app looks like the mockup "layout B, visual C"

The main screen takes Topo's layout with Neblina's look: a mist background (`#E6ECEA`) over three
hill bands with a few pines, the lowercase "tem sinal" wordmark with a "Gravando · <time>" pill
while recording, a 188 dp white round button with a teal (`#2E6468`) ring, one card per SIM with
its network generation and signal bars ("SOS" in orange, `#B5541E`, when only emergency calls get
through), a small "GPS ±<m> m · <dBm> dBm" line instead of the coordinates, and a card of links at
the bottom. Space Grotesk SemiBold for the wordmark, the button and the card values; Inter for
the rest, both bundled under the SIL Open Font License (`docs/fonts/`). Every 20 to 30 s a small
flock of birds crosses the upper half, never while the app is in the background or the system's
animations are off. The dialogs take the same colors, fonts and corners from the theme. The owner
chose this in chat on 2026-11-23, withdrawing card `20261123fuo8`. Issue
alexandreffaria/tem-sinal#231. The theme was light also in system dark mode until 2026-12-06,
when the owner took a dark Neblina theme that follows the phone (see that entry, #259).

## 2026-11-23: Issue 5's phone checks run on emulators, and the owner checks the radio outdoors

The checks of alexandreffaria/tem-sinal#5 that don't need a real radio or the outdoors run on
Android 11 (API 30), 12 (API 31) and 14 (API 34) emulators, with a debug build logging at a made-up
location through the debug-only `MockLocationReceiver` hook. The owner checks the rest on their next
outing with the release app: two SIMs (all of item 8, including cells whose `plmn` differs from the
SIM's, from roaming or RAN sharing), cold-start GPS and battery (the comment from
alexandreffaria/CellSignalMapper#41). The owner chose this on card `20261123huhi`: it needs no code
change, leaves the owner's phone untouched, and covers Android 11 and 14, which the owner's Galaxy
S10 can't. The emulators' radio is simulated and isn't Samsung's Android, so the checks that depend
on a real modem stay with the owner.

## 2026-11-22: The old application id's Firebase app is deleted

The Firebase Android app of `dev.meuquerido.cellsignalmapper` (`1:1048309727525:android:1c3f222b4d67d9ff299acc`)
is deleted from project `cellsignalmapper-a9da1`, and `app/google-services.json` has one client,
`dev.meuquerido.temsinal`. The owner chose this on card `20261122eses` without waiting until no
install of the old id is left, which can't be known: the old-id APKs were downloaded 63 times from
GitHub. An old install should still upload. The project's one API key has no Android app
restriction, its Firebase Auth ID token is per project, and the server doesn't require App Check,
which a sideloaded install never had. That is inferred, not tested. It was removed with the default
`androidApps.remove`, so it can be restored with `undelete` until 2026-12-22.

## 2026-11-17: Cells with signal are shaded by how strong it is

For the chosen carrier, the map shades a cell it labels signal by the **level** of the cell's
`median` for its `tech`: the number of Android's default thresholds for that network type the
median reaches, 0 (very weak) to 4 (great), as Android counts its signal bars. Emergency calls only
and no signal keep their own colours; the label rule is unchanged. The median, not the best, since
it is what a visitor will typically get. The popup says it in words, with the median and the best,
as "4G, sinal bom · good signal" over "−92 dBm (melhor · best −85 dBm)".

**The thresholds** are the defaults of `CarrierConfigManager`
(`frameworks/base/telephony/java/android/telephony/CarrierConfigManager.java`, AOSP `main` on
2026-11-17), which a phone applies unless its carrier overrides them, in dBm of the headline
strength the server publishes; each is the lowest strength of levels 1 (poor) to 4 (great):

| Type | Headline | Key | Thresholds |
|---|---|---|---|
| LTE | RSRP | `KEY_LTE_RSRP_THRESHOLDS_INT_ARRAY` | −128, −118, −108, −98 |
| NR | SS-RSRP | `KEY_5G_NR_SSRSRP_THRESHOLDS_INT_ARRAY` | −110, −90, −80, −65 |
| WCDMA | RSCP | `KEY_WCDMA_RSCP_THRESHOLDS_INT_ARRAY` | −115, −105, −95, −85 |
| GSM | RSSI | `KEY_GSM_RSSI_THRESHOLDS_INT_ARRAY` | −107, −103, −97, −89 |

A strength at or above a threshold reaches it, as in `CellSignalStrengthLte.updateLevelWithMeasure`.
*Why not the others:* `CellSignalStrengthLte`'s own `sRsrpThresholds` (−115, −105, −95, −85) apply
only when there is no carrier config, so a phone shows bars by the carrier config's; NR, WCDMA RSCP
and GSM have the same values in both places. Android's WCDMA bars default to RSSI
(`KEY_WCDMA_DEFAULT_SIGNAL_STRENGTH_MEASUREMENT_STRING`), but the published headline for WCDMA is
RSCP, so its RSCP thresholds are used. A median over readings of more than one type is levelled by
the most common type's thresholds. A cell labelled signal with no median, or whose type has no
thresholds, is "signal, strength unknown", in grey. The thresholds are in both
`functions/src/aggregate.ts` (for the overview) and `map/public/label.js`, and a test checks they
agree.

**The colours.** Five steps of one blue, lighter for weaker: `#bfe1f0`, `#74b9e0`, `#3a8fd0`,
`#1f5fb0`, `#14307a`, at fill opacity 0.7 (from 0.55) with a full-colour outline. Lightness alone
orders them, so they read in every kind of colour blindness; simulated protanopia, deuteranopia and
tritanopia (Machado 2009) keep adjacent steps at least 12 ΔE (CIE76) apart over the base map's
land and forest and 11 over its water, and emergency calls only (orange `#fdae61`), no signal (dark
red `#b2182b`) and unknown (grey `#969696`) farther from every step than that. The base map has
only a light style. A pale cell reads as weak signal, which is what it is.

**Few readings.** A cell with one or two readings is shaded like any other. The popup shows its
counts, and the label already asks 9 readings in 10 to agree; fading such cells would clash with
the ramp, where pale means weak.

**Zoomed out**, the overview keeps the rule of "Zoomed out, a hexagon shows the best any measured
spot inside it had": each carrier of a coarse cell also counts the public cells inside it labelled
signal at each level, so it holds eight numbers: signal, emergency calls only, no signal, then
levels 0 to 4. A coarse hexagon with any spot with signal is shaded by the best level of any of
them (grey when none has a level); else emergency calls only, else no signal. That is still only
what the resolution 11 cells show, whose medians and types are public, so it reveals nothing more.
With made-up data of 1,000 sessions of 5 km around 300 places (about 100,000 public cells), the
files grow from about 43, 83, 146 and 224 KB to 60, 113, 195 and 296 KB at resolutions 3 to 6,
about 12 bytes more per carrier per coarse cell (8, 14, 24, 35 KB to 15, 25, 41, 59 KB gzipped).
Until the first daily run after this ships, the overview files have three numbers per carrier, and
their hexagons with signal show as strength unknown. Issue #190.

Asked for by the owner in chat ("I would like to have the avg signal strength too ... so we can
actually make a 'heatmap'"); the design is the agents'; no card.

## 2026-11-16: The application id is `dev.meuquerido.temsinal`

Replaced by: The application id is `br.com.comsinal` (2026-11-25).

The app's application id is `dev.meuquerido.temsinal`, chosen by the owner before the app was
created on Play, the last moment it could change: Play never changes an app's id once it has one.
It replaces `dev.meuquerido.cellsignalmapper`. The Kotlin package and the Gradle `namespace` stay
`dev.meuquerido.cellsignalmapper`; they are internal and nobody sees them. The new id is its own
Firebase Android app in project `cellsignalmapper-a9da1`, with the release signing certificate,
and `app/google-services.json` carries its config. The old Firebase Android app was deleted on
2026-11-22 (see that day's entry).

To Android an installed app with the old id is a different app: the new release installs beside
it and doesn't upgrade it, and the old app's samples don't move. Its owner keeps it until nothing
is waiting to upload, then uninstalls it. The new install gets a new install id, so recordings
made under the old install can't be listed or deleted from the new one.

Decided by the owner in chat on 2026-11-16 (issue #158).

## 2026-11-16: Zoomed out, a hexagon shows the best any measured spot inside it had

The map shows where data is at every zoom. From zoom 10 it shows the resolution 11 cells of the
tiles, as before. Below it, it shows an overview: coarser H3 cells at resolution 3, 4, 5 or 6,
whichever is about 20 to 100 px across at the zoom (`OVERVIEW_ZOOMS` in `map/public/tiles.js`).
The daily run writes the overview from the public cells, one file per resolution at
`overview/<resolution>.json`, every file every run, after the tiles; a failed write is retried by
the next run. A coarse cell holds, per carrier, how many of the public cells inside it the map
labels signal, emergency calls only and no signal, and the latest month any of them was seen.
That is only what the resolution 11 cells already show, so it reveals nothing more.

**The colour.** For each carrier, a coarse hexagon takes the best label of any public cell inside
it: signal if any spot inside it has signal, else emergency calls only if any has that, else no
signal. Zoomed out, the question is "is there signal somewhere around here for my carrier", and
the answer is where to zoom in: a spot with signal on a ridge is worth finding even when most of
the valley around it has none. The panel says so while zoomed out, and tapping a coarse hexagon
shows the three counts of spots. *Why not the others:* summing the readings and applying the 90%
rule paints a whole region by its busiest spots, so an area with signal in a few places reads as
no signal; the worst label paints it red as soon as one spot inside has no signal, which hides
every place worth going.

**Size.** About 50 bytes per carrier per coarse cell. With made-up data of 1,000 sessions of 5 km
around 300 places (about 97,000 public cells), the files are about 50, 100, 170 and 270 KB at
resolutions 3 to 6, and the page loads only the one for its zoom. Each run adds four Storage
writes and no Firestore reads or writes. Issue #155.

Asked for by the owner in chat ("make it visible from zoom-out"); the design is the agents'; no card.

## 2026-11-15: People delete their recordings session by session

The upload function `v1` also serves `POST /sessions/delete`, body `{installId, sessionId}`. It
needs a valid Firebase Auth ID token and logs only the App Check verdict, as uploads do. What
makes a request the owner's is the install id: a random UUID the app sends nowhere but in its
uploads, which no client can read back. A request deletes only the raw samples that carry both
ids, so a wrong install id deletes nothing, and no other session or install is touched. It
answers 204 when anything of the session is stored, its tombstone included, so asking again is
harmless, and 404 when nothing of it is stored with that install id.

**Private cells per session.** Each session's contribution is kept apart: one private cell per
session and resolution 12 H3 cell, in `session_cells`, keyed by `sessionKey`, the SHA-256 of the
install id and session id, which names neither. A session aggregated in parts, or whose samples
arrive late, adds to the same cells, so how uploads arrived doesn't matter. Deleting a session
deletes its cells whole, so the next daily run publishes exactly what it would have without it,
at any age: the cells don't expire with the raw samples at 90 days. The daily run merges the
sessions' cells per public cell, deletes a public cell nothing backs any more, and keeps the list
of tiles it has written, writing each one every run (`[]` once empty), so an emptied tile is
retried like any other. *Why not the others:* subtracting a session from shared cells is exact
for the counts but not for `installs`, `firstMs` and `lastMs`; recomputing its contribution from
recorded part boundaries can't reach a session whose raw samples expired. The cost: one private
cell per session in each H3 cell instead of one per H3 cell, so the private state, and what the
daily run reads, grows with how many sessions overlap.

**Tombstones.** Deleting first stores `deleted_sessions/<sessionKey>`, with no fields, kept for
good, and only when something of the session is stored. The upload function's write transaction
reads the tombstones of a batch's sessions and doesn't store their samples, answering them as
accepted so the phone drops them; the hourly job's commit transaction reads them too and skips
those sessions. A session deleted while still on the phone, arriving late or being aggregated is
never stored or aggregated again.

**Moving to it.** The hourly job keeps its state in `aggregation/session_cells`, which starts with
no cursor, so its first run aggregates again every stored raw sample (all younger than 90 days)
into `session_cells`. The old `private_cells` and `aggregation/hourly` are then unused and are
deleted by hand. Issue #127.

**In the app.** "My recordings", a link on the main screen beside "See the data sent", lists the
recordings the server took samples of, newest first: the first sample's date and time, how many
samples it took, and Delete, which asks once. The phone keeps that list in `recordings.json`
(session id, first sample time, count; no coordinates), adding to it after each upload the server
took whole. A deleted recording is dropped from the list and never listed again, even when samples
of it still on the phone are sent later (the server drops those). The first-LOG warning and "What
is shared?" don't mention it.

The list stays on the phone that made it: `recordings.json` is excluded from Auto Backup and
device transfer, as the install id is, since its recordings can be deleted only with the install
id they were sent with, and a restored install id would count two phones as one install. When the
server answers Delete with 404, the app says nothing was deleted and takes the recording off the
list, since no Delete of it can succeed (as for a session the end trim hid whole, once its raw
samples expire); it comes back only if more of its samples are sent or the server lists it.
Issues #163 and #169.

**Recordings sent before the list existed.** `v1` also serves `POST /sessions/list`, body
`{installId}`, authenticated as deletion is: for each session among the raw samples with that
install id (at most 200), its id, first sample time and raw sample count, never coordinates. When
"My recordings" opens, the app merges that into `recordings.json`, adding the sessions it doesn't
list and hasn't deleted, so they stay listed after their raw samples expire. It reads only the raw
samples: `session_cells` are keyed by a hash of both ids, so they can't be found by install id,
and even an install hash stored beside them wouldn't give back the session id that Delete needs.
So a session is reachable as long as it has raw samples, 90 days after it was sent, which covers
every session `session_cells` was rebuilt from when it was introduced; a phone that doesn't open
"My recordings" in that time can't delete what it sent before the list existed. *Why not "delete
everything sent from this phone":* it reaches no more than the list (the same raw samples), and
takes the choice of which recording away. Issue #147.

Asked for by the owner in issue #127; the design is the agents' (plan on the issue); no card.

## 2026-11-15: A session's ends are cut only where the phone rested a long time

The trim of each session's ends is deterministic: the same samples always give the same result,
and nothing is drawn at random. At each end it hides only the places the phone may have rested at
for a long time before setting off: every **long rest**, a run of stays (three minutes of fixes
within 50 m, or ten minutes within 200 m for a phone indoors) fewer than 12 fixes apart that lasts
at least half an hour (`LONG_REST_MS` in `functions/src/aggregate.ts`), cut 300 m plus each stay's
spread plus half its radius around its first fix (`REST_CUT_M = 300`; 325 to 600 m in all); and
the twelve fixes after a step too long or too fast to be real, cut 300 m around each, since the
fixes before such a step may be wrong and hide where the phone was. Half an hour is longer than a
stop to park, gear up and set off from a trailhead, which is kept, and shorter than an evening or a
night at home, which is hidden; the owner judged that people won't log at home, and the app warns
on the first LOG not to. Stays a few wrong fixes break count as one rest, so they don't shorten it.
A session that starts or ends while moving, or after a shorter stop, keeps its first and last
samples. A stay counts as a destination and is kept once the phone has had 60 moving fixes (five
minutes at one fix every 5 s) that are in no stay and outside the cut of every place after such a
step. With a minute at the car and a 3-minute rest every 10 minutes of walking, a crag is kept from
about 490 m from the car. Each part of a session aggregated in parts (past `SESSION_READ_LIMIT`
samples or `CELL_LIMIT` cells) is still cut at both ends like a whole session, since a real end's
resting places can lie in a later part (#106); a part that ends while the phone is moving loses
nothing there. Unchanged: the stays, `DEPARTURE_FIXES = 60`, H3 resolution 11, the published
fields, the month last seen and the 90-day sample TTL. Issue #125.

Decided by the owner in chat on 2026-11-15 ("trim only where the phone sat still for a long time;
overnight at home gets trimmed, parking at a trailhead and walking off doesn't"); no card.

## 2026-11-15: Every cell is published in the next daily run

Every public cell is updated by the daily run after its samples are aggregated, however many
installs back it; the monthly batch for cells backed by one install (card `20261113a7do`) is
gone. Recording is opt-in and visibly on, the places logged are public or open to the public, and
a remote crag needs full precision to be of use. In the owner's words: make it as hard as
possible for people to *think* they can track someone, but don't hide where someone went.
Unchanged: H3 resolution 11, the per-carrier statistics, the month last seen as the only time
published, randomised trimming of each session's ends, raw samples never public, and the 90-day
sample TTL. A cell changes the day after its samples arrive, so comparing the map day to day
shows roughly the day of a visit.

Decided by the owner in chat on 2026-11-15; no card.

## 2026-11-15: The map page is on GitHub Pages

The public map page, `map/public/`, is published at <https://comsinal.com.br/> (the Pages
site's custom domain since 2026-11-25; before that `alexandreffaria.github.io/tem-sinal/`) by the
Pages workflow on each merge to `main` that
changes it, not on Firebase Hosting. Pages is free for a public repo and needs no new Google
permissions: the deploy service account gets no Hosting role and no Hosting site is created. The
page still reads the published tiles from the Storage bucket.

Card: `20261115uy0k` (choice: github-pages).

## 2026-11-14: The upload function checks App Check but doesn't require it

The app gets an App Check token from the Play Integrity provider and sends it with each batch; the
upload function verifies it and logs whether it was valid, invalid or missing, and takes the batch
either way, as long as the Firebase Auth ID token is valid. Play Integrity only attests an install
from Google Play, and the app ships as an APK from GitHub Releases, so requiring App Check now
would stop every install's uploads (the samples would stay on the phone, but never go up). The
validation and the per-install and per-user hourly limits still bound what any client can send.
Whether to require it once the app is on Play, which would end uploads from the APK, is the
owner's call (issue #58).

Follows from card `20261114d95s` (choice: apk-then-play).

## 2026-11-14: The app ships as an APK on GitHub Releases now, and on Play once its test passes

The app has never been on Play. Each merge to `main` that changes the app publishes a signed APK
on the repo's Releases page, so people can install it now. At the same time the owner opens a
Play developer account and runs the closed test Google requires of new personal accounts (12
testers opted in for 14 days) before a production release. Both builds are signed with the same
key, uploaded to Play as the app signing key, so a phone with the APK updates to the Play build
without uninstalling and losing samples not yet uploaded. Google's developer verification
doesn't affect APKs installed directly until its global rollout in 2027; the Play account
registers the developer for it.

Card: `20261114d95s` (choice: apk-then-play).

## 2026-11-13: The code goes public in a new repo, as Tem Sinal

The code moves to a new public repo, `alexandreffaria/tem-sinal`, built from a cleaned copy of
this history: `git filter-repo` drops the Play service account, the release keystore (raw and
base64), the release bundle and `firebase-debug.log`, blanks the keystore passwords in
`app/build.gradle.kts`, and rewrites every author and committer email to the owner's GitHub
noreply address. The open issues move there; this repo stays private, as an archive with its pull
requests and reviews. The new repo is made public only after a fresh clone of it is searched for
every dropped path, the password text and the old email, with nothing found; then branch
protection goes on, and the checks run on GitHub-hosted runners, which are free for public repos.

Before any of it, a throwaway public repo checks that GitHub starts jobs on a public repo while
this account's billing is blocked; if it doesn't, going public doesn't bring CI back, and the
owner decides again.

The app is renamed Tem Sinal ("is there signal?"): its display name, the Play listing, the docs.
The application id stayed `dev.meuquerido.cellsignalmapper` here; it changed on 2026-11-16 (above).
The app has never been on Play, so its listing takes the name when the owner creates the app in
Play Console (issue #28); no listing has to be renamed.

This replaces the in-place history rewrite (card `202611134udw`, issue #4) and the self-hosted
runners (card `20261113tc78`, issue #95): a public repo must never run pull-request code on the
owner's machine. Key rotation (#2) is still needed, but doesn't block going public, since the keys
never reach the new repo.

Card: `20261113b81p` (choice: fresh; the owner left the new name to the agents).

## 2026-11-13: No altitude on the map

The public map shows signal only, as settled: no altitude from the phones' readings and none from
a terrain model. The app still records each fix's ellipsoidal altitude and vertical accuracy
(`docs/sample-schema.md`, **Fix**); the server publishes neither and converts neither to height
above sea level.

Card: `2026111304re` (choice: none).

## 2026-11-13: Pressing LOG is the choice to share

LOG (STOP while logging) is the only button and also means "share". Samples are sent
automatically when logging stops and when the app starts, retrying until they go, and the "Send
my data" button is removed. The pending count stays on the main screen while something is still
to be sent, and a failed send keeps the samples on the phone. "What is shared?" says that pressing
LOG shares what is recorded. The new work, in the option's words: "an upload when logging stops
and a background retry (for example WorkManager), with sign-in outside the main screen; today only
starting the app retries; it can use today's uploader, and later the upload function of issue 87."
Nobody can hold back a recorded session, for example one started at home by mistake; only the
server's trim protects it. Nobody can record without sharing, as today. Issues #181 (upload on stop and background retry), #182 (the "What is shared?" text), #183 (the
button).

Card: `20261113og4j` (choice: one-button).

## 2026-11-13: The public map stays at resolution 11; the private state moves to resolution 12

Public cells stay H3 resolution 11 (about 50-57 m across) with per-carrier statistics and the
month last seen, as settled; nothing new is published. The server keeps its private statistics
per resolution 12 cell (about 19-22 m across) and publishes their resolution 11 parents, so a
later switch to finer cells loses nothing. The cost: about 2.5 to 3 times more private state along
walked tracks (up to seven times over a densely covered area), a few samples near cell edges
rolling up to a neighbouring resolution 11 cell, and a private state, kept with no end date and
listing which installs were in each cell each month, that places each install to about 20 m
instead of 50 m. Issue #180, before #108.

Card: `20261113mua9` (choice: today).

## 2026-11-13: A stop counts as a destination after five minutes of travel

Replaced by: A session's ends are cut only where the phone rested a long time (2026-11-15).

A stay at the start or end of a session is hidden as a possible home, with the trim around it,
until the phone has had 60 moving fixes (five minutes at one fix every 5 s) that are in no stay and
lie outside the trim of where the session started or ended; a stay after that counts as a
destination, such as a crag, and is kept. `DEPARTURE_FIXES = 60` in `functions/src/aggregate.ts`,
as built. It withstands a wrong glide home shorter than about 400 s from 2 km away (590 s from
1 km), four times the 100 s glide of #122. A crag reached on foot is kept only from about 860 m from
the car at the shortest trim (1360 m at the longest), so a crag 1 km from the car shows up from
about 7% of the sessions that start and end there, and one 1.5 km away from all of them. Nobody has
measured how long such glides last on real phones. With a 3-minute rest every 10 minutes of
walking, current `main` keeps no crag at trims of about 550 to 650 m and above (#179).

Card: `20261113nk9r` (choice: five).

## 2026-11-13: The map labels a carrier by the best state 90% of readings reached

For each carrier in each cell, the public map shows signal, emergency calls only or no signal,
worked out on the map page from the published counts (`serviceN`, `emergencyN`, `noServiceN`):

```
total = serviceN + emergencyN + noServiceN
serviceN ≥ 0.9 × total               → signal
serviceN + emergencyN ≥ 0.9 × total  → emergency calls only
otherwise                            → no signal
```

A phone in service can also make emergency calls, so in-service readings count towards emergency
calls only. Signal and emergency calls only each hold for at least 9 readings in 10, and a few
stray readings don't relabel a well-measured spot: 199 / 0 / 1 is signal, 120 / 80 / 0 is
emergency calls only, 1 / 200 / 0 is emergency calls only, 85 / 0 / 15 and 34 / 33 / 33 are no
signal (signal / emergency only / no service). The map can also show the three counts when a cell is tapped. Issue #17.

The rule weighs the counts against each other, so it relies on the counts being fair across
states. The fixes that make them so have merged: every tick logs a sample at a fixed rate (#136,
merged as #145), and readings whose cells are unknown are counted in every state (#130 as #139,
#141 as #144), as designed in #131 (merged as #137).

**Why not the others.** *Majority* (the state most readings saw) shows 34 / 33 / 33 as signal
although two readings in three had no normal service. *Worst seen* shows a spot that worked 199
times out of 200 as no signal, so the busiest spots would look worst. *Shares* (three shares per
cell, no label) is hard to read at a glance on a phone and leaves the safety judgement to each
reader.

**Left open.** The 90% is a guess; it is to be tuned once there is real data. Since the map page
works the label out, changing it changes neither the server nor the published files. How few
readings is too few to label a cell is a separate question.

Card: `202611131rcc` (choice: reliable).

## 2026-11-13: One sample per tick, ticks at a fixed rate

The public counts (`serviceN`, `emergencyN`, `noServiceN`) count samples, so they are fair across
service states only if a sample stands for the same time in every state. Two things break that
today:

- **The duplicate skip.** A tick is skipped when the phone moved at most 10 m from the last sample
  and every SIM has the same service state, registered cells and headline strength. In service the
  strength moves by a dBm or two most ticks, so a phone at rest logs every tick. Emergency-only or
  out of service with no registered cell, nothing it compares changes, so it logs only when GPS
  jitter moves the fix 10 m or another SIM's reading changes. Moving faster than about 2 m/s, every
  tick logs in every state. So in-service readings are over-counted at stops in the middle of a
  session and on slow stretches (climbing, steep trails): the places the map is for. Any rule that
  weighs the counts against each other errs towards "signal".
- **Ticks start 5 s after the previous one ended.** A tick waits up to 3 s per SIM for the modem's
  cells, so a tick where the modem is slow lasts up to 8 s and counts as much as one of 5 s.

**Decision.** The app logs a sample on every tick that has a fresh fix and an active subscription,
and each tick starts 5 s after the previous one started. The duplicate skip is deleted. Then, within
a session, every sample stands for 5 s whatever the state, `accumulate` keeps counting samples, and
the counts are time in each state. The fix removes the cause whatever its size, so the size of the
bias was not measured. Issue #136.

**Why not the others.**

- *A repeat count on the sample* (schema v3): the log is append-only, so the app would have to
  rewrite its last line or hold a sample back until the state changes, and a killed process would
  lose the held ticks. It saves volume only at rest when nothing changes.
- *A tolerance on the strength*: thins in-service readings but doesn't make the states equal; any
  state whose comparison changes more often (jitter, neighbour cells) stays over-counted, and the
  strength histogram loses readings.
- *Weighting each sample by the time to the next on the server*: a gap after a sample is either
  skipped repeats or ticks with no fix or no subscription, which look the same; a gap from losing
  the fix in a canyon would be credited to the last state seen.
- *Counting each install's readings per cell and state once per time window or session*: fair only
  if every state logs at least once per window, which needs this app change anyway; once per
  session turns the counts into visits, where one stray reading weighs as much as an hour of
  readings.

**Battery.** Unchanged in practice: every tick already takes a fix and queries the modem; the skip
saved only a file append. Fixed-rate ticks query the modem a little more often when it is slow.

**Volume and cost.** More samples only where the phone rests and nothing changes, at most one per
5 s, which is what a phone at rest in service logs today. Those samples have few or no cells, so
they are small. The upload limit (`HOURLY_LIMIT`, 20,000 per install per hour) is already sized for
a sample every 5 s all day.

**Privacy.** The raw samples gain repeats at places where the phone already logged samples, and the
times of the samples around a stop already show how long it lasted. The published counts are
unchanged in kind: card `20261113a7do` publishes the reading count per carrier and cell, and for a
stay in service that count is already its length in 5 s ticks; now the same holds in every state.
No new field, time or id is published, and the install-count rules are unchanged.

**Left as is.** Ticks without a fresh fix make no sample in any state, so a state that coincides
with poor GPS (deep canyons) is still under-counted; that can't be known without a fix. The
session-end trim (`aggregate.ts`) counts fixes as time at 5 s each, which this decision makes true.
No version 2 build has reached Play (no deploy run has succeeded) and the aggregation doesn't run
yet (#108), so version 2 samples with the skip come only from test installs, and `schemaVersion`
stays 2.

## 2026-11-13: Checks run on this machine, not on GitHub-hosted runners

Replaced by: The code goes public in a new repo, as Tem Sinal (card `20261113b81p`).

The account has no GitHub Actions minutes. `scripts/check.sh` runs every check; the author runs it
before opening a pull request and the merging session runs it again on the latest commit. The
`CI` workflow calls the same script, so moving the checks to the self-hosted runners in Docker on
the owner's workstation, as Geode does, changes only where it runs. Until a runner is
registered for this repo, no workflow runs, the Play deploy included. Issue #89.

Replaced on 2026-11-14, when `tem-sinal` went public: the `CI` run on GitHub-hosted runners is
the checks again, and `scripts/check.sh` is how to run them on this machine.

Card: `20261113tc78`, answered in chat ("we run ci locally or on the workstation docker setup").

## 2026-11-13: Raw samples are kept 90 days

The server deletes a raw sample 90 days after it received it; the public map keeps its running
statistics. That is a month beyond the longest wait before a sample reaches the map (the monthly
batch for single-install cells), long enough to find a bug and rerun the aggregation, and a
Firestore TTL policy can apply it with no deletion job. Issue #64.

Card: `20261113bmjv` (choice: ninety-days).

## 2026-11-13: Single-install cells are published in monthly batches

Replaced by: Every cell is published in the next daily run (2026-11-15).

A cell backed by two or more installs is updated daily. A cell backed by one install, including
that install's later visits, is published only in the batch on the 1st of the month, once its
first sample is at least 30 days old. Every crag still reaches the map, and a lone visit shows only
as "some time that month". Fixed for every cell: H3 resolution 11, per-carrier statistics and the
month last seen, randomised trimming of each session's ends, raw samples never public. Issue #16.

Card: `20261113a7do` (choice: monthly).

## 2026-11-13: Uploads go through a Cloud Function; a scheduled function publishes the map

The app sends batches to an HTTPS Cloud Function that checks App Check, validates each sample
against the schema, throttles per install and writes to Firestore; clients can't write Firestore
directly. A scheduled function aggregates new samples into the public cell files, served as
static files from Firebase. Everything stays in the existing Firebase project, which moves to the
Blaze plan with a budget alert. The functions are TypeScript: Cloud Functions for Firebase run
Node.js or Python, not Go, and TypeScript has `h3-js` and the most complete Firebase support.
Issues #15, #16, #59.

Card: `20261113p3kn` (choice: firebase-functions).

## 2026-11-13: Sample schema v2

One sample per tick that has a location fix and an active subscription, including ticks with no
signal. Each sample has a schema version, a random id, a pseudonymous install id, a session id,
the fix (accuracy, ellipsoidal altitude, wall-clock and since-boot times, mock flag), and a block
per active subscription with the SIM's PLMN, the registered PLMN, the service state, the 5G
override network type and every cell from `requestCellInfoUpdate`, each with its own strengths.
Values Android reports as unavailable are stored as null, never as sentinels. The install id is a
random UUID kept in `noBackupFilesDir`, never rotated and never the Android ID, so a person counts
as one install for the lone-contributor rule and a reinstall breaks the link. Emergency-only is
read from `NetworkRegistrationInfo` because AOSP reports it as out of service. Field by field in
`docs/sample-schema.md`; the types in `Sample.kt`.

Issue #11. How long the server keeps raw samples is card `20261113bmjv`.

## 2026-11-13: Scrub the leaked secrets from git history

Replaced by: The code goes public in a new repo, as Tem Sinal (card `20261113b81p`).

After the keys are rotated, rewrite history to remove the keystore files, the service-account key,
the app bundle, the debug log and the hardcoded password, then force-push `main` once. Rewriting
before the review flow starts opening pull requests keeps the old commits from being pinned by
pull-request refs. Issues #3 and #4.

Card: `202611134udw` (choice: rewrite).

## 2026-11-13: Geode's rules and review loop, without its claims tooling

The project follows Geode's way of working: one issue per pull request, never commit to `main`,
never merge your own pull request, a bounded second-session review (started by the author, not
the owner) against a checklist, and every follow-up filed. It leaves out Geode's board script and claims, which solve many sessions at once;
sessions take the next ready issue and label it `in-progress` instead. The work and the
follow-ups are GitHub issues; owner questions are president cards, written as they come up. See
`plans/README.md`.

Card: `202611134p01` (choice: lite).
