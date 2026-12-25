# Help callers pay a bill with an AI-assisted hosted checkout

A customer calls to pay a bill. The AI finds the bill, texts a secure Stripe page to the phone on file, and says "paid" only when Stripe does. The intended path does not collect card numbers in the call. Unexpected disclosure can still occur. The tools use server-owned bill and contact data; the sample is not a production identity or authorization system.

The pattern can be adapted to voice tools with authenticated server-side tools and webhooks. ElevenLabs is the worked example.

An independent project by Michael Stanat. Not made or approved by Stripe or ElevenLabs. Not legal advice.

## Run it

You need [Node.js](https://nodejs.org) 22.9 or newer. No account, no key.

```bash
npm ci          # install the locked dependencies
npm run demo     # fictional calls using the stand-in
npm test         # 52 tests
npm start        # the server, with a stand-in for Stripe
```

Then, in a second window, do what the phone agent does:

```bash
curl -H "x-tool-secret: try-me" -d '{"conversation":"c1","invoice":"2207","zip":"10001"}' localhost:4242/tools/find_bill
curl -H "x-tool-secret: try-me" -d '{"conversation":"c1"}' localhost:4242/tools/send_payment_link
curl -H "x-tool-secret: try-me" -d '{"conversation":"c1"}' localhost:4242/tools/check_payment
```

## What is inside

| File | What it does | Voice tool |
| --- | --- | --- |
| `src/payments.mjs` | The three tools and illustrative server-side checks | Any |
| `src/ledger.mjs` | Our own notes about open links, kept over a restart | Any |
| `src/record.mjs` | One line per step: who did what, and when | Any |
| `src/leaks.mjs`, `src/after-call.mjs` | Heuristic post-call detection and incident notification; no automatic deletion in the server | Any |
| `src/call.mjs` | The sample call with eight moments | Any |
| `src/fake-stripe.mjs`, `src/real-stripe.mjs` | A stand-in for Stripe, and a Stripe sandbox | Any |
| `src/messages.mjs` | Messaging adapter with simulated delivery in the starter | Any |
| `server.mjs` | The web addresses that your voice tool and Stripe call | Any, after one line |
| `voice/elevenlabs/` | The agent, its instructions, tools and tests, and how to read a finished call | ElevenLabs only |
| `prompts/` | Eight prompts to do this in your own code with an AI coding tool | Any |

**Another voice tool?** Copy `voice/elevenlabs/index.mjs` and implement verified webhook parsing and reviewed incident response for your tool. A provider deletion API is not proof that all copies are removed. Change one import in `server.mjs`. Then give your agent the same three tools and `prompt.md`. The call ID must come from the voice tool itself, never from the AI.

## Use your own bills

Replace `memoryBills` in `server.mjs` with your invoicing system. It needs two functions, `find(number)` and `get(id)`. This code only reads your bills. It calls `onPaid(bill, payment)` after verifying a matching test-mode payment. Delivery of this callback can be retried; a durable production consumer must deduplicate by session identity and reconcile atomically. Set `personAbove` to the largest bill that the phone may handle.

The sample checks fictional bill and ZIP identifiers only. These must not be treated as identity verification for real customers. Use an authenticated portal or a stronger verified channel, and enforce session binding, authorization and risk-appropriate disclosure before returning real bill data.

## Connect a Stripe sandbox

Copy `.env.example` to `.env`. Put in a test-mode key, `PUBLIC_URL` and a long `TOOL_SECRET`, then explicitly run `npm start -- --confirm-sandbox`. Use only fictional bills. This process remains loopback-bound and does not send real text messages. In Stripe, send these events to `PUBLIC_URL/stripe/webhook`: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`. The server does not start without the webhook secret. Live keys are refused on purpose.

## Connect ElevenLabs

```bash
npm run check    # shows the agent, its three tools and its six tests. Sends nothing
npm run setup -- --confirm-create-test-agent  # optional; creates provider objects and may incur charges
```

Then run the six tests in ElevenLabs and talk to the agent in the browser. Give it a phone number last. **Then create a post-call webhook to `PUBLIC_URL/after-call`, and put its secret in `.env`. Without it, nobody looks for card numbers.** The scan warns you on the server's screen. The server alerts only and refuses automatic deletion in this starter; review the provider retention and incident process with an authorized specialist. The provider deletion adapter exists for illustrative unit tests and must not be turned on blindly.

Sound recording is off in this setup and transcripts end after 30 days. If your law asks you to keep proof of consent, keep it elsewhere. A call from the browser has no phone number. If `find_bill` complains about that in a test, take `caller` out of `tools/find_bill.json` for the test.

Do not use this sample for real health, legal trust-account, or other sensitive customer records. Check provider terms, privacy, access and applicable consent for each use. Provider tests and agent creation can incur charges.

## What was run, and what was not

- Reviewed Dec 24, 2026: 52 local tests passed, including the exhaustive scripted simulator, mocked API response validation, signature checks, stale retry protection and a review state for mismatches. The demo ran locally. No actual Stripe, telephony, voice agent or messaging provider request was made.
- **Not run: a real phone call, a real ElevenLabs agent, a real Stripe sandbox and a real text message.** Do that before you rely on it.

## What it does not do

- The ledger is one file and the limits on guessing live in memory. That is enough for one small server. Use a database for more.
- Email is a stand-in until you connect your own service.
- It does not establish the legitimacy of a payment or prevent all fraud. The starter cannot initiate a refund or recurring charge; any suspicious or inconsistent payment requires authorized review.
- It does not notice a card number while someone is speaking. It checks when the call is over. The first digits of a card may stay in a transcript. The AI may not stop a fast speaker in time. The scan can miss a number that the speech software got wrong.
- The fictional invoice and ZIP combination is deliberately weak. It is not adequate authentication for real payment or private bill information. The sample contains no production customer identity verification.
- No refunds, no saved cards, no subscriptions, no outgoing calls, no real SMS, no live keys, and no automatic deletion of recordings. It does not establish PCI compliance or guarantee card data never enters the conversation.

MIT license.
