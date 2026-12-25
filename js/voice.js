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

export function parseSpeech(sentence) {
  let text = ` ${sentence.toLowerCase().replace(/[.?!,]+(\s|$)/g, ' ')} `;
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
    const forms = new RegExp(`\\b(?:(?:in|from) (?:${re.source})(?: cards?)?|(?:${re.source}) cards?)\\b|^\\s*(?:${re.source})\\s+`);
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
    .replace(/^\s*(?:(?:hey|please|can you|could you)\s+)*/, ' ')
    .replace(/^\s*(?:show me|find me|find|search for|search|look up|how much (?:is|are|for)|what(?:'s| is) the price (?:of|for)|price (?:of|for|check))\s+/, ' ')
    .replace(/\s+(?:worth|prices?|cards?)\s*$/g, ' ')
    .replace(/^\s*(?:an?|the)\s+/, ' ')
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
