# Card Engine

Look up trading card prices by name or by voice.

- Search every card game in TCGplayer's catalogue (Pokémon, Yu-Gi-Oh!, Lorcana, One Piece and many more), plus Magic from Scryfall. Both sources update prices once a day
- Filter by game, price, rarity and set
- Voice search ("Charizard under 50 dollars") in Chrome, Edge and Safari
- Pick any color for the site

Sports and non-game cards have no free price feed, so the site links to eBay sold listings for them.

## Publish it

1. In the repository on GitHub, open **Settings → Pages** and set **Source** to **GitHub Actions**.
2. Open **Actions → Publish Card Engine → Run workflow**.

The workflow downloads fresh prices and publishes the site. It then repeats every day.
The first run takes about 15 minutes. GitHub pauses daily runs after 60 days without changes to a public
repository; run the workflow by hand to start them again.
GitHub Pages is free for public repositories; private ones need a paid plan.

## Run it on your computer

Needs Node 20 or newer and Python 3.

```bash
npm run data
```

```bash
npm start
```

Then open http://localhost:8000. For a quicker download of Pokémon and Lorcana only, run `CATEGORIES=3,71 npm run data`.
TCGCSV asks for at most one full download a day.

## Data

Prices are US dollar market prices based on sales, and are estimates. Cards with no recent sales show "No price". Card data and images come from
[TCGCSV](https://tcgcsv.com) (TCGplayer) and [Scryfall](https://scryfall.com).
Card Engine is not affiliated with them or with any card publisher.
