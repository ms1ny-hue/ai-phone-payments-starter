// The small server between your voice tool and Stripe. With no .env it uses the stand-ins, so you can try it right away.
import {createServer} from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createPayments, memoryBills, SAMPLE_BILLS} from './src/payments.mjs';
import {createFakeStripe} from './src/fake-stripe.mjs';
import {createMessages} from './src/messages.mjs';
import {afterCall} from './src/after-call.mjs';
import {fileLedger} from './src/ledger.mjs';
import {fileRecord, memoryRecord} from './src/record.mjs';
import {findCard} from './src/leaks.mjs';
import * as voice from './voice/elevenlabs/index.mjs'; // the only line to change for another voice tool

const equal = (a, b) => { const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b ?? '')); return x.length === y.length && timingSafeEqual(x, y); };
const PAGE = {paid: 'This bill is paid. Thank you.', processing: 'Your payment is on its way. There is nothing left to do.', expired: 'This link has ended. Please call us for a new one.', failed: 'The payment did not go through. Please call us.', unknown: 'We do not know this link.', review:'Payment status needs review. Contact the business before trying again.'};
const read = async req => { let size = 0; const parts = []; for await (const c of req) { size += c.length; if (size > 2e6) throw Object.assign(new Error('Too large'), {status: 413}); parts.push(c); } return Buffer.concat(parts).toString('utf8'); };

export function createApp({payments, toolSecret, stripeEvent, voiceSecret, remove, alert = console.warn, log = console.log}) {
  if (!toolSecret) throw new Error('Set TOOL_SECRET. Without it anyone could call the tools.');
  const tools = {find_bill: payments.findBill, send_payment_link: payments.sendLink, check_payment: payments.checkPayment};
  return createServer(async (req, res) => {
    const json = (status, body) => { res.writeHead(status, {'content-type': 'application/json', 'cache-control': 'no-store'}).end(JSON.stringify(body)); };
    try {
      const {pathname} = new URL(req.url, 'http://localhost');
      const tool = pathname.startsWith('/tools/') && Object.hasOwn(tools, pathname.slice(7)) ? pathname.slice(7) : null;
      if (req.method === 'POST' && tool) {
        if (!equal(req.headers['x-tool-secret'], toolSecret)) return json(401, {error: 'Not allowed'});
        const ask = JSON.parse(await read(req) || '{}');
        // If a card number ever gets this far, it goes no further. It is not logged either.
        if ([ask.invoice, ask.zip].some(x => findCard(String(x ?? '')))) return json(200, {result: 'card_number_refused', say: 'Please do not tell me a card number.'});
        if (!ask || typeof ask !== 'object' || Array.isArray(ask) || typeof ask.conversation !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(ask.conversation)) return json(400,{result:'ask_a_person',why:'Invalid conversation reference'});
        const allowed = tool==='find_bill' ? ['conversation','caller','invoice','zip'] : tool==='send_payment_link' ? ['conversation','by'] : ['conversation'];
        if (Object.keys(ask).some(k=>!allowed.includes(k))) return json(400,{result:'ask_a_person',why:'Unexpected tool fields'});
        const answer = await tools[tool](ask);
        log(`${tool}: ${answer.result}`); return json(200, answer);
      }
      if (req.method === 'POST' && pathname === '/stripe/webhook') {
        let event; try { event = stripeEvent(await read(req), req.headers['stripe-signature']); } catch { return json(400, {error: 'Bad signature'}); }
        await payments.onStripeEvent(event); return json(200, {received: true});
      }
      if (req.method === 'POST' && pathname === '/after-call') {
        const raw = await read(req);
        if (!voice.isGenuine(raw, req.headers, voiceSecret)) return json(401, {error: 'Bad signature'});
        const call = voice.readCall(JSON.parse(raw)); if (call) await afterCall(call, {remove, alert}); return json(200, {received: true});
      }
      if (req.method === 'GET' && (pathname.startsWith('/pay/') || pathname === '/thanks')) {
        const to = pathname === '/thanks' ? {state: 'processing'} : await payments.openLink(pathname.slice(5));
        if (to.state === 'open') return res.writeHead(303, {location: to.url, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer'}).end();
        return res.writeHead(to.state === 'unknown' ? 404 : 200, {'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store'}).end(PAGE[to.state] ?? PAGE.unknown);
      }
      json(404, {error: 'Not found'});
    } catch (e) { log('Request failed'); if (!res.headersSent) json(e.status ?? (e instanceof SyntaxError ? 400 : 500), {result: 'ask_a_person', why: 'Something went wrong'}); }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const env = process.env, port = Number(env.PORT || 4242), publicUrl = env.PUBLIC_URL?.replace(/\/+$/, '') || `http://localhost:${port}`;
  const real = Boolean(env.STRIPE_SECRET_KEY);
  if (real && !process.argv.includes('--confirm-sandbox')) throw new Error('Explicit sandbox opt-in required: npm start -- --confirm-sandbox');
  if (real && !(env.TOOL_SECRET?.length >= 24)) throw new Error('Set long TOOL_SECRET for the sandbox');
  if (env.TWILIO_ACCOUNT_SID || env.TWILIO_AUTH_TOKEN || env.TWILIO_FROM || env.DELETE_LEAKED_CALLS === 'true') throw new Error('This starter does not send real messages or automatically delete recordings. Use simulated delivery and a reviewed incident response.');
  if (real && !env.STRIPE_WEBHOOK_SECRET) throw new Error('Set STRIPE_WEBHOOK_SECRET. Without it you miss every payment that is made after the call.');
  const stripe = real ? (await import('./src/real-stripe.mjs')).createRealStripe({key: env.STRIPE_SECRET_KEY, publicUrl, webhookSecret: env.STRIPE_WEBHOOK_SECRET}) : createFakeStripe();
  const payments = createPayments({stripe, bills: memoryBills(SAMPLE_BILLS), send: createMessages(), publicUrl, business: env.BUSINESS_NAME || 'Harbor Heating', ledger: real ? fileLedger(env.LEDGER_FILE || 'ledger.json') : undefined, record: real ? fileRecord(env.RECORD_FILE || 'record.jsonl') : memoryRecord(), log: console.warn});
  const toolSecret = env.TOOL_SECRET || (real ? '' : 'try-me');
  createApp({payments, toolSecret, stripeEvent: stripe.event ?? (() => { throw new Error('No Stripe connected'); }), voiceSecret: env.ELEVENLABS_WEBHOOK_SECRET, remove: null})
    .listen(port, '127.0.0.1', () => console.log(`Listening on ${publicUrl} with ${real ? 'your Stripe sandbox' : 'a stand-in for Stripe. Tool secret: try-me'}`));
}
