// Refreshes sports-sets.json from a sitemap saved by hand:
//   open https://www.sportscardspro.com/sitemap.xml, save it, then
//   node scripts/build-sports.mjs sitemap.xml
// SportsCardsPro turns away automated downloads, so this is not part of the daily
// run. Only set names are kept, never prices: its terms do not allow showing them.
import { readFile, writeFile } from 'node:fs/promises';
import { setsFromSitemap } from '../js/sports.js';

const sets = setsFromSitemap(await readFile(process.argv[2], 'utf8'));
const count = Object.values(sets).flat().length;
if (count < 1000) throw new Error(`Only ${count} sets found; is this the full sitemap?`);
await writeFile('sports-sets.json', JSON.stringify(sets));
console.log(`${count} sports sets`);
