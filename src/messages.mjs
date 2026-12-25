// How the link reaches the customer. With no Twilio details, messages are printed and nothing is sent.
export function createMessages({sid, token, from, print = console.log, fetch = globalThis.fetch} = {}) {
  const text = sid && token && from
    ? async (to, body) => {
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {method: 'POST', headers: {authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`}, body: new URLSearchParams({To: to, From: from, Body: body}), signal: AbortSignal.timeout(8000)});
      if (!r.ok) throw new Error(`Twilio answered ${r.status}`);
    }
    : async (to, body) => print(`[text to ...${to.slice(-2)}] ${body}`);
  return {text, email: async (to, body) => { if (sid) throw new Error('Connect your email service in src/messages.mjs'); print(`[email] ${body}`); }};
}
