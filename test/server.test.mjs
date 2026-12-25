import test from 'node:test'; import assert from 'node:assert/strict'; import {createHmac} from 'node:crypto'; import {readFile, readdir} from 'node:fs/promises'; import {createRequire} from 'node:module';
import {createApp} from '../server.mjs'; import {createFakeStripe} from '../src/fake-stripe.mjs'; import {createPayments, memoryBills, SAMPLE_BILLS} from '../src/payments.mjs';
import {createRealStripe} from '../src/real-stripe.mjs'; import {createMessages} from '../src/messages.mjs'; import {buildAgent, loadFiles} from '../voice/elevenlabs/setup.mjs'; import * as voice from '../voice/elevenlabs/index.mjs';

async function open(t, more = {}) {
  const texts = [], logs = [], alerts = [], gone = [], stripe = createFakeStripe(), payments = createPayments({stripe, bills: memoryBills(SAMPLE_BILLS), publicUrl: 'https://pay.example', send: {text: async (to, body) => texts.push(body), email: async () => {}}});
  const app = createApp({payments, toolSecret: 'secret', stripeEvent: () => { throw new Error('bad'); }, voiceSecret: 'wh', remove: async id => gone.push(id), alert: async w => alerts.push(w), log: x => logs.push(x), ...more});
  await new Promise(r => app.listen(0, '127.0.0.1', r)); t.after(() => app.close()); const at = `http://127.0.0.1:${app.address().port}`;
  const post = (path, body, headers = {'x-tool-secret': 'secret'}) => fetch(at + path, {method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body)});
  return {at, post, texts, logs, alerts, gone, stripe, payments};
}
const sign = (raw, t = Math.floor(Date.now() / 1000)) => ({'elevenlabs-signature': `t=${t},v0=${createHmac('sha256', 'wh').update(`${t}.${raw}`).digest('hex')}`});

