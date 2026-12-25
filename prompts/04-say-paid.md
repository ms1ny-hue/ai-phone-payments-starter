Build the third tool: check_payment. It is the only way our phone agent may learn that a bill is paid.

Rules:
- Read the Checkout Session from Stripe. "paid" means payment_status is "paid", and the amount and the bill both fit. Anything else has its own word: not_paid_yet, processing, expired, failed.
- Two payments for one bill, or a wrong amount, answer "ask_a_person".
- Also handle Stripe's webhook, because people often pay after they hang up. Check the signature. Treat the event as a hint and read the session again. Handle checkout.session.completed, async_payment_succeeded and async_payment_failed. The same event may arrive twice, or never. A slow bank payment that failed must be seen without the event too.

Show me every sentence in our agent's instructions and in our code that says "paid", "went through" or "all set", and connect each one to this answer. Write tests.
