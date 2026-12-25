import test from 'node:test'; import assert from 'node:assert/strict';
import {createFakeStripe} from '../src/fake-stripe.mjs'; import {createPayments, memoryBills, memoryLedger, SAMPLE_BILLS} from '../src/payments.mjs'; import {fileLedger} from '../src/ledger.mjs';
import {mkdtempSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
import {memoryRecord} from '../src/record.mjs'; import {sayAmount, usd} from '../src/money.mjs';

function desk(more = {}) {
  let t = Date.UTC(2027, 0, 12, 15); const now = () => t, stripe = createFakeStripe({now}), texts = [], emails = [], record = memoryRecord(), bills = memoryBills(SAMPLE_BILLS), ledger = memoryLedger(); let n = 0;
  const p = createPayments({stripe, bills, ledger, now, record, publicUrl: 'https://pay.example', code: () => `c${++n}`, send: {text: async (to, body) => { texts.push({to, body}); }, email: async (to, body) => { emails.push({to, body}); }}, ...more});
  stripe.on(e => { d.waiting.push(p.onStripeEvent(e)); });
  const d = {p, stripe, texts, emails, record, bills, ledger, now, waiting: [], pass: minutes => { t += minutes * 6e4; }, settled: async () => { while (d.waiting.length) await d.waiting.shift(); }};
  d.found = (conversation = 'a', invoice = '2207', zip = '10001') => p.findBill({conversation, invoice, zip});
  return d;
}

test('the whole way: find, text, pay, confirm', async () => {
  const d = desk(), f = await d.found(); assert.equal(f.result, 'found'); assert.match(f.say_amount, /one, one, five/);
  assert.equal((await d.p.sendLink({conversation: 'a'})).result, 'sent'); assert.equal(d.texts[0].to, '+12125550142');
  assert.equal((await d.p.checkPayment({conversation: 'a'})).result, 'not_paid_yet');
  d.stripe.pay(d.stripe.all()[0].id); assert.equal((await d.p.checkPayment({conversation: 'a'})).result, 'paid'); assert.equal(d.stripe.received(), 11500);
});
test('says nothing about a bill until number and ZIP both fit, and not which one was wrong', async () => {
  const d = desk(), a = await d.found('a', '2207', '99999'), b = await d.found('b', '9999', '10001');
  assert.deepEqual(a, b); assert.deepEqual(Object.keys(a), ['result', 'tries_left']);
  assert.equal((await d.p.sendLink({conversation: 'a'})).result, 'find_the_bill_first'); assert.equal((await d.p.checkPayment({conversation: 'zz'})).result, 'find_the_bill_first');
});
test('three wrong tries end it for the call, and six for the caller that day. The real customer still gets in', async () => {
  const d = desk(), as = (conversation, caller, zip) => d.p.findBill({conversation, caller, invoice: '2207', zip});
  for (let i = 0; i < 2; i++) await as('a', '+12125550199', '1'); assert.equal((await as('a', '+12125550199', '1')).result, 'ask_a_person'); assert.equal((await as('a', '+12125550199', '10001')).result, 'ask_a_person');
  for (let i = 0; i < 3; i++) await as('b', '+12125550199', '2'); assert.equal((await as('c', '+12125550199', '10001')).result, 'ask_a_person');
  assert.equal((await as('d', '+12125550142', '10001')).result, 'found'); d.pass(1441); assert.equal((await as('e', '+12125550199', '10001')).result, 'found');
});
test('guessing through many bills stops, also when the guesses are right or come all at once', async () => {
  const many = Array.from({length: 300}, (_, i) => ({...SAMPLE_BILLS[0], id: `x${i}`, number: String(3000 + i), zip: i % 3 ? '10002' : '10001'})), slow = memoryBills(many), d = desk({bills: {...slow, find: async n => { await new Promise(r => setTimeout(r, 1)); return slow.find(n); }}}), out = [];
  for (let i = 0; i < 300; i++) out.push((await d.p.findBill({conversation: `c${i}`, caller: '+12125550199', invoice: String(3000 + i), zip: '10001'})).result); assert.ok(out.filter(r => r === 'found').length <= 5);
  const e = desk({bills: {...slow, find: async n => { await new Promise(r => setTimeout(r, 1)); return slow.find(n); }}}), all = await Promise.all(Array.from({length: 50}, (_, i) => e.found('one', String(3000 + i), '99999'))); assert.equal(all.filter(r => r.result === 'no_match').length, 2);
  const f = desk({bills: slow}); let open = 0; for (let i = 0; i < 300; i++) if ((await f.found(`h${i}`, String(3000 + i), '10001')).result === 'found') open++; assert.ok(open < 40, 'a hidden number has the limit per hour');
});
test('a bill without a ZIP code on file opens for nobody', async () => {
  const d = desk({bills: memoryBills([{...SAMPLE_BILLS[0], zip: null}])}); for (const zip of [undefined, '', null, '-']) assert.equal((await d.p.findBill({conversation: `z${zip}`, invoice: '2207', zip})).result, 'no_match');
});
test('an amount, a phone number or a customer from the AI is ignored', async () => {
  const d = desk(); await d.found(); await d.p.sendLink({conversation: 'a', amount: 100, to: '+19995550000', phone: '+19995550000', bill: 'b2'});
  assert.equal(d.stripe.all()[0].amount_total, 11500); assert.equal(d.stripe.all()[0].metadata.bill, 'b1'); assert.equal(d.texts[0].to, '+12125550142');
});
test('asking again gives the same link, also in a second call', async () => {
  const d = desk(); await d.found(); await d.p.sendLink({conversation: 'a'}); await d.found('b'); assert.equal((await d.p.sendLink({conversation: 'b'})).result, 'same_link_sent_again');
  assert.equal(d.stripe.all().length, 1); assert.equal(d.texts[0].body, d.texts[1].body);
});
test('two calls at the same moment make one link', async () => {
  const d = desk(); await d.found('a'); await d.found('b'); await Promise.all([d.p.sendLink({conversation: 'a'}), d.p.sendLink({conversation: 'b'})]); assert.equal(d.stripe.all().length, 1);
});
test('a lost answer from Stripe does not make a second link', async () => {
  const d = desk(); await d.found(); d.stripe.loseAnswers(1); assert.equal((await d.p.sendLink({conversation: 'a'})).result, 'sent'); assert.equal(d.stripe.all().length, 1);
  const e = desk(); await e.found(); e.stripe.loseAnswers(2); assert.equal((await e.p.sendLink({conversation: 'a'})).result, 'ask_a_person'); e.pass(3); assert.equal((await e.p.sendLink({conversation: 'a'})).result, 'sent'); assert.equal(e.stripe.all().length, 1);
});
test('a new amount closes the old link', async () => {
  const d = desk(); await d.found(); await d.p.sendLink({conversation: 'a'}); d.bills.set('b1', {amount: 9000});
  assert.equal((await d.p.sendLink({conversation: 'a'})).result, 'sent'); assert.deepEqual(d.stripe.all().map(s => [s.amount_total, s.status]), [[11500, 'expired'], [9000, 'open']]);
});
test('a link that ran out is replaced', async () => {
  const d = desk(); await d.found(); await d.p.sendLink({conversation: 'a'}); d.pass(61); assert.equal((await d.p.checkPayment({conversation: 'a'})).result, 'expired');
  assert.equal((await d.p.sendLink({conversation: 'a'})).result, 'sent'); assert.equal(d.stripe.all().filter(s => s.status === 'open').length, 1);
});
test('a slow bank payment is not "paid", and gets no second link', async () => {
  const d = desk(); await d.found(); await d.p.sendLink({conversation: 'a'}); const id = d.stripe.all()[0].id; d.stripe.pay(id, {slow: true}); await d.settled();
  assert.equal((await d.p.checkPayment({conversation: 'a'})).result, 'processing'); assert.equal((await d.p.sendLink({conversation: 'a'})).result, 'processing');
  d.stripe.settle(id); await d.settled(); assert.equal((await d.p.checkPayment({conversation: 'a'})).result, 'paid');
  const e = desk(); await e.found(); await e.p.sendLink({conversation: 'a'}); const x = e.stripe.all()[0].id; e.stripe.pay(x, {slow: true}); await e.settled(); e.stripe.settle(x, false); await e.settled(); assert.equal((await e.p.checkPayment({conversation: 'a'})).result, 'failed');
});
test('a payment after the call is still written down', async () => {
  const d = desk(); await d.found(); await d.p.sendLink({conversation: 'a'}); d.pass(20); d.stripe.pay(d.stripe.all()[0].id); await d.settled();
  assert.equal((await d.ledger.get('b1')).paid.amount, 11500); assert.equal((await d.found('b')).result, 'already_paid'); assert.equal(d.record.lines.findLast(l => l.step === 'stripe').result, 'paid');
});
test('two payments for one bill go to a person', async () => {
  const d = desk(); await d.found(); await d.p.sendLink({conversation: 'a'}); const extra = await d.stripe.create({bill: 'b1', amount: 11500, label: 'x', expiresAt: Date.UTC(2027, 0, 12, 16)});
  d.stripe.pay(d.stripe.all()[0].id); d.stripe.pay(extra.id); await d.settled(); assert.deepEqual(await d.p.checkPayment({conversation: 'a'}), {result: 'ask_a_person', why: 'Possible duplicate payment; manual reconciliation required'});
});
test('a payment with another amount goes to a person', async () => {
  const d = desk(); await d.found(); const s = await d.stripe.create({bill: 'b1', amount: 500, label: 'x', expiresAt: Date.UTC(2027, 0, 12, 16)}); d.stripe.pay(s.id); await d.settled();
  const r = await d.p.checkPayment({conversation: 'a'}); assert.equal(r.result, 'ask_a_person');
});
test('a bill over your limit goes to a person', async () => { const d = desk({personAbove: 10000}); await d.found(); assert.equal((await d.p.sendLink({conversation: 'a'})).result, 'ask_a_person'); assert.equal(d.stripe.all().length, 0); });
test('at most four links a day', async () => { const d = desk(); for (let i = 0; i < 4; i++) { await d.found(`c${i}`); assert.equal((await d.p.sendLink({conversation: `c${i}`})).result, 'sent'); d.pass(61); } await d.found('z'); assert.equal((await d.p.sendLink({conversation: 'z'})).result, 'ask_a_person'); });
test('a text that fails is reported, and the link survives', async () => {
  let down = true; const d = desk({send: {text: async () => { if (down) throw new Error('down'); }, email: async () => {}}}); await d.found(); assert.equal((await d.p.sendLink({conversation: 'a'})).result, 'not_sent'); down = false;
  assert.equal((await d.p.sendLink({conversation: 'a'})).result, 'same_link_sent_again'); await d.found('b', '2208', '10011'); assert.equal((await d.p.sendLink({conversation: 'b', by: 'email'})).result, 'not_sent');
});
test('the short link works until the bill is paid', async () => {
  const d = desk(); await d.found(); await d.p.sendLink({conversation: 'a'}); const code = d.texts[0].body.split('/').at(-1); assert.equal((await d.p.openLink(code)).state, 'open'); d.stripe.pay(d.stripe.all()[0].id); assert.deepEqual(await d.p.openLink(code), {state: 'paid'}); assert.equal((await d.p.openLink('nope')).state, 'unknown');
});
test('the record says who did what, and holds no phone number', async () => {
  const d = desk(); await d.found(); await d.p.sendLink({conversation: 'a'}); await d.p.checkPayment({conversation: 'a'}); assert.deepEqual(d.record.lines.map(l => `${l.step}: ${l.result}`), ['find_bill: found', 'send_payment_link: sent', 'check_payment: not_paid_yet']); assert.doesNotMatch(JSON.stringify(d.record.lines), /5550142|dana/);
});
test('amounts are spoken so that fifteen and fifty cannot be mixed up', () => {
  assert.equal(sayAmount(11500), 'one hundred fifteen dollars. That is one, one, five'); assert.equal(sayAmount(15000), 'one hundred fifty dollars. That is one, five, zero'); assert.equal(sayAmount(34050), 'three hundred forty dollars and fifty cents. That is three, four, zero, and fifty cents'); assert.equal(sayAmount(500), 'five dollars'); assert.throws(() => sayAmount(1.5)); assert.throws(() => sayAmount(0)); assert.equal(usd(11500), '$115');
});
test('an old link for an old amount cannot be opened, and a late payment on it goes to a person', async () => {
  const d = desk(); await d.found(); await d.p.sendLink({conversation: 'a'}); const short = d.texts[0].body.split('/').at(-1), id = d.stripe.all()[0].id;
  d.bills.set('b1', {amount: 15000}); assert.deepEqual(await d.p.openLink(short), {state: 'expired'}); assert.equal(d.stripe.all()[0].status, 'expired');
  const e = desk(); await e.found(); await e.p.sendLink({conversation: 'a'}); e.bills.set('b1', {amount: 15000}); e.stripe.pay(e.stripe.all()[0].id); await e.settled(); assert.equal((await e.p.checkPayment({conversation: 'a'})).result, 'ask_a_person'); assert.ok(id);
});
test('a change in your invoicing system is never overwritten', async () => {
  const d = desk(); await d.found(); await d.p.sendLink({conversation: 'a'}); const get = d.stripe.get; d.stripe.get = async id => { d.bills.set('b1', {amount: 9000, phone: '+12125550111'}); return get(id); };
  await d.p.checkPayment({conversation: 'a'}); const b = await d.bills.get('b1'); assert.deepEqual([b.amount, b.phone], [9000, '+12125550111']); await d.p.sendLink({conversation: 'a'}); assert.equal(d.texts.at(-1).to, '+12125550111');
});
test('after a restart the same link is used, with the ledger in a file', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ledger-')), 'ledger.json'), d = desk({ledger: fileLedger(path)}); await d.found(); await d.p.sendLink({conversation: 'a'}); const short = d.texts[0].body.split('/').at(-1);
  const p = createPayments({stripe: d.stripe, bills: d.bills, now: d.now, ledger: fileLedger(path), publicUrl: 'https://pay.example', send: {text: async () => {}}}); await p.findBill({conversation: 'b', invoice: '2207', zip: '10001'});
  assert.equal((await p.sendLink({conversation: 'b'})).result, 'same_link_sent_again'); assert.equal(d.stripe.all().length, 1); assert.equal((await p.openLink(short)).state, 'open');
});
test('at most six messages a day for one bill, and they say who is writing', async () => { const d = desk({business: 'Harbor Heating'}); await d.found(); for (let i = 0; i < 20; i++) await d.p.sendLink({conversation: 'a'}); assert.equal(d.texts.length, 6); assert.match(d.texts[0].body, /^Harbor Heating: /); });
test('a slash at the end of the address does no harm', async () => { const d = desk({publicUrl: 'https://pay.example/'}); await d.found(); await d.p.sendLink({conversation: 'a'}); assert.match(d.texts[0].body, /example\/pay\/c/); });
test('a bill that was paid another way is not charged, and your system hears about a payment once', async () => {
  const heard = [], d = desk({onPaid: (b, p) => { heard.push([b.id, p.amount]); }}); await d.found(); await d.p.sendLink({conversation: 'a'}); d.stripe.pay(d.stripe.all()[0].id); await d.settled(); await d.p.checkPayment({conversation: 'a'}); assert.deepEqual(heard, [['b1', 11500]]);
  const e = desk(); await e.found(); e.bills.set('b1', {paid: true}); assert.equal((await e.p.sendLink({conversation: 'a'})).result, 'already_paid'); assert.equal((await e.p.checkPayment({conversation: 'a'})).result, 'already_paid');
});

