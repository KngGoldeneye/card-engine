// Turns a spoken sentence into a search, then listens for one.

const GAMES = [
  ['85', /pok[eé]mon japan(ese)?|japanese pok[eé]mon/],
  ['3', /pok[eé]mon/],
  ['magic', /magic(?: the gathering)?/],
  ['2', /yu[\s-]*gi[\s-]*oh!?|you[\s-]*gi[\s-]*oh/],
  ['71', /(?:disney )?lorcana/],
  ['68', /one piece/],
  ['63', /digimon/],
  ['62', /flesh (?:and|&) blood/],
  ['79', /star wars unlimited/],
  ['other', /sports?|baseball|basketball|football|hockey|soccer|wrestling|mma|ufc|boxing|golf|tennis|racing/],
];

const SMALL = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90 };
const NUMBER = `(?:${Object.keys(SMALL).join('|')}|hundred|thousand|a(?= hundred| thousand))`;

/** "two hundred fifty" becomes 250. */
function spokenNumber(text) {
  let [total, part] = [0, 0];
  for (const w of text.trim().split(/[\s-]+|\band\b/).filter(Boolean)) {
    if (w === 'a') part = 1;
    else if (w === 'hundred') part = (part || 1) * 100;
    else if (w === 'thousand') { total += (part || 1) * 1000; part = 0; } else part += SMALL[w] ?? 0;
  }
  return total + part;
}

export function parseSpeech(sentence) {
  let text = ` ${sentence.toLowerCase().replace(/(\d),(?=\d{3})/g, '$1').replace(/[.?!,]+(\s|$)/g, ' ')} `;
  // Spelled-out amounts only count next to a price word, so "One Piece" stays a name.
  const plain = `${NUMBER}(?:[\\s-]+${NUMBER})*`;
  const amount = `${NUMBER}(?:[\\s-]+(?:and\\s+)?${NUMBER})*`;
  text = text
    .replace(new RegExp(`\\bbetween (${plain}) (and|to) (${plain})\\b`), (all, a, join, b) => `between ${spokenNumber(a)} ${join} ${spokenNumber(b)}`)
    .replace(new RegExp(`\\b(under|below|over|above|than|least) (${amount})(?= dollars?| bucks?|\\s*$)`), (all, word, a) => `${word} ${spokenNumber(a)}`);
  const result = { query: '', game: null, min: null, max: null, sort: null, sport: null };
  const take = (re, fn) => {
    const m = text.match(re);
    if (m) { fn(m); text = text.replace(m[0], ' '); }
  };
  const money = '\\$?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:dollars?|bucks?)?';
  const num = (s) => Number(s);

  take(new RegExp(`\\bbetween ${money} (?:and|to) ${money}`), (m) => { result.min = num(m[1]); result.max = num(m[2]); });
  take(new RegExp(`\\b(?:under|below|less than|cheaper than) ${money}`), (m) => { result.max = num(m[1]); });
  take(new RegExp(`\\b(?:over|above|more than|at least) ${money}`), (m) => { result.min = num(m[1]); });
  take(/\b(?:most expensive|most valuable|highest priced?)\b/, () => { result.sort = 'high'; });
  take(/\b(?:cheapest|lowest priced?)\b/, () => { result.sort = 'low'; });

  // A game name only counts when it reads as a filter, so "Dark Magician" or
  // "Magic Cylinder" stay card names.
  for (const [id, re] of GAMES) {
    // "Magic" also starts names such as Magic Johnson, so there it needs "the gathering".
    const opening = id === 'magic' ? 'magic the gathering' : re.source;
    const forms = new RegExp(`\\b(?:(?:in|from) (?:${re.source})(?: cards?)?|(?:${re.source}) cards?)\\b|^\\s*(?:${opening})\\s+`);
    if (forms.test(text)) { 
      take(forms, (m) => {
        result.game = id;
        const sport = id === 'other' && m[0].match(/baseball|basketball|football|hockey|soccer|wrestling|mma|ufc|boxing|golf|tennis|racing/);
        if (sport) result.sport = sport[0] === 'mma' ? 'ufc' : sport[0];
      });
      break;
    }
  }

  text = text
    .replace(/^\s*how much (?:does|do|would|is|are) (.+?) (?:cost|go for|sell for|worth)\s*$/, ' $1 ')
    .replace(/^\s*(?:(?:hey|please|can you|could you|i want to see|i want|i'd like to see|i'm looking for|i am looking for|do you have|tell me)\s+)*/, ' ')
    .replace(/^\s*(?:show me|find me|find|search for|search|look up|how much (?:is|are|for)|what(?:'s| is) the price (?:of|for)|price (?:of|for|check))\s+/, ' ')
    .replace(/\s+(?:worth|prices?|cards?)\s*$/g, ' ')
    .replace(/^\s*(?:an?|the|my|some|any|all)\s+/, ' ')
    .replace(/\s+(?:worth|prices?|cards?)\s*$/g, ' ')
    .replace(/^\s*cards?\s*$/, ' ');
  result.query = text.replace(/\s+/g, ' ').trim();
  return result;
}

export function setupVoice(button, status, onHeard) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    button.disabled = true;
    button.title = 'Voice search needs Chrome, Edge or Safari';
    return;
  }
  let active = null;
  const stop = () => { active = null; button.setAttribute('aria-pressed', 'false'); };
  button.addEventListener('click', () => {
    if (active) { active.abort(); stop(); status.textContent = ''; return; }
    const rec = new Recognition();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const said = e.results[0][0].transcript;
      status.textContent = `Heard “${said}”`;
      onHeard(parseSpeech(said));
    };
    rec.onerror = (e) => {
      if (e.error === 'aborted') return; // stopped on purpose
      status.textContent = e.error === 'not-allowed'
        ? 'Microphone is blocked. Allow it in your browser settings, then try again.'
        : ['network', 'service-not-allowed'].includes(e.error) ? 'Voice search is not available in this browser right now. Type your search instead.'
        : 'Did not catch that. Press the microphone and try again.';
    };
    rec.onend = stop;
    active = rec;
    button.setAttribute('aria-pressed', 'true');
    status.textContent = 'Listening… try “Charizard under 50 dollars”';
    try { rec.start(); } catch { stop(); status.textContent = 'Could not start the microphone. Try again.'; }
  });
}
