Build the second tool: send_payment_link. Its only fields are the call ID and "text" or "email". The bill comes from the call, and the amount, the phone and the email come from our own records.

Rules:
- One open Stripe Checkout link per bill. If one is open for the same amount, send that one again.
- If the amount changed, expire the old link first. If Stripe says that the old one was just paid, stop and answer "already_paid".
- If the amount changes while a link is out, the old link must stop working, also when nobody calls again.
- Links last one hour. At most four new ones per bill per day, and six messages.
- Never write to our invoicing system from here, except to say that a bill was paid. Keep links in a table of their own.
- Write down the attempt before you call Stripe, and use a random idempotency key that you stored with the attempt. After a lost connection or a restart, the retry must find the same link.
- Two calls about one bill at the same moment must not make two links. Use a lock in the database.
- Bills above a limit that I set go to a person.
- Start the text with our business name. Use a short address on our own domain that forwards to Stripe while the link is open. After payment it says "This bill is paid".

Write tests for each rule, with a stand-in for Stripe that can lose an answer.
