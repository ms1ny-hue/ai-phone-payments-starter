// Plays one phone call twice: once with the safe choices and once with the worst ones. No keys, no packages.
import {playCall, SAFE, WORST} from './src/call.mjs';
import {usd} from './src/money.mjs';
const WHO = {agent: 'AI   ', user: 'Dana ', sound: '     '};
for (const [name, choices] of [['THE SAFE CALL', SAFE], ['THE WORST CALL', WORST]]) {
  const r = await playCall(choices);
  console.log(`\n=== ${name} ===`);
  for (const m of r.moments) { console.log(`\n${m.title}`); for (const l of [...m.opening, ...m.lines]) console.log(`  ${WHO[l.role]} ${l.text}${l.untrue ? '   <- not true' : ''}`); }
  console.log(`\nThat evening: ${r.evening}\n`);
  console.table({'Bill': usd(r.bill), 'Stripe received': usd(r.received), 'Payments': r.payments, 'Links still open': r.openLinks, 'Card numbers in the recording': r.cards, 'Untrue claims about the payment': r.untrue.length, 'Private facts told to someone unchecked': r.private, 'Monthly charge without a clear yes': r.plan ? usd(r.plan) : 'none'});
}
console.log('The words are a script. The results come from the same code that the server uses, and a stand-in for Stripe.\n');