test('the tools need the secret', async t => { const s = await open(t); assert.equal((await s.post('/tools/find_bill', {}, {})).status, 401); assert.equal((await s.post('/tools/find_bill', {}, {'x-tool-secret': 'nope'})).status, 401); assert.equal((await s.post('/tools/toString', {})).status, 404); assert.throws(() => createApp({payments: s.payments})); });
test('find, send, open and check over http', async t => {
  const s = await open(t), call = {conversation: 'c'}; assert.equal((await (await s.post('/tools/find_bill', {...call, invoice: '2207', zip: '10001'})).json()).result, 'found'); assert.equal((await (await s.post('/tools/send_payment_link', call)).json()).result, 'sent');
  const go = await fetch(s.at + new URL(s.texts[0].match(/https:\S+/)[0]).pathname, {redirect: 'manual'}); assert.equal(go.status, 303); assert.match(go.headers.get('location'), /^https:\/\/checkout\.example/); assert.equal((await (await s.post('/tools/check_payment', call)).json()).result, 'not_paid_yet'); assert.equal((await fetch(`${s.at}/pay/none`)).status, 404);
});
test('a card number that reaches the server is refused and not logged', async t => { const s = await open(t), r = await (await s.post('/tools/find_bill', {conversation: 'c', invoice: '4242 4242 4242 4242', zip: '1'})).json(); assert.equal(r.result, 'card_number_refused'); assert.doesNotMatch(s.logs.join(), /4242/); assert.equal((await (await s.post('/tools/find_bill', {conversation: '42424242-4242-4242-8242-424242424242', invoice: '2207', zip: '10001'})).json()).result, 'found'); });
test('broken input gets a safe answer', async t => { const s = await open(t), r = await s.post('/tools/find_bill', '{'); assert.equal(r.status, 400); assert.equal((await r.json()).result, 'ask_a_person'); assert.equal((await s.post('/stripe/webhook', '{}')).status, 400); });
test('a finished call is read only with a real signature', async t => {
  const s = await open(t), raw = JSON.stringify({type: 'post_call_transcription', data: {conversation_id: 'c9', transcript: [{role: 'user', message: '4242 4242 4242 4242'}]}});
  assert.equal((await s.post('/after-call', raw, {'elevenlabs-signature': 't=1,v0=00'})).status, 401); assert.equal((await s.post('/after-call', raw, sign(raw, 1000))).status, 401); assert.equal(s.gone.length, 0);
  assert.equal((await s.post('/after-call', raw, sign(raw))).status, 200); assert.deepEqual(s.gone, ['c9']); assert.equal(s.alerts.length, 1);
});
test('our signature check agrees with the ElevenLabs package', async () => { const {ElevenLabsClient} = await import('@elevenlabs/elevenlabs-js'), raw = '{"type":"x"}', h = sign(raw); assert.deepEqual(await new ElevenLabsClient({apiKey: 'x'}).webhooks.constructEvent(raw, h['elevenlabs-signature'], 'wh'), {type: 'x'}); assert.ok(voice.isGenuine(raw, h, 'wh')); assert.ok(!voice.isGenuine(raw, h, 'other')); });
test('Stripe events need Stripe’s signature, and live keys are refused', async () => {
  const {default: Stripe} = await import('stripe'), s = createRealStripe({key: 'sk_test_x', webhookSecret: 'whsec_x', publicUrl: 'https://a.example'}), raw = JSON.stringify({id: 'evt', object: 'event', livemode: false, type: 'checkout.session.completed', data: {object: {id: 'cs'}}});
  const good = Stripe.webhooks.generateTestHeaderString({payload: raw, secret: 'whsec_x'}); assert.equal(s.event(raw, good).type, 'checkout.session.completed'); assert.throws(() => s.event(raw, 'nope')); assert.throws(() => createRealStripe({key: 'sk_live_x'})); assert.throws(() => createRealStripe({}));
});
test('a failed bank payment is seen without an event', async () => {
  const s = createRealStripe({key: 'sk_test_x', webhookSecret: 'w', publicUrl: 'https://a.example', options: {httpClient: (await import('stripe')).default.createFetchHttpClient(async () => new Response(JSON.stringify({id: 'cs', object: 'checkout.session', livemode: false, status: 'complete', payment_status: 'unpaid', payment_intent: {status: 'requires_payment_method'}}), {headers: {'content-type': 'application/json'}}))}}); assert.equal((await s.get('cs')).failed, true);
});
test('Twilio gets the right request, and a failure is reported', async () => {
  let seen; const m = createMessages({sid: 'AC1', token: 't', from: '+1', fetch: async (u, o) => { seen = {u, body: String(o.body)}; return {ok: true}; }}); await m.text('+12', 'hi'); assert.match(seen.u, /AC1\/Messages/); assert.equal(seen.body, 'To=%2B12&From=%2B1&Body=hi');
  await assert.rejects(createMessages({sid: 'a', token: 'b', from: 'c', fetch: async () => ({ok: false, status: 400})}).text('1', 'x'));
});
test('the agent files fit what the ElevenLabs package expects', async () => {
  const require = createRequire(import.meta.url), root = require.resolve('@elevenlabs/elevenlabs-js').replace(/index\.js$/, ''); require('@elevenlabs/elevenlabs-js');
  const S = require(`${root}serialization/index.js`), strict = {unrecognizedObjectKeys: 'fail', allowUnrecognizedUnionMembers: false, allowUnrecognizedEnumValues: false};
  const ok = async (schema, value, name) => { const r = await schema.parse(value, strict); assert.ok(r.ok, `${name}: ${JSON.stringify(r.errors)}`); };
  for (const person of ['+12125550142', undefined]) { const made = buildAgent(await loadFiles(), {publicUrl: 'https://pay.example.com', business: 'My "Shop"', person});
    for (const [n, x] of Object.entries(made.tools)) await ok(S.ToolRequestModel, x, n); for (const [n, x] of Object.entries(made.tests)) await ok(S.conversationalAi.TestsCreateRequestBody, x, n); await ok(S.conversationalAi.BodyCreateAgentV1ConvaiAgentsCreatePost, made.agent, 'agent'); assert.doesNotMatch(JSON.stringify(made.agent), /\{\{|FILLED/); }
  await assert.rejects(async () => buildAgent(await loadFiles(), {publicUrl: 'http://x', business: 'x'}));
});
test('no tool has a field for an amount, a phone number, an email or a customer', async () => {
  const {tools} = await loadFiles(); assert.equal(Object.keys(tools).length, 3);
  for (const {tool_config: c} of Object.values(tools)) { const p = c.api_schema.request_body_schema.properties; for (const k of Object.keys(p)) assert.ok(['conversation', 'caller', 'invoice', 'zip', 'by'].includes(k), k); assert.equal(p.conversation.dynamic_variable, 'system__conversation_id'); assert.equal(p.conversation.description, undefined); if (p.caller) assert.deepEqual(p.caller, {type: 'string', dynamic_variable: 'system__caller_id'}); }
});
test('only voice/ and server.mjs know the voice tool', async () => { for (const f of await readdir(new URL('../src/', import.meta.url))) assert.doesNotMatch(await readFile(new URL(`../src/${f}`, import.meta.url), 'utf8'), /elevenlabs/i, f); });

test('unexpected tool fields and malformed conversation IDs are denied without logs',async t=>{
 const s=await open(t);const a=await s.post('/tools/find_bill',{conversation:'bad id',invoice:'2207',zip:'10001'});assert.equal(a.status,400);
 const b=await s.post('/tools/find_bill',{conversation:'c',invoice:'2207',zip:'10001',extra:'irrelevant-sensitive-field'});assert.equal(b.status,400);assert.doesNotMatch(s.logs.join(),/irrelevant-sensitive-field/);
});
