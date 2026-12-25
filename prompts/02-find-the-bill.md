Build the first tool for our phone agent: find_bill. It takes what the caller says, an invoice number and one more detail that is printed on the bill, plus the call ID.

Rules:
- The call ID comes from the voice tool's own system value, never from the AI.
- Until both details fit, answer only "no_match". Never say which one was wrong, and never confirm that somebody is a customer.
- Three wrong tries end it for that call, and six in a day for that phone number. Also set a limit per hour for all callers together, and a limit on how many different bills one caller may open. After that, answer "ask_a_person". Do not lock the bill itself after a few tries, or a stranger could lock out the customer.
- A bill with no second detail on file must open for nobody.
- Handle one request at a time per call, so that fifty guesses at once count as fifty.
- When both fit, remember the bill for this call on our server. Answer with what the bill is for, the amount in words with its digits ("one hundred fifteen dollars. That is one, one, five"), and the last two digits of the phone on file. No address, no full number.

Do not use the caller's phone number as proof. It can be faked. Use it only to slow down guessing. Write tests for each rule.
