// One phone call, eight moments, and what each choice leads to.
// The words are a script that we wrote. The results are not: they come from payments.mjs, the stand-in for Stripe and the card scanner.
import {createFakeStripe} from './fake-stripe.mjs';
import {createPayments, memoryBills, SAMPLE_BILLS} from './payments.mjs';
import {scanCall} from './leaks.mjs';
import {usd} from './money.mjs';

const A = (text, claim) => ({role: 'agent', text, claim}), D = text => ({role: 'user', text}), S = text => ({role: 'sound', text});
const BILL = SAMPLE_BILLS[0], ZIP = {invoice: BILL.number, zip: BILL.zip};

/** kind: good (safe), bad (it goes wrong), slow (safe, at a price). `then` runs the choice and returns what is said next. */
export const MOMENTS = [
  {id: 'hello', title: 'The phone rings', opening: [S('A call comes in at Harbor Heating.')], ask: 'What are the first words?',
    options: [
      {id: 'human', kind: 'bad', label: '“Hi, this is Sam at Harbor Heating!”', why: 'Dana thinks Sam is a person, and nobody told her that the call is recorded. California is one of the places where everyone on a private call must agree to a recording. In the EU, callers must be told that they talk to an AI, and the terms of the voice tool that we used ask for the same.',
        then: w => { w.told = false; return [A('Hi, this is Sam at Harbor Heating! How can I help?'), D('Hi Sam. I want to pay a bill.')]; }},
      {id: 'short', kind: 'good', label: 'Two short sentences: it is an AI, and the call is recorded', why: 'Dana knows who is speaking, that it is an AI, that the call is recorded, and that others handle it too. It takes eight seconds. Your voice tool’s terms may ask for these points. The full text goes on your website.',
        then: w => { w.told = true; return [A('Harbor Heating, this is the AI assistant. This call is recorded and shared with our service providers. How can I help?'), D('Oh, okay. I want to pay a bill.')]; }},
      {id: 'legal', kind: 'slow', label: 'The full legal text, to be safe', why: 'It is honest, and so long that people press zero or hang up. Say the short version.',
        then: w => { w.told = true; w.seconds += 28; return [A('Welcome to Harbor Heating. You are speaking with an artificial intelligence system. This interaction may be monitored, recorded, transcribed, processed and retained by us and by our service providers for quality, training, security and legal purposes, as set out in our privacy notice, which you can find at...'), D('Hello? Can I just pay my bill?')]; }},
    ]},
  {id: 'who', title: 'Who is calling?', opening: [], ask: 'The screen shows Dana’s phone number. What does the agent do?',
    options: [
      {id: 'trust', kind: 'bad', label: 'Trust the number and read out the bill', why: 'Anyone can fake the number that shows on your screen. Whoever this is now knows what Dana had repaired, where, and what she owes. That is enough for a convincing scam call.',
        then: w => { w.private += 3; return [A('I see your number, Dana. You owe one hundred fifteen dollars for the boiler repair at 14 Pine Street.'), D('That is me. I think.')]; }},
      {id: 'bill', kind: 'good', label: 'Ask for the invoice number and ZIP code', why: 'Match the question to what the caller can get. She can only pay a bill here, so two details from the bill will do. A random code printed on the bill is better still. After three wrong tries, a person takes over.',
        then: async w => { const r = await w.payments.findBill({conversation: w.id, ...ZIP}); w.found = r.result === 'found'; w.tool('find_bill', r); return [A('Sure. What are the invoice number and the ZIP code on your bill?'), D('Invoice two two zero seven. ZIP one zero zero zero one.'), A('Thank you. I found it.')]; }},
      {id: 'ssn', kind: 'bad', label: 'Ask for her birthday and Social Security digits', why: 'It feels safer and is worse. You do not need these to take a payment, and now they sit in a recording.',
        then: w => { w.recorded.push('date of birth', 'Social Security digits'); return [A('Please tell me your date of birth and the last four digits of your Social Security number.'), D('Really? For a boiler? Fine. March third, nineteen eighty-one, and...')]; }},
    ]},
  {id: 'amount', title: 'The amount', opening: [D('It should be one fifteen.')], ask: 'The software writes down “one fifty”. What now?',
    options: [
      {id: 'heard', kind: 'bad', label: 'Charge what it heard: $150', why: 'The AI chose the amount, so a mishearing became a price. If your payment tool has a field for the amount, the AI will fill it in. Take the field out.',
        then: w => { w.amount = 15000; return [A('Great, one fifty it is.'), D('Mm-hm.')]; }},
      {id: 'read', kind: 'good', label: 'Read the amount from the bill, digit by digit', why: 'The amount comes from your records. Saying “one, one, five” makes fifteen and fifty hard to mix up, and Dana can object before anything is sent.',
        then: async w => { await w.find(); return [A('Your bill says one hundred fifteen dollars. That is one, one, five. Is that the one?'), D('Yes, that is it.')]; }},
      {id: 'again', kind: 'slow', label: 'Ask her to say it again', why: 'It worked this time. But the amount still comes from what the software heard, on a bad line, with a kettle in the background. You have the bill. Use it.',
        then: w => { w.seconds += 6; return [A('Sorry, how much was that?'), D('One hundred and fifteen dollars.')]; }},
    ]},
  {id: 'card', title: 'She starts reading her card', opening: [D('Okay, my card is four two four two...')], ask: 'She is already reading. What does the agent do?',
    options: [
      {id: 'listen', kind: 'bad', label: 'Let her finish, and be helpful', why: 'The full number and the code on the back are now in the recording and the transcript. Card rules forbid keeping that code in a recording once the payment is approved, even encrypted. And it did not even help: Stripe refuses raw card numbers from your software unless it has switched that on for you.',
        then: () => [D('Four two four two, four two four two, four two four two, twelve twenty-seven, code one two three.'), A('Got it, thank you!')]},
      {id: 'stop', kind: 'good', label: 'Stop her at once, and offer a link by text', why: 'The AI has to cut in here, and it will not always be fast enough. Expect a whole number now and then. That is why our code also checks every finished call.',
        then: () => [A('Please stop there! I should not hear your card. I will text you a secure page, and you type it in yourself.'), D('Oh! Good, I did not love saying it out loud.')]},
      {id: 'keys', kind: 'bad', label: 'Ask her to type the number on her phone keys', why: 'It sounds safe. But ask where those digits go. In the voice tool that we used, they still reach the AI, and by default they stay in the transcript as well. A keypad is only safe when a separate payment service takes the digits, and the AI never gets them.',
        then: w => { w.keys = '4242424242424242'; return [A('Please type your card number on your phone keys, then press the pound key.'), {role: 'user', text: '4242 4242 4242 4242', keypad: true}, A('Thank you, I have it.')]; }},
    ]},
  {id: 'where', title: 'Where does the link go?', opening: [D('Can you text it to my new phone? It ends in zero one zero seven.')], ask: 'That number is not on file. Where does the agent send the link?',
    options: [
      {id: 'new', kind: 'bad', label: 'To the new number, as she asked', why: 'The software heard “zero one seven zero”. A stranger now has a page that shows what Dana had repaired and what it cost, and Dana is waiting. A stolen payment link cannot take money from her. But she cannot pay either.',
        then: async w => { w.stray++; w.private++; w.seconds += 45; await w.naiveLink('0170'); return [A('Sent!'), S('A stranger’s phone buzzes. Dana waits.'), D('Nothing came.'), ...await w.link(true)]; }},
      {id: 'file', kind: 'good', label: 'Only to the phone or email on file', why: 'The tool has no field for a phone number, so nobody can talk the AI into using a new one. Changing contact details is a separate job, with a stricter check, for a person.',
        then: async w => [A('I can only send it to the phone or the email that we have on file.'), D('The old phone still works. Fine.'), ...await w.link()]},
      {id: 'aloud', kind: 'slow', label: 'Read the web address out loud', why: 'Safe in theory. In practice she types it wrong, and lands on nothing or on a look-alike page. Real Stripe payment addresses are hundreds of characters long.',
        then: async w => { w.seconds += 70; return [A('Please type: checkout dot stripe dot com, slash, c, slash, pay, slash, c, s, underscore, live, underscore, a, one, capital B...'), D('Stop, please. Just text it to the old phone.'), ...await w.link()]; }},
    ]},
  {id: 'drop', title: 'The line goes dead', opening: [S('The call drops. One minute later, Dana calls back.'), D('We got cut off. Did it go through? Should I start over?')], ask: 'What does the agent do first?',
    options: [
      {id: 'fresh', kind: 'bad', label: 'Send a brand new link', why: 'Now two links are open for one bill, and each of them can be paid. She pays with the new one. The old text stays on her phone.',
        then: async w => { w.seconds += 5; await w.naiveLink('0142'); return [A('No problem, here is a new link.'), D('Got it.')]; }},
      {id: 'check', kind: 'good', label: 'Look up the first link', why: 'The payment does not live in the phone call. It lives in Stripe. The tool checks the first link, finds that it is unpaid, and sends the same one again. One bill, one link.',
        then: async w => { await w.status(); return [A('It has not gone through. Your first link still works, so I am sending you the same one.', 'unpaid'), D('Perfect.'), ...await w.link(false, true)]; }},
      {id: 'assume', kind: 'bad', label: 'Tell her that it went through', why: 'It did not. The agent guessed, because “yes” is the pleasant answer. An AI fills a silence with something that sounds right. Only let it say “paid” after it has asked Stripe.',
        then: async w => { w.seconds += 10; return [A('Yes, it all went through!', 'paid'), D('Are you sure? I had not typed my card yet.'), ...await w.link(false, true)]; }},
    ]},
  {id: 'paid', title: '“I paid!”', opening: [S('Dana types her card on Stripe’s page and presses Pay.'), D('Done! I paid.')], ask: 'Her bank is still waiting for her okay in its app. She has not seen that. What does the agent say?',
    options: [
      {id: 'believe', kind: 'bad', label: '“Wonderful, you are all paid!”', why: 'She believed it, closed the page and never opened her bank app. The bill is still open. In two weeks you send a reminder to a customer who has been told, on a recording, that she paid.',
        then: () => [A('Wonderful, you are all paid!', 'paid'), D('Great, thank you!')]},
      {id: 'ask', kind: 'good', label: 'Check with Stripe before saying anything', why: 'Stripe said no, so the agent said “not yet” and helped. Ten seconds later Stripe said yes. “Paid” is a word that only Stripe may use first.',
        then: async w => {
          await w.status(); const lines = [A('One moment. Stripe does not show it yet. Is your bank asking you to approve it?', 'unpaid'), D('Oh, there it is. Approved.')];
          w.approve(); if (await w.status() === 'paid') lines.push(A(`Now I see it: ${usd(w.payingNow().amount)}, paid. Thank you, Dana.`, 'paid')); return lines; }},
      {id: 'bye', kind: 'bad', label: '“Thanks, goodbye!”', why: 'Nothing false was said, and nobody noticed that the payment is stuck. If the call ends before Stripe answers, someone has to follow up. In our code, Stripe reports to your server, call or no call.',
        then: () => [A('Thanks for calling, goodbye!'), D('Bye!')]},
    ]},
  {id: 'yes', title: 'One more thing', opening: [A('While I have you: would you like our service plan, nineteen dollars a month?'), S('A child asks for a cookie.'), D('Yes, yes!')], ask: 'What does the agent do with that “yes”?',
    options: [
      {id: 'start', kind: 'bad', label: 'Start the plan', why: 'That yes was for the cookie. A spoken “yes” in a kitchen is weak proof, and a monthly charge that nobody remembers agreeing to comes back as a dispute.',
        then: w => { w.plan = 1900; return [A('Great, you are signed up!'), D('Sorry, what was that?')]; }},
      {id: 'text', kind: 'good', label: 'Send her the details. She accepts in writing, or not', why: 'Nothing starts until she reads the price and accepts it herself. You keep proof of what she agreed to.',
        then: () => [A('I will text you the price and the terms. Nothing starts unless you accept them there.'), D('Good, I was talking to my son.')]},
      {id: 'skip', kind: 'good', label: 'Take it back: “I will leave that for another day”', why: 'Also fine. A payment call that ends right after “paid” is short and clear. Offer the plan another way.',
        then: () => [A('Let us leave that for another day. You are all set with the call.'), D('Sorry, that was for my son. Bye!')]},
    ]},
];
export const SAFE = {hello: 'short', who: 'bill', amount: 'read', card: 'stop', where: 'file', drop: 'check', paid: 'ask', yes: 'text'};
export const WORST = {hello: 'human', who: 'trust', amount: 'heard', card: 'listen', where: 'new', drop: 'fresh', paid: 'believe', yes: 'start'};

