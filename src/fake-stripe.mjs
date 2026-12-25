// A small stand-in for Stripe Checkout, so that everything runs with no account and no key.
// It has the parts that matter here: one payment per link, links that expire, and labels that make a retry safe.
export function createFakeStripe({now = () => Date.now()} = {}) {
  const sessions = new Map(), keys = new Map(), listeners = [];
  let n = 0, loseNext = 0;
  const lost = () => Object.assign(new Error('The connection dropped. The answer never arrived.'), {type: 'StripeConnectionError'});
  const view = s => { if (s.status === 'open' && now() >= s.expires_at * 1000) s.status = 'expired'; return structuredClone(s); };
  const find = id => sessions.get(id) ?? (() => { throw new Error(`No such checkout session: ${id}`); })();
  const tell = (type, s) => { for (const f of listeners) f({type, data: {object: view(s)}}); };
  return {
    async create({bill, amount, currency = 'usd', label, expiresAt, key}) {
      const same = JSON.stringify([bill, amount, currency, label, expiresAt]);
      if (key && keys.has(key)) {
        const old = keys.get(key);
        if (old.same !== same) throw new Error('This idempotency key was used with other details');
        if (loseNext > 0) { loseNext--; throw lost(); }
        return view(find(old.id));
      }
      const minutes = (expiresAt - now()) / 60000;
      if (minutes < 30 || minutes > 1440) throw new Error('expires_at must be 30 minutes to 24 hours from now');
      const id = `cs_test_${String(++n).padStart(4, '0')}`;
      sessions.set(id, {id, url: `https://checkout.example/${id}`, status: 'open', payment_status: 'unpaid', amount_total: amount, currency, metadata: {bill, ...(key ? {attempt:key} : {})}, livemode:false, expires_at: Math.floor(expiresAt / 1000)});
      if (key) keys.set(key, {id, same});
      if (loseNext > 0) { loseNext--; throw lost(); }
      return view(find(id));
    },
    async get(id) { return view(find(id)); },
    async expire(id) { const s = find(id); view(s); if (s.status !== 'open') throw new Error('Only open sessions can be expired'); s.status = 'expired'; tell('checkout.session.expired', s); return view(s); },
    on(f) { listeners.push(f); },
    // What the customer does on Stripe's page. Not part of Stripe's API.
    pay(id, {slow = false} = {}) {
      const s = find(id); view(s);
      if (s.status !== 'open') throw new Error('This link is no longer open');
      s.status = 'complete'; s.payment_status = slow ? 'unpaid' : 'paid'; tell('checkout.session.completed', s);
    },
    settle(id, ok = true) { const s = find(id); if (ok) s.payment_status = 'paid'; else s.failed = true; tell(ok ? 'checkout.session.async_payment_succeeded' : 'checkout.session.async_payment_failed', s); },
    loseAnswers(count = 1) { loseNext = count; },
    all: () => [...sessions.values()].map(view),
    received: () => [...sessions.values()].filter(s => s.payment_status === 'paid').reduce((sum, s) => sum + s.amount_total, 0),
  };
}
