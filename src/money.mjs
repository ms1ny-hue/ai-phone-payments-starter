// Amounts are whole cents everywhere. Never let a model do this part.
export const usd = cents => `$${(cents / 100).toLocaleString('en-US', {minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2})}`;
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = ' ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
function words(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${words(n % 100)}` : ''}`;
  return `${words(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${words(n % 1000)}` : ''}`;
}
/** 11500 becomes "one hundred fifteen dollars. That is one, one, five". The digits make 15 and 50 impossible to confuse. */
export function sayAmount(cents) {
  if (!Number.isInteger(cents) || cents <= 0 || cents >= 1e8) throw new Error('Amount must be whole cents, above zero');
  const dollars = Math.floor(cents / 100), rest = cents % 100;
  const main = [dollars && `${words(dollars)} ${dollars === 1 ? 'dollar' : 'dollars'}`, rest && `${words(rest)} ${rest === 1 ? 'cent' : 'cents'}`].filter(Boolean).join(' and ');
  return dollars < 13 ? main : `${main}. That is ${[...String(dollars)].map(d => ONES[d]).join(', ')}${rest ? `, and ${words(rest)} ${rest === 1 ? 'cent' : 'cents'}` : ''}`;
}
