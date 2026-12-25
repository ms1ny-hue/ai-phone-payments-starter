// Finds card numbers in what was said or typed. Callers read them out even when nobody asks.
// 'card' fits the rules of a card company. 'maybe' is a long number that does not, for example a misheard one.
const UNIT = {zero: 0, oh: 0, o: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9};
const TEEN = {ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19};
const TENS = {twenty: 2, thirty: 3, forty: 4, fourty: 4, fifty: 5, sixty: 6, seventy: 7, eighty: 8, ninety: 9};
const REPEAT = {double: 2, triple: 3}, FILLER = new Set('um uh uhm er erm hm hmm ah and then so okay ok yeah yes like sorry wait'.split(' '));
/** Words that say what a number is. Those digits are not part of a card. */
const OTHER_NUMBER = /\b(invoice|bill|zip|phone|account|order|booking|tenant|unit)\b/i;

/** The check digit rule that every payment card number follows. */
export function luhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) { let d = Number(digits.at(-1 - i)); if (i % 2) d = d > 4 ? d * 2 - 9 : d * 2; sum += d; }
  return sum % 10 === 0;
}
/** First digits and length, per card company: Visa, Mastercard, American Express, Discover, JCB, Diners Club, UnionPay. */
const BRAND = /^(4\d{12}(\d{3}(\d{3})?)?|5[1-5]\d{14}|(222[1-9]|22[3-9]\d|2[3-6]\d\d|27[01]\d|2720)\d{12}|3[47]\d{13}|(6011|65\d\d|64[4-9]\d)\d{12}|35(2[89]|[3-8]\d)\d{12}|3(0[0-5]|[68]\d)\d{11}|62\d{14,17})$/;
export const isCard = digits => BRAND.test(digits) && luhn(digits);
/** A card at the start of these digits, with room for a date and a code after it. */
const cardAtStart = digits => { for (const n of [16, 15, 14, 19, 18, 17, 13]) if (digits.length >= n && digits.length - n <= 8 && isCard(digits.slice(0, n))) return digits.slice(0, n); };

/** A card said in pieces. People break it where the printed groups end, and a ZIP code or a phone number does not fit there. */
function cardInPieces(pieces) {
  const card = cardAtStart(pieces.join('')); if (!card) return;
  let at = 0; for (const p of pieces) { at += p.length; if (at >= card.length) return card; if (!(card.length === 15 ? [4, 10] : [4, 8, 12]).includes(at)) return; }
}

/** Runs of digits, spoken or written: "4242 4242", "four two um four two", "forty-two", "double four". */
export function digitRuns(text) {
  const runs = []; let run = '', times = 1, tens = null;
  const put = d => { run += String(d).repeat(times); times = 1; };
  const flush = () => { if (tens !== null) { put(tens * 10); tens = null; } }, end = () => { flush(); if (run) runs.push(run); run = ''; times = 1; };
  for (const token of String(text).toLowerCase().match(/\d+|[a-z']+/g) ?? []) {
    if (/^\d+$/.test(token)) { flush(); run += token; times = 1; }
    else if (Object.hasOwn(REPEAT, token)) { flush(); times = REPEAT[token]; }
    else if (Object.hasOwn(TENS, token)) { flush(); tens = TENS[token]; }
    else if (Object.hasOwn(TEEN, token)) { flush(); put(TEEN[token]); }
    else if (Object.hasOwn(UNIT, token)) { if (tens !== null && UNIT[token] > 0) { put(tens * 10 + UNIT[token]); tens = null; } else { flush(); put(UNIT[token]); } }
    else if (!FILLER.has(token)) end();
  }
  end(); return runs;
}
const last4 = d => d.slice(-4);

/** Looks at one piece of text. */
export function findCard(text) {
  const runs = digitRuns(text);
  // The whole run, or a card with more digits before or after it.
  for (const r of runs) for (let i = 0; i + 13 <= r.length; i++) { const hit = cardAtStart(r.slice(i)); if (hit) return {kind: 'card', last4: last4(hit)}; }
  if (!OTHER_NUMBER.test(text)) for (let i = 0; i < runs.length; i++) { const hit = cardInPieces(runs.slice(i)); if (hit) return {kind: 'card', last4: last4(hit)}; }
  const long = runs.find(r => r.length >= 13 && r.length <= 19);
  return long ? {kind: 'maybe', last4: last4(long)} : null;
}

/** Reads a whole call. Also finds a number that the caller split over several turns. */
export function scanCall(turns) {
  const hits = []; let parts = [];
  turns.forEach(({role, text}, i) => {
    const hit = findCard(text); if (hit) hits.push({turn: i, role, ...hit});
    if (role !== 'user' || hit) { if (hit) parts = []; return; }
    const digits = digitRuns(text).join('');
    if (!digits || OTHER_NUMBER.test(text)) { if (text.trim().split(/\s+/).length > 4 || OTHER_NUMBER.test(text)) parts = []; return; }
    parts.push({turn: i, digits});
    for (let from = 0; from < parts.length - 1; from++) {
      const split = cardInPieces(parts.slice(from).map(p => p.digits));
      if (split) { hits.push({turn: parts[from].turn, to: i, role, kind: 'card', last4: last4(split)}); parts = []; break; }
    }
  });
  return hits;
}