test('an unresolved create attempt does not open another session after its expiry window', async () => {
 const d=desk();await d.found();d.stripe.loseAnswers(2);assert.equal((await d.p.sendLink({conversation:'a'})).result,'ask_a_person');
 d.pass(31);assert.equal((await d.p.sendLink({conversation:'a'})).result,'ask_a_person');assert.equal(d.stripe.all().length,1);
});
test('an unexpected currency on a known paid session is a review, never paid', async () => {
 const d=desk();await d.found();await d.p.sendLink({conversation:'a'});const id=d.stripe.all()[0].id,short=d.texts[0].body.split('/').at(-1),get=d.stripe.get;
 d.stripe.get=async x=>({...await get(x),currency:'eur'});d.stripe.pay(id);await d.settled();assert.equal((await d.p.checkPayment({conversation:'a'})).result,'ask_a_person');assert.equal((await d.p.openLink(short)).state,'review');
 assert.equal((await d.found('new')).result,'ask_a_person');
});
test('provider create response with mismatched amount is never sent',async()=>{
 const d=desk();await d.found();const create=d.stripe.create;
 d.stripe.create=async x=>({...await create(x),amount_total:x.amount+1});
 assert.equal((await d.p.sendLink({conversation:'a'})).result,'ask_a_person');assert.equal(d.texts.length,0);
});
test('a failed downstream callback is reconciled on retry with the same session identity',async()=>{
 const seen=[];let first=true;const d=desk({onPaid:(b,p)=>{seen.push(p.session);if(first){first=false;throw Error('temporary')} }});
 await d.found();await d.p.sendLink({conversation:'a'});d.stripe.pay(d.stripe.all()[0].id);await d.settled();
 assert.equal((await d.p.checkPayment({conversation:'a'})).result,'paid');assert.equal(seen.length,2);assert.equal(seen[0],seen[1]);
});
