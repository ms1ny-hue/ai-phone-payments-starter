// Our notes about links, in one file, so that a restart does not open a second link. Enough for one small server. Use a database for more.
import {existsSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {memoryLedger} from './payments.mjs';
export function fileLedger(path) {
  const all = new Map(existsSync(path) ? Object.entries(JSON.parse(readFileSync(path, 'utf8'))) : []), inner = memoryLedger(all);
  return {...inner, async save(id, state) { await inner.save(id, state); writeFileSync(`${path}.new`, JSON.stringify(Object.fromEntries(all)), {mode: 0o600}); renameSync(`${path}.new`, path); }};
}
