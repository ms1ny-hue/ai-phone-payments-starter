# For AI coding tools

- Sandbox only. Never add support for live Stripe keys here.
- `npm test` must pass. `npm run demo` must run with no keys and no packages, so keep `src/` free of package imports, except `src/real-stripe.mjs`.
- `src/` must not know which voice tool is used. Everything about one voice tool lives in its folder in `voice/`.
- Never add a tool field for an amount, a currency, a customer, a phone number or an email address.
- "Paid" comes from Stripe's record of the payment. Never from the caller, the transcript or the model.
- Never log what a caller said, a phone number or a card number.
- Amounts are whole cents everywhere.
- Never weaken a test to make a change pass. Test data is made up.
