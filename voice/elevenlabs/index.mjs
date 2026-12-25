// Everything the server needs to know about ElevenLabs. For another voice tool, write a file with the same three functions.
import {createHmac, timingSafeEqual} from 'node:crypto';

/** Is this really from ElevenLabs? It signs with "t=<seconds>,v0=<hmac of t.body>". */
export function isGenuine(rawBody, headers, secret, now = Date.now()) {
  const parts = Object.fromEntries(String(headers['elevenlabs-signature'] ?? '').split(',').map(x => x.trim().split('='))), t = Number(parts.t);
  if (!secret || !t || Math.abs(now / 1000 - t) > 1800) return false;
  const want = Buffer.from(createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex')), got = Buffer.from(parts.v0 ?? '');
  return want.length === got.length && timingSafeEqual(want, got);
}
/** Turns their message about a finished call into {id, turns: [{role, text}]}. Null means: not a transcript. */
export function readCall(event) {
  if (event.type !== 'post_call_transcription') return null;
  const {conversation_id: id, transcript = []} = event.data;
  return {id, turns: transcript.flatMap(t => [{role: t.role, text: t.message ?? ''}, ...(t.tool_calls ?? []).map(c => ({role: 'tool', text: c.params_as_json ?? ''}))])};
}
/** Deletes a call there, transcript and sound. */
export const deleteCall = (key, fetch = globalThis.fetch) => async id => {
  const r = await fetch(`https://api.elevenlabs.io/v1/convai/conversations/${encodeURIComponent(id)}`, {method: 'DELETE', headers: {'xi-api-key': key}});
  if (!r.ok) throw new Error(`ElevenLabs answered ${r.status}`);
};
