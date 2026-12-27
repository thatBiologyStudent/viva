// Offline stand-in for vibe-acp, after Giverny's server/mock-acp.js. Asks for a permission first
// (which must be refused), then streams a grade: every key point whose first word is in the answer is a hit.
import readline from 'node:readline';
import fs from 'node:fs';
const out = (o) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n');
const log = (l) => process.env.MOCK_LOG && fs.appendFileSync(process.env.MOCK_LOG, l + '\n');
const waiting = new Map();
const LEVELS = { small: ['low', 'high'], large: ['low', 'medium'] };
const configOptions = (model) => [
  { id: 'model', type: 'select', currentValue: model, options: Object.entries(LEVELS).map(([value, thinking_levels]) => ({ value, name: `Mock ${value}`, _meta: { thinking_levels } })) },
  { id: 'thinking', type: 'select', currentValue: 'low', options: LEVELS[model].map((value) => ({ value, name: value })) },
];
let n = 0;
console.log('starting up, not JSON');
readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  const { id, method, params, result } = JSON.parse(line);
  if (!method) return waiting.get(id)?.(result);
  log(method);
  if (method === 'initialize') return out({ id, result: { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { delete: {} } } } });
  if (method === 'session/new') return out({ id, result: { sessionId: `s${++n}`, configOptions: configOptions('small') } });
  if (method === 'session/set_config_option') {
    log(`${params.configId}=${params.value}`);
    return out({ id, result: { configOptions: configOptions(params.configId === 'model' ? params.value : 'large') } });
  }
  if (method === 'session/delete') return out({ id, result: {} });
  if (method !== 'session/prompt') return out({ id, error: { code: -32601, message: 'no' } });
  if (process.env.MOCK_FAIL) return out({ id, error: { code: -32000, message: process.env.MOCK_FAIL } });
  const answer = await new Promise((r) => (waiting.set('p1', r), out({ id: 'p1', method: 'session/request_permission', params: { sessionId: params.sessionId } })));
  log(`permission:${answer.outcome.outcome}`);
  const text = params.prompt[0].text;
  const points = [...text.split('KEY POINTS')[1].split('STUDENT')[0].matchAll(/^\d+\. (\S+)/gm)].map((m) => m[1].toLowerCase());
  const given = text.split(/^ANSWER-\w+$/m)[1].toLowerCase();
  const reply = 'Here is the grade:\n```json\n' + JSON.stringify({ marks: points.map((p) => (given.includes(p) ? 'hit' : 'miss')), feedback: 'Mock feedback {ok}.' }) + '\n```';
  for (const piece of reply.match(/.{1,9}/gs)) out({ method: 'session/update', params: { sessionId: params.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: piece } } } });
  out({ id, result: { stopReason: 'end_turn' } });
});
