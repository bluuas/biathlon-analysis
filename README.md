# Biathlon analysis

Two static web pages for coaches, athletes and stadium speakers, built on the split times and
shooting results of a biathlon race that is timed with RaceResult live timing.

- **Race analysis** – results with split ranks, race flow, time breakdown (skiing / range / penalties),
  ski and shooting rankings, percentage behind the fastest, a clean-shooting what-if and head-to-head comparison.
- **Live dashboard** – for speakers and coaches during the race: a view of the latest passages, who is on the range or heading for the finish,
  next starters and standings per category, with favourites, a category filter and a replay mode for finished races.

Live: <https://biathlon-analysis.pages.dev/> (analysis) and <https://biathlon-analysis.pages.dev/live> (live dashboard).

## Unofficial project

This is an independent hobby project. It is **not affiliated with, endorsed by or supported by RaceResult,
protiming, any race organiser or any federation**. The official results are the ones published by the
organiser and the timing company; everything shown here is derived from them and may contain errors.

The pages read the same public live-timing data that the official live page shows in the browser.
That interface is not a documented API and may change or stop working at any time. Please use it
considerately: load only the events you need and do not run automated bulk requests against the timing servers.
If you are from the timing provider and would like something changed, please open an issue.

## Privacy

The repository and the deployed pages contain **no athlete data**. Results are fetched by the visitor's
browser at runtime and are not stored on any server of this project. Favourites and settings are kept in
the browser's local storage. Do not commit race data or saved snapshots (`data/` and `*-analysis.html` are git-ignored).

## Usage

Open the page and enter a RaceResult event number or a `my.raceresult.com` link, or drop a CSV exported from the page.
Races timed by RaceTimePro (e.g. FESA Alpencup, Ski Austria Cup): download the "Analyse" Excel file of a competition from
`winter.racetime.pro` and drop it on the analysis page.
Useful link parameters: `?event=<number>`, and for the live page `&replay=1`, `&fav=<bibs>`, `&cat=<category>`.

Race formats: the number of shootings is read from the data. Penalty loop or time penalty per miss
(e.g. short individual, +45 s) is detected automatically and can be switched by hand.

## Development

No dependencies, no build tools beyond Python 3.

```
python3 scripts/build_site.py      # src/template.html + src/rr-loader.js -> site/index.html
python3 scripts/build_live.py      # src/live.html      + src/rr-loader.js -> site/live.html
```

`site/` is a plain static folder and can be hosted anywhere (GitHub Pages, Cloudflare Pages, a USB stick).
`scripts/fetch.py` and `scripts/build.py` are optional helpers that download one event to a local `data/` folder.

## Licence

MIT – see [LICENSE](LICENSE).
