// Who did what, and when. One line per step, never a card number, never the words of the caller.
import {appendFileSync} from 'node:fs';
export const memoryRecord = (lines = []) => ({add: line => { lines.push(line); }, lines});
export const fileRecord = path => ({add: line => appendFileSync(path, `${JSON.stringify(line)}\n`)});
