# Card Engine

Look up trading card prices by name or by voice.

- Search every card game in TCGplayer's catalogue (Pokémon, Yu-Gi-Oh!, Lorcana, One Piece and many more), plus Magic from Scryfall. Both sources update prices once a day
- Filter by game, price, rarity and set
- See each card's past prices on a graph, or look up its price on a date (card games, from February 2024)
- Find sports sets and open their prices and history on SportsCardsPro
- Voice search ("Charizard under 50 dollars") in Chrome, Edge and Safari
- Pick any color for the site

## Live eBay prices

Opening a card can show what eBay sellers are asking right now, and the Sports tab can search eBay for
sports and other cards. This needs a small Cloudflare Worker (in `worker/`) to keep the eBay keys private.
Until it is set up, the site links to eBay instead.

1. Join the [eBay Developers Program](https://developer.ebay.com/signin?tab=register).
2. Create a **Production** keyset. eBay asks about account deletion notices: turn on
   **Not persisting eBay data**. This project stores none.
3. Deploy the worker and paste the App ID and Cert ID when Cloudflare asks:

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/KngGoldeneye/card-engine/tree/main/worker)
4. Put the worker's address in `js/config.js`.

Never put the eBay keys in this repository. If the site moves to another address, update `ALLOWED_ORIGINS`
in `worker/wrangler.toml`.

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
