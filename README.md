# Card Engine

Look up trading card prices by name or by voice.

- Search every card game in TCGplayer's catalogue (Pokémon, Yu-Gi-Oh!, Lorcana, One Piece and many more), plus Magic from Scryfall. Both sources update prices once a day
- Search booster boxes, packs, tins and decks as well as single cards
- Filter by game, price, rarity and set
- See each card's past prices on a graph, or look up its price on a date (card games, from February 2024)
- Find sports sets and open their prices and history on SportsCardsPro
- Voice search ("Charizard under 50 dollars") in Chrome, Edge and Safari
- See each card ungraded first, then switch to PSA, BGS and other grades
- Scan a card: match a photo, read a graded slab, check a whole binder page, or get an AI condition estimate with centering and wear
- Save cards to lists, see what they are worth, and track how much of a set you have (kept in your browser)
- Filter by sport, league, team, player, year and features such as rookies, autographs and numbered cards
- Versions of a card grouped together, with print runs, reprint warnings and sold prices by grade and condition
- Suggestions while you type, nicknames ("Steph") and print-run searches ("1/1")
- Pick any color for the site

## Sports card prices

Sports cards can appear on the site with photos, prices from past sales and a price graph. The data comes
from [CardSight AI](https://cardsight.ai), through a small Cloudflare Worker (in `worker/`) that keeps the key private.
Until it is set up, sports searches link to other sites.

1. Get a free API key at [cardsight.ai](https://cardsight.ai). The free plan has 750 searches a month.
2. Deploy the worker and paste the key when Cloudflare asks:

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/KngGoldeneye/card-engine)
3. Put the worker's address in `js/config.js`.

Never put the key in this repository. If the site moves to another address, update `ALLOWED_ORIGINS`
in `wrangler.toml`.

## Photo tools

The worker also runs the photo tools. CardSight AI matches pictures against its catalogue. Cloudflare Workers AI
(the `[ai]` binding in `wrangler.toml`) reads cards, estimates condition and compares pictures as vectors. Both have
free allowances, and photos are not stored. Centering and whitening are measured in the browser (`js/measure.js`).

## Publish it

1. In the repository on GitHub, open **Settings → Pages** and set **Source** to **GitHub Actions**.
2. Open **Actions → Publish Card Engine → Run workflow**.

The workflow downloads fresh prices and publishes the site. After that it checks for new prices every hour
and republishes when there are some. The price source itself updates once a day.
The first run takes about 15 minutes. GitHub pauses the hourly checks after 60 days without changes to a public
repository; run the workflow by hand to start them again.
GitHub Pages is free for public repositories; private ones need a paid plan.

## Run it on your computer

Needs Node 20 or newer and Python 3.

```bash
npm run data
```

For price history (needs 7-Zip), also run:

```bash
npm run history
```

```bash
npm start
```

Then open http://localhost:8000. For a quicker download of Pokémon and Lorcana only, run `CATEGORIES=3,71 npm run data`.
TCGCSV asks for at most one full download a day.

## Data

`sports-sets.json` lists SportsCardsPro set pages. To add newer sets, follow the note in
`scripts/build-sports.mjs`.

Prices are US dollar market prices based on sales, and are estimates. Cards with no recent sales show "No price". Card data and images come from
[TCGCSV](https://tcgcsv.com) (TCGplayer) and [Scryfall](https://scryfall.com).
Card Engine is not affiliated with them or with any card publisher.
