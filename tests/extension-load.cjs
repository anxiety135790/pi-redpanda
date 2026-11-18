const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');

// Run with PI_TEST_MODULES pointing at the installed Pi node_modules directory.
const root = process.env.PI_TEST_MODULES;
assert.ok(root, 'Set PI_TEST_MODULES to Pi node_modules');
const requirePi = createRequire(path.join(root, 'package.json'));
const { createJiti } = requirePi('jiti');
const jiti = createJiti(__filename, {
  alias: Object.fromEntries(['pi-coding-agent', 'pi-tui'].map(name => [
    `@earendil-works/${name}`, path.join(root, '@earendil-works', name, 'dist/index.js'),
  ])),
});

async function main() {
  globalThis[Symbol.for('@earendil-works/pi-coding-agent:theme')] = {
    appearance: 'dark',
    fg: (_color, text) => text,
    bold: text => text,
    bg: (_color, text) => text,
  };

  const init = (await jiti.import('../src/index.ts')).default;
  assert.equal(typeof init, 'function', 'extension default export must be a function');

  const commands = [];
  const events = new Map();
  const failures = [];
  const originalError = console.error;
  console.error = (...args) => { failures.push(args.join(' ')); };

  const fakePi = {
    on: (name, handler) => { events.set(name, handler); },
    registerCommand: (name) => { commands.push(name); },
    registerToolRenderer: () => {},
    events: { on() {}, off() {}, emit() {} },
  };

  try {
    init(fakePi);
  } finally {
    console.error = originalError;
  }

  for (const name of ['rainbow', 'redpanda', 'status', 'starline', 'tidy', 'resilience', 'skill-catalog', 'evidence', 'theme-check']) {
    assert.ok(commands.includes(name), `missing command: /${name} (got ${commands.join(', ')})`);
  }
  assert.ok(events.has('session_start'), 'session_start must be connected');
  assert.ok(events.has('before_agent_start'), 'tool guidance must be injected before each agent run');
  const promptGuidelines = [];
  events.get('before_agent_start')({ systemPromptOptions: { promptGuidelines } });
  assert.equal(promptGuidelines.length, 7, 'tool discovery and cindy guidance must be added');
  assert.ok(promptGuidelines.some(rule => rule.includes('limit: 1')));
  assert.ok(promptGuidelines.some(rule => rule.includes('mcp__filesystem')));
  assert.ok(promptGuidelines.some(rule => rule.includes('NOT_RUN')));
  assert.ok(promptGuidelines.some(rule => rule.includes('skill-catalog.jsonl')));
  events.get('before_agent_start')({ systemPromptOptions: { promptGuidelines } });
  assert.equal(promptGuidelines.length, 7, 'guidance injection must be idempotent');
  events.get('before_agent_start')({});
  assert.equal(failures.length, 0, `extension logged init failures: ${failures.join(' | ')}`);

  console.log(`PASS: extension loads and registers ${commands.length} commands`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
