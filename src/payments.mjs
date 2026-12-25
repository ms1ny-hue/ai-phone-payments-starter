// What a phone agent may do. Three tools, and the rules that protect money live here, not in the prompt.
// Nothing here knows which voice tool you use. It works the same for any of them, and for a person at a desk.
// The AI never chooses an amount, a customer or a phone number: the tools have no field for them.
import {sayAmount} from './money.mjs';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const tail = phone => String(phone).replace(/\D/g, '').slice(-2);
const plain = x => String(x ?? '').replace(/\W/g, '').toLowerCase();
const person = why => ({result: 'ask_a_person', why});

/**
 * bills: {find(number), get(id)}. Read only. A bill is {id, number, zip, amount, label, phone, email, paid}. This code never changes it.
 * ledger: {get(id), save(id, state), findCode(code)}. What happened to our links. It has to survive a restart.
 * send: {text(to, words), email(to, words)}. Either may throw.
 * record: {add(line)} keeps who did what, and when.
 * personAbove: bills over this amount (in cents) are for a person.
 * onPaid(bill, payment): tell your invoicing system.
 */
export function createPayments({stripe, bills, ledger = memoryLedger(), send, publicUrl, business = 'Harbor Heating', code = randomCode, now = () => Date.now(), linkMinutes = 60, personAbove = 100_000,
  triesPerCall = 3, triesPerCaller = 6, triesPerBill = 20, triesPerHour = 60, billsPerCaller = 5, linksPerDay = 4, messagesPerDay = 6, record = {add() {}}, onPaid = () => {}, log = () => {}}) {
  const calls = new Map(), queue = new Map(), marks = new Map(), site = publicUrl.replace(/\/+$/, '');

  /** One thing at a time per bill and per call, so that two at once cannot open two links or guess in parallel. */
  const oneByOne = (name, job) => { const run = (queue.get(name) ?? Promise.resolve()).then(job, job), end = run.catch(() => {}); queue.set(name, end); end.then(() => { if (queue.get(name) === end) queue.delete(name); }); return run; };
  /** How often something happened in the last while. */
  const count = (name, time) => { const kept = (marks.get(name) ?? []).filter(m => now() - m.at < time); if (kept.length) marks.set(name, kept); else marks.delete(name); return kept; };
  const mark = (name, what) => marks.set(name, [...(marks.get(name) ?? []), {at: now(), what}]);
  const stateOf = async id => ({links: [], sent: [], ...await ledger.get(id)});

  /** Writes one line for every step, then passes the answer on. */
  const kept = (step, job) => async ask => {
    const answer = await job(ask ?? {}), bill = calls.get(ask?.conversation)?.bill ?? null;
    await record.add({at: new Date(now()).toISOString(), call: ask?.conversation ?? null, step, bill, result: answer.result, ...(answer.why ? {why: answer.why} : {})});
    return answer;
  };

  /** Tool 1. The caller proves that they have the bill. Say nothing about it before that. `caller` is only used to slow down guessing. It is never proof. */
  const findBill = ({conversation, caller, invoice, zip}) => conversation ? oneByOne(`call:${conversation}`, async () => {
    const call = calls.get(conversation) ?? {tries: 0, bill: null}; calls.set(conversation, call);
    const number = String(invoice ?? '').replace(/\D/g, ''), phone = /^\+?\d{7,15}$/.test(caller ?? '') ? caller : null;
    if (call.tries >= triesPerCall || (phone && count(`caller:${phone}`, DAY).length >= triesPerCaller) || count(`bill:${number}`, DAY).length >= triesPerBill || count('all', HOUR).length >= triesPerHour) return person('Too many wrong tries');
    const bill = number && await bills.find(number);
    if (!bill || !plain(bill.zip) || plain(bill.zip) !== plain(zip)) {
      call.tries++; call.bill = null; for (const n of [`bill:${number}`, 'all', ...(phone ? [`caller:${phone}`] : [])]) mark(n);
      // Do not say which of the two was wrong. That would help someone who is guessing.
      return call.tries >= triesPerCall ? person('Too many wrong tries') : {result: 'no_match', tries_left: triesPerCall - call.tries};
    }
    // Someone who opens many different bills is not a customer with a bill.
    const opened = new Set(count(`opened:${phone ?? conversation}`, DAY).map(m => m.what));
    if (!opened.has(bill.id) && opened.size >= billsPerCaller) { call.bill = null; return person('Too many different bills'); }
    if (!opened.has(bill.id)) mark(`opened:${phone ?? conversation}`, bill.id);
    call.bill = bill.id;
    const ledgerState = await stateOf(bill.id);
    if (ledgerState.problem) return person('Payment state needs reconciliation');
    if (bill.paid || ledgerState.paid) return {result: 'already_paid', for: bill.label};
    return {result: 'found', for: bill.label, say_amount: sayAmount(bill.amount), text_goes_to: bill.phone ? `the phone ending in ${tail(bill.phone)}` : null, email_on_file: Boolean(bill.email)};
  }) : Promise.resolve(person('No call ID'));

  /** Asks Stripe what happened to each link, and writes it down. Stripe is the only one who decides "paid". */
  async function refresh(bill) {
    const state = await stateOf(bill.id);
    for (const link of state.links) {
      if (link.state !== 'open' && link.state !== 'processing') continue;
      const s = await stripe.get(link.session);
      if (s.payment_status === 'paid') {
        link.state = 'paid'; const payment = {session: link.session, amount: s.amount_total};
        if (state.paid || bill.paid) state.problem = 'Possible duplicate payment; manual reconciliation required';
        else if (s.amount_total !== bill.amount || s.currency !== 'usd' || s.metadata?.bill !== bill.id || s.id !== link.session) state.problem = 'The payment does not match the bill';
        else { state.paid = payment; state.notifyPending = payment; }
        await record.add({at: new Date(now()).toISOString(), call: null, step: 'stripe', bill: bill.id, result: state.problem ? 'ask_a_person' : 'paid', amount: s.amount_total, ...(state.problem ? {why: state.problem} : {})});
      } else if (s.status === 'complete') link.state = s.failed ? 'failed' : 'processing';
      else link.state = s.status; // open or expired
    }
    await ledger.save(bill.id, state);
    // A retry after a crash can re-deliver the notification. Downstream must dedupe by session ID.
    if (state.notifyPending && !state.problem) {
      try { await onPaid(bill, state.notifyPending); delete state.notifyPending; await ledger.save(bill.id, state); }
      catch { return {...state, problem: 'Payment confirmed; downstream reconciliation pending'}; }
    }
    return state;
  }
  /** Closes links for an old amount, or links that are about to end. False when one could not be closed. */
  async function closeOld(bill, state, all = false) {
    for (const old of state.links.filter(l => l.state === 'open' && (all || l.amount !== bill.amount))) {
      try { await stripe.expire(old.session); old.state = 'expired'; } catch { return false; }
    }
    await ledger.save(bill.id, state); return true;
  }

  /** Tool 2. Texts or emails a link for the bill found in this call. The amount and the address come from your records. */
  async function sendLink({conversation, by = 'text'}) {
    const id = calls.get(conversation)?.bill;
    if (!id) return {result: 'find_the_bill_first'};
    return oneByOne(`bill:${id}`, async () => {
      const bill = await bills.get(id), state = await refresh(bill), {links} = state;
      if (state.problem) return person(state.problem);
      if (bill.paid || state.paid) return {result: 'already_paid'};
      if (bill.amount > personAbove) return person('Above the limit for the phone');
      if (links.some(l => l.state === 'processing')) return {result: 'processing'};
      if (by !== 'email' && by !== 'text') return person('Unknown delivery channel');
      const email = by === 'email', to = email ? bill.email : bill.phone;
      if (!to) return {result: 'not_sent', why: `No ${email ? 'email' : 'phone number'} on file`};
      state.sent = state.sent.filter(t => now() - t < DAY); if (state.sent.length >= messagesPerDay) return person('Too many messages today');
      let link = links.find(l => l.state === 'open' && l.amount === bill.amount && l.expires - now() > 5 * MINUTE);
      const again = Boolean(link);
      if (!link) {
        if (!await closeOld(bill, state, true)) { const seen = await refresh(bill); return seen.paid ? {result: 'already_paid'} : person('An old link could not be closed'); }
        if (links.filter(l => now() - l.made < DAY).length >= linksPerDay) return person('Too many links today');
        // Written down before Stripe is called. After a lost answer, the same key finds the same link.
        if (state.trying && (state.trying.amount !== bill.amount || state.trying.expires - now() < 31 * MINUTE)) return person('Earlier create attempt needs reconciliation');
        if (!state.trying) state.trying = {key: `${bill.id}:${code()}${code()}`, label: bill.label, amount: bill.amount, expires: now() + linkMinutes * MINUTE};
        await ledger.save(id, state);
        const {key, label, amount, expires} = state.trying, ask = {bill: id, amount, currency: 'usd', label, expiresAt: expires, key};
        let s;
        try { s = await stripe.create(ask); } catch { try { s = await stripe.create(ask); } catch (e) { log('Stripe link creation failed'); return person('The link could not be made'); } }
        if (!s || s.livemode !== false || s.amount_total !== amount || s.currency !== 'usd' || s.metadata?.bill !== id || s.metadata?.attempt !== key || typeof s.id !== 'string' || !/^cs_test_/.test(s.id) || typeof s.url !== 'string' || !/^https:\/\//.test(s.url)) { state.problem='Unexpected checkout session; manual reconciliation required'; await ledger.save(id,state); return person(state.problem); }
        link = {session: s.id, url: s.url, amount, state: 'open', made: now(), expires: s.expires_at * 1000, code: code()};
        links.push(link); delete state.trying; await ledger.save(id, state);
        if (s.status !== 'open' || s.payment_status === 'paid') { const seen = await refresh(bill); return seen.problem ? person(seen.problem) : seen.paid ? {result:'already_paid'} : {result:'processing'}; }
      }
      state.sent.push(now()); await ledger.save(id, state);
      try { await send[email ? 'email' : 'text'](to, `${business}: here is the secure page to pay your bill. ${site}/pay/${link.code}`); }
      catch (e) { log(`Message: ${e.message}`); return {result: 'not_sent', why: 'The message did not go out'}; }
      return {result: again ? 'same_link_sent_again' : 'sent', to: email ? 'the email on file' : `the phone ending in ${tail(to)}`, open_for_minutes: Math.round((link.expires - now()) / MINUTE)};
    });
  }

  /** Tool 3. The only way the agent may learn that a bill is paid. */
  async function checkPayment({conversation}) {
    const id = calls.get(conversation)?.bill;
    if (!id) return {result: 'find_the_bill_first'};
    return oneByOne(`bill:${id}`, async () => {
      const bill = await bills.get(id), state = await refresh(bill);
      if (state.problem) return person(state.problem);
      if (state.paid) return {result: 'paid', say_amount: sayAmount(state.paid.amount)};
      if (bill.paid) return {result: 'already_paid'};
      const last = state.links.at(-1);
      return {result: !last ? 'nothing_sent' : last.state === 'open' ? 'not_paid_yet' : last.state};
    });
  }

  /** Stripe tells you about a payment, also when the call is long over. The event is a hint. The truth is read again. */
  async function onStripeEvent(event) {
    const seen = event.data?.object, id = seen?.metadata?.bill;
    if (!id || !event.type.startsWith('checkout.session.')) return false;
    return oneByOne(`bill:${id}`, async () => {
      const bill = await bills.get(id); if (!bill) return false;
      const state = await stateOf(id);
      // A link that Stripe made while its answer got lost: take it into the ledger now.
      if (!state.links.some(l => l.session === seen.id)) {
        const verified = await stripe.get(seen.id);
        if (!state.trying || verified.metadata?.attempt !== state.trying.key || verified.metadata?.bill !== id || verified.amount_total !== state.trying.amount || verified.currency !== 'usd') {
          state.problem = state.paid || bill.paid ? 'Possible duplicate payment; manual reconciliation required' : 'Unrecognized payment session; manual reconciliation required';
          await ledger.save(id, state); return false;
        }
        state.links.push({session: verified.id, url: verified.url, amount: verified.amount_total, state: 'open', made: now(), expires: (verified.expires_at ?? 0) * 1000, code: code()});
        delete state.trying; await ledger.save(id, state);
      }
      await refresh(bill); return true;
    });
  }

  /** The short address in the message. It leads to Stripe's page while the link is open and the amount is still right. */
  async function openLink(short) {
    const id = await ledger.findCode(short); if (!id) return {state: 'unknown'};
    return oneByOne(`bill:${id}`, async () => {
      const bill = await bills.get(id); let state = await refresh(bill);
      if (state.problem) return {state: 'review'};
      if (bill.paid || state.paid) return {state: 'paid'};
      if (!await closeOld(bill, state)) { state = await refresh(bill); return {state: state.problem ? 'review' : state.paid ? 'paid' : 'expired'}; }
      const link = state.links.find(l => l.code === short);
      return link.state === 'open' ? {state: 'open', url: link.url} : {state: link.state};
    });
  }
  return {findBill: kept('find_bill', findBill), sendLink: kept('send_payment_link', sendLink), checkPayment: kept('check_payment', checkPayment), onStripeEvent, openLink};
}

export const randomCode = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

/** Our own notes about links, in memory. For real use see src/ledger.mjs, or a table in your database. */
export function memoryLedger(all = new Map()) {
  return {get: async id => structuredClone(all.get(id)), save: async (id, state) => { all.set(id, structuredClone(state)); }, findCode: async code => [...all].find(([, s]) => s.links?.some(l => l.code === code))?.[0]};
}
/** Sample bills. Replace this with your invoicing system. `set` is only here for the tests. */
export function memoryBills(list) {
  const all = new Map(list.map(b => [b.id, structuredClone(b)]));
  return {find: async number => structuredClone([...all.values()].find(b => b.number === number)), get: async id => structuredClone(all.get(id)), set: (id, more) => Object.assign(all.get(id), more)};
}
export const SAMPLE_BILLS = [
  {id: 'b1', number: '2207', zip: '10001', amount: 11500, label: 'the boiler repair', phone: '+12125550142', email: 'dana@example.com'},
  {id: 'b2', number: '2208', zip: '10011', amount: 34050, label: 'the new thermostat', phone: '+12125550188', email: ''},
];
