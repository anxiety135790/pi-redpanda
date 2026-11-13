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
  const events = [];
  const failures = [];
  const originalError = console.error;
  console.error = (...args) => { failures.push(args.join(' ')); };

  const fakePi = {
    on: (name) => { events.push(name); },
    registerCommand: (name) => { commands.push(name); },
    registerToolRenderer: () => {},
    events: { on() {}, off() {}, emit() {} },
  };

  try {
    init(fakePi);
  } finally {
    console.error = originalError;
  }

  for (const name of ['rainbow', 'redpanda', 'status', 'starline', 'tidy']) {
    assert.ok(commands.includes(name), `missing command: /${name} (got ${commands.join(', ')})`);
  }
  assert.ok(events.includes('session_start'), 'session_start must be connected');
  assert.equal(failures.length, 0, `extension logged init failures: ${failures.join(' | ')}`);

  console.log(`PASS: extension loads and registers ${commands.length} commands`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
