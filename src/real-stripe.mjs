// The same four actions as the stand-in, on a real Stripe sandbox. Live keys are refused on purpose.
import Stripe from 'stripe';
export function createRealStripe({key, publicUrl, webhookSecret, options = {}}) {
  if (!/^(sk|rk)_test_/.test(key ?? '')) throw new Error('Use a sandbox key (it starts with sk_test_ or rk_test_). Live keys are refused here.');
  // Short, because a caller is waiting and the voice tool gives up after 20 seconds.
  const stripe = new Stripe(key, {maxNetworkRetries: 0, timeout: 5000, ...options});
  const sandbox = object => { if (object.livemode !== false) throw new Error('Unverified sandbox response refused'); return object; };
  return {
    create: async ({bill, amount, currency = 'usd', label, expiresAt, key: idempotencyKey}) => sandbox(await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{quantity: 1, price_data: {currency, unit_amount: amount, product_data: {name: label}}}],
      expires_at: Math.floor(expiresAt / 1000),
      metadata: {bill, attempt:idempotencyKey}, payment_intent_data: {metadata: {bill}},
      success_url: `${publicUrl}/thanks`,
    }, {idempotencyKey})),
    async get(id) {
      const s = sandbox(await stripe.checkout.sessions.retrieve(id, {expand: ['payment_intent']}));
      // A slow bank payment that did not work: the page is complete, and the payment wants another card or account.
      return {...s, failed: s.status === 'complete' && s.payment_status !== 'paid' && ['requires_payment_method', 'canceled'].includes(s.payment_intent?.status)};
    },
    expire: async id => sandbox(await stripe.checkout.sessions.expire(id)),
    /** Throws when the event was not signed by Stripe. */
    event: (rawBody, signature) => sandbox(stripe.webhooks.constructEvent(rawBody, signature, webhookSecret)),
  };
}
