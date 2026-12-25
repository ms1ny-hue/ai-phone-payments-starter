// Puts the agent, its three tools and its six tests into your ElevenLabs account.
// "npm run check" only shows what would be made. "npm run setup" makes it.
import {readFile, readdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const here = f => new URL(f, import.meta.url), json = async f => JSON.parse(await readFile(here(f), 'utf8'));
const all = async dir => Object.fromEntries(await Promise.all((await readdir(here(dir))).filter(f => f.endsWith('.json')).sort().map(async f => [f.slice(0, -5), await json(dir + f)])));
const HTTPS = /^https:\/\/[^\s/]+\.[^\s/]+$/;

export const loadFiles = async () => ({tools: await all('tools/'), tests: await all('tests/'), agent: await json('agent.json'), prompt: (await readFile(here('prompt.md'), 'utf8')).trim()});

/** Fills in your address, your business and the number of a person. Every id is a placeholder until ElevenLabs gives the real one. */
export function buildAgent({tools, tests, agent, prompt}, {publicUrl, business, person, secretId = 'SECRET_ID', toolIds = {}}) {
  if (!HTTPS.test(publicUrl ?? '')) throw new Error('PUBLIC_URL must be an https address without a path, for example https://pay.yourshop.com');
  if (person && !/^\+\d{8,15}$/.test(person)) throw new Error('PERSON_PHONE must look like +12125550142');
  const fill = x => JSON.parse(JSON.stringify(x).replaceAll('PUBLIC_URL', publicUrl).replaceAll('"SECRET_ID"', JSON.stringify(secretId)).replace(/"TOOL:(\w+)"/g, (_, n) => JSON.stringify(toolIds[n] ?? `TOOL:${n}`)));
  const a = structuredClone(agent), c = a.conversation_config.agent;
  c.first_message = c.first_message.replaceAll('{{business}}', business); delete c.dynamic_variables;
  c.prompt.prompt = prompt.replaceAll('{{business}}', business);
  c.prompt.tool_ids = Object.keys(tools).map(n => toolIds[n] ?? `TOOL:${n}`);
  c.prompt.built_in_tools.end_call = {type: 'system', name: 'end_call', description: '', params: {system_tool_type: 'end_call'}};
  if (person) c.prompt.built_in_tools.transfer_to_number = {type: 'system', name: 'transfer_to_number', description: '', params: {system_tool_type: 'transfer_to_number', transfers: [{transfer_destination: {type: 'phone', phone_number: person}, transfer_type: 'conference', condition: 'A tool answers ask_a_person or fails twice, or the caller asks for a person or is upset.'}]}};
  else c.prompt.prompt += '\n- There is no person to transfer to right now. Say that a colleague will call back, and end the call.';
  return {tools: fill(tools), tests: fill(tests), agent: a};
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const env = process.env, files = await loadFiles(), create = process.argv.includes('--create');
  const about = {publicUrl: env.PUBLIC_URL?.replace(/\/$/, '') || (create ? '' : 'https://pay.example.com'), business: env.BUSINESS_NAME || 'Harbor Heating', person: env.PERSON_PHONE};
  if (!create) { console.log(JSON.stringify(buildAgent(files, about), null, 2)); console.log('\nNothing was sent. Review the configuration before opting into agent creation.'); process.exit(); }
  if (!process.argv.includes('--confirm-create-test-agent')) throw new Error('Review the offline configuration first. Explicit opt-in: npm run setup -- --confirm-create-test-agent. This may incur provider charges.');
  if (!env.ELEVENLABS_API_KEY || !(env.TOOL_SECRET?.length >= 24)) throw new Error('Fill in ELEVENLABS_API_KEY and a TOOL_SECRET of at least 24 characters in .env first');
  buildAgent(files, about); // stops here if something is not filled in
  const post = async (path, body) => {
    const r = await fetch(`https://api.elevenlabs.io/v1/convai/${path}`, {method: 'POST', headers: {'xi-api-key': env.ELEVENLABS_API_KEY, 'content-type': 'application/json'}, body: JSON.stringify(body)});
    if (!r.ok) throw new Error(`${path}: ElevenLabs answered ${r.status}`);
    return r.json();
  };
  const secretId = (await post('secrets', {type: 'new', name: `phone_payments_tool_secret_${Date.now()}`, value: env.TOOL_SECRET})).secret_id, toolIds = {};
  for (const [name, tool] of Object.entries(buildAgent(files, {...about, secretId}).tools)) { toolIds[name] = (await post('tools', tool)).id; console.log(`Tool ${name}: ${toolIds[name]}`); }
  const made = buildAgent(files, {...about, secretId, toolIds}), testIds = [];
  for (const [name, test] of Object.entries(made.tests)) { testIds.push((await post('agent-testing/create', test)).id); console.log(`Test ${name}`); }
  made.agent.platform_settings.testing = {attached_tests: testIds.map(test_id => ({test_id}))};
  const {agent_id} = await post('agents/create', made.agent);
  console.log(`\nAgent: ${agent_id}\nNext, in ElevenLabs: open the agent, run its tests, and talk to it in the browser before you give it a phone number.`);
}
