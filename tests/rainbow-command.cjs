const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Point every config read/write at a throwaway agent dir before loading the
// extension: this command persists to starline.json.
const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), 'red-panda-agent-'));
process.env.PI_CODING_AGENT_DIR = agentDir;

const root = process.env.PI_TEST_MODULES;
assert.ok(root, 'Set PI_TEST_MODULES to Pi node_modules');
const requirePi = createRequire(path.join(root, 'package.json'));
const { createJiti } = requirePi('jiti');
const jiti = createJiti(__filename, {
  alias: Object.fromEntries(['pi-coding-agent', 'pi-tui'].map(name => [
    `@earendil-works/${name}`, path.join(root, '@earendil-works', name, 'dist/index.js'),
  ])),
});

(async () => {
  const theme = {
    appearance: 'dark',
    fg: (_color, text) => text,
    bold: text => text,
    bg: (_color, text) => text,
  };
  globalThis[Symbol.for('@earendil-works/pi-coding-agent:theme')] = theme;

  const init = (await jiti.import('../src/index.ts')).default;
  const { isRainbowMode } = await jiti.import('../src/starline/rainbow-state.ts');

  const commands = new Map();
  console.error = () => {};
  init({
    on() {},
    registerCommand: (name, options) => commands.set(name, options),
    registerToolRenderer() {},
    events: { on() {}, off() {}, emit() {} },
  });

  const notes = [];
  const ctx = {
    hasUI: true,
    ui: {
      theme,
      notify: (msg, kind) => notes.push({ msg, kind }),
      // Opening the settings menu is a no-op here; the handler must not toggle
      // the mode just because it was asked to show the menu.
      custom: async () => undefined,
    },
  };

  const rainbow = commands.get('rainbow');
  assert.ok(rainbow, '/rainbow must be registered');

  await rainbow.handler('', ctx);
  assert.equal(isRainbowMode(), false, 'no argument must not change the mode');
  assert.equal(notes.length, 0, 'opening the menu must not post a toggle notice');

  await rainbow.handler('on', ctx);
  assert.equal(isRainbowMode(), true);
  await rainbow.handler('on', ctx);
  assert.equal(isRainbowMode(), true, 'on is idempotent');

  await rainbow.handler('off', ctx);
  assert.equal(isRainbowMode(), false);
  await rainbow.handler('off', ctx);
  assert.equal(isRainbowMode(), false, 'off is idempotent');

  const before = notes.length;
  await rainbow.handler('nonsense', ctx);
  assert.equal(isRainbowMode(), false, 'unknown argument leaves the mode alone');
  assert.equal(notes.at(-1).kind, 'warning');

  await rainbow.handler('toggle', ctx);
  assert.equal(isRainbowMode(), true);

  const saved = JSON.parse(fs.readFileSync(path.join(agentDir, 'starline.json'), 'utf8'));
  assert.equal(saved.features.rainbow, true, 'the mode is persisted to starline.json');

  fs.rmSync(agentDir, { recursive: true, force: true });
  console.log('PASS: /rainbow on|off|toggle is idempotent and persisted; no argument only opens settings');
})().catch(error => { console.error(error); process.exitCode = 1; });