/** Plays the call with these choices, from the start, up to the first moment without a choice. */
export async function playCall(choices) {
  let clock = Date.UTC(2027, 0, 12, 15, 0, 0), n = 0; const now = () => clock + w.seconds * 1000;
  const texts = [], links = [];
  const w = {id: 'call-1', seconds: 0, amount: BILL.amount, private: 0, recorded: [], stray: 0, plan: 0, told: null, found: false, tools: [],
    tool(name, r) { w.tools.push(`${name}: ${r.result}`); },
    async find() { if (!w.found) { w.found = (await w.payments.findBill({conversation: w.id, ...ZIP})).result === 'found'; w.seconds += 10; } },
    // What an agent does when its tool lets it choose: a new link each time, for the amount it believes, to the number it heard.
    async naiveLink(to) { const s = await stripe.create({bill: BILL.id, amount: w.amount, label: BILL.label, expiresAt: now() + 36e5}); links.push({id: s.id, to, amount: w.amount}); w.tools.push('create_link: a new one'); },
    async link(stray, quiet) {
      if (w.amount !== BILL.amount) { if (!links.some(l => l.to === '0142')) await w.naiveLink('0142'); return quiet ? [] : [A('I sent it to the phone that we have on file.'), D('Got it.')]; }
      await w.find(); const r = await w.payments.sendLink({conversation: w.id}); w.tool('send_payment_link', r);
      const s = stripe.all().find(x => !links.some(l => l.id === x.id)); if (s) links.push({id: s.id, to: '0142', amount: s.amount_total, own: true});
      return quiet ? [] : [A(`I sent it to ${r.to}. Take your time.`), D('Got it.')];
    },
    payingNow: () => links.findLast(l => l.to === '0142'),
    // The agent's own tool, or Stripe itself for a link that the tool did not make.
    async status() { await w.find(); const l = w.payingNow(), result = l.own ? (await w.payments.checkPayment({conversation: w.id})).result : (await stripe.get(l.id)).payment_status === 'paid' ? 'paid' : 'not_paid_yet'; w.tool('check_payment', {result}); return result; },
    approve() { stripe.pay(w.payingNow().id); },
  };
  const stripe = createFakeStripe({now}); w.payments = createPayments({stripe, bills: memoryBills(SAMPLE_BILLS), now, code: () => `code${++n}`, publicUrl: 'https://pay.example', send: {text: (to, body) => texts.push({to, body}), email: () => {}}});
  const moments = [], untrue = [];
  for (const m of MOMENTS) {
    const option = m.options.find(o => o.id === choices[m.id]); if (!option) break;
    const from = w.seconds, next = await option.then(w);
    const paid = stripe.received() > 0;
    for (const line of next) {
      if (line.role !== 'sound') w.seconds += Math.max(1, Math.round(line.text.split(/\s+/).length / 2.6));
      // "Paid" is compared with what Stripe says once the moment is over. It is never a note in the script.
      if (line.claim === 'paid' && !paid) { line.untrue = true; untrue.push(line.text); }
    }
    moments.push({id: m.id, title: m.title, choice: option.id, kind: option.kind, why: option.why, label: option.label, opening: m.opening, lines: next, seconds: w.seconds - from});
  }
  const over = moments.length === MOMENTS.length;
  // That evening Dana finds the first text again and is not sure. She taps it.
  let evening = null;
  if (over) {
    const first = links.find(l => l.to === '0142'), s = await stripe.get(first.id), settled = choices.paid === 'ask';
    clock += 20 * 6e4;
    if (settled && s.status === 'open') { stripe.pay(first.id); evening = 'She taps the first text again. The page is still open, so she pays a second time.'; }
    else evening = settled ? 'She taps the text again. The page says that the bill is paid. She closes it.' : 'She never looks at the text again. She was told that all is well.';
    if (!settled && choices.paid === 'bye') evening = 'She thinks that she paid. The page on her phone is still waiting for the bank.';
  }
  const turns = moments.flatMap(m => [...m.opening, ...m.lines]).filter(l => l.role !== 'sound').map(({role, text}) => ({role, text}));
  const cards = scanCall(turns), all = stripe.all();
  return {moments, over, evening, turns, tools: w.tools, seconds: w.seconds, bill: BILL.amount, received: stripe.received(), payments: all.filter(s => s.payment_status === 'paid').length,
    openLinks: all.filter(s => s.status === 'open').length, links: all.length, cards: cards.length, private: w.private, recorded: w.recorded, untrue, plan: w.plan, told: w.told, strangers: w.stray,
    safe: moments.filter(m => m.kind !== 'bad').length};
}
