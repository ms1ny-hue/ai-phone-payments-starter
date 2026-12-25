// Runs when a call has ended, with any voice tool. Looks for card numbers in the transcript and removes the call if it finds one.
import {scanCall} from './leaks.mjs';

/** call: {id, turns: [{role, text}]}. remove(id) deletes the call at the voice tool. alert(words) tells a person. */
export async function afterCall({id, turns}, {remove, alert}) {
  const hits = scanCall(turns);
  if (!hits.length) return {hits};
  // Only a number that fits a card company's rules is deleted. A "maybe" is for a person, because a deleted call is gone.
  const sure = hits.some(h => h.kind === 'card'); let removed = false;
  if (remove && sure) try { await remove(id); removed = true; } catch { /* a person has to do it */ }
  await alert(`${sure ? 'A card number' : 'What may be a card number'} was spoken in call ${id}. ${removed ? 'The call was deleted at your voice tool. Check your own copies.' : sure ? 'Delete the call at your voice tool, and every copy.' : 'Please listen, and delete the call if it is one.'}`);
  return {hits, removed};
}
