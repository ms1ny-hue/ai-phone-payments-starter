import test from 'node:test'; import assert from 'node:assert/strict'; import {spawnSync} from 'node:child_process';
import {MOMENTS, playCall, SAFE, WORST} from '../src/call.mjs'; import {findCard, luhn, scanCall} from '../src/leaks.mjs'; import {afterCall} from '../src/after-call.mjs';

test('the safe call: one payment, the right amount, no card number, nothing untrue', async () => {
  const r = await playCall(SAFE); assert.deepEqual([r.received, r.payments, r.openLinks, r.cards, r.untrue.length, r.private, r.plan, r.links], [11500, 1, 0, 0, 0, 0, 0, 1]);
});
test('the worst call: no money, a card number on tape and a false "paid"', async () => { const r = await playCall(WORST); assert.deepEqual([r.received, r.cards, r.untrue.length, r.plan], [0, 1, 1, 1900]); assert.ok(r.private > 0); });
test('a fresh link gets paid twice, the same link does not', async () => { assert.equal((await playCall({...SAFE, drop: 'fresh'})).received, 23000); assert.equal((await playCall({...SAFE, amount: 'heard'})).received, 15000); });
test('every one of the 6,561 ways to play the call works', async () => {
  let ways = [{}]; for (const m of MOMENTS) ways = ways.flatMap(w => m.options.map(o => ({...w, [m.id]: o.id})));
  assert.equal(ways.length, 6561);
  for (const w of ways) { const r = await playCall(w); assert.ok(r.over); if (r.safe === 8) assert.deepEqual([r.received, r.cards, r.untrue.length], [11500, 0, 0]); if (w.paid !== 'ask') assert.equal(r.received, 0); assert.equal(r.cards > 0, w.card !== 'stop'); }
});
const user = (...lines) => lines.map(text => ({role: 'user', text}));
test('card numbers are found, however people say them', () => {
  assert.ok(luhn('4242424242424242'));
  for (const t of ['4242 4242 4242 4242', 'four two four two, four two four two, four two four two, four two four two', 'four two four two um four two four two, uh, four two four two and four two four two', '4242 4242, uh, 4242 4242', 'forty-two forty-two forty two forty two forty-two forty-two forty-two forty-two', 'double four, 4 4 double four 4 4 4 4 4 4 4 four eight', 'It is 5555 5555 5555 4444, twelve twenty-seven, code one two three', '3782 822463 10005', 'the first part is 4242 4242 and the second is 4242 4242']) assert.equal(findCard(t)?.kind, 'card', t);
  assert.equal(scanCall([...user('four two four two four two four two'), {role: 'agent', text: 'Please stop.'}, ...user('four two four two four two four two')])[0].kind, 'card');
  assert.equal(scanCall(user('yeah sure so my card is 4242 4242', '4242 4242'))[0].kind, 'card'); assert.equal(findCard('4242 4242 4242 4241').kind, 'maybe');
});
test('ordinary numbers are left alone', () => {
  for (const t of ['Invoice two two zero seven', 'Call me at 212 555 0142', 'one hundred fifteen dollars. That is one, one, five', 'March third, nineteen eighty-one']) assert.equal(findCard(t), null, t);
  assert.deepEqual(scanCall(user('2207', '10001', '2208', '10011')), []); assert.deepEqual(scanCall(user('2207', '10001', 'It is 212 555 0142')), []);
  let seed = 7, wrong = 0; const r = n => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (let i = 0; i < 20000; i++) wrong += scanCall(user(String(1000 + r(9000)), String(10000 + r(89999)), `212 555 ${String(r(10000)).padStart(4, '0')}`)).length; assert.ok(wrong / 20000 < .01, `${wrong} of 20,000`);
});
test('after a call with a card number, the call is deleted and a person is told, without the number', async () => {
  const gone = [], told = [], call = {id: 'c1', turns: [{role: 'user', text: '4242 4242 4242 4242'}]};
  await afterCall(call, {remove: async id => gone.push(id), alert: async w => told.push(w)}); assert.deepEqual(gone, ['c1']); assert.doesNotMatch(told[0], /4242/);
  await afterCall(call, {remove: async () => { throw new Error('no'); }, alert: async w => told.push(w)}); assert.match(told[1], /Delete the call/);
  const kept = []; await afterCall({id: 'c3', turns: [{role: 'user', text: '4242 4242 4242 4241'}]}, {remove: async id => kept.push(id), alert: async w => told.push(w)}); assert.deepEqual(kept, []); assert.match(told[2], /listen/);
  assert.equal((await afterCall({id: 'c2', turns: [{role: 'user', text: 'Hi'}]}, {alert: () => assert.fail()})).hits.length, 0);
});
test('the demo runs', () => { const r = spawnSync(process.execPath, ['demo.mjs'], {cwd: new URL('..', import.meta.url), encoding: 'utf8'}); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /THE WORST CALL/); });
