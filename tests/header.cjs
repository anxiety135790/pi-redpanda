const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// The header reads config (for the rainbow flag) and git state: keep both off
// the real agent dir.
const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), 'red-panda-header-'));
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
  const { visibleWidth } = await jiti.import('@earendil-works/pi-tui');
  const { installHeader } = await jiti.import('../src/branding/header.ts');
  const { syncRainbowMode } = await jiti.import('../src/starline/rainbow-state.ts');

  const theme = {
    appearance: 'dark',
    fg: (_color, text) => text,
    bold: text => text,
  };
  globalThis[Symbol.for('@earendil-works/pi-coding-agent:theme')] = theme;

  let factory;
  installHeader({ mode: 'tui', ui: { setHeader: (next) => { factory = next; } } });
  assert.equal(typeof factory, 'function', 'installHeader must install a factory');

  const component = factory({}, theme);
  for (const width of [40, 80, 120]) {
    const lines = component.render(width);
    for (const line of lines) {
      assert.ok(
        visibleWidth(line) <= width,
        `header line exceeds ${width} cells: ${JSON.stringify(line)}`,
      );
    }
  }

  const stripAnsi = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');
  const plain = component.render(80).join('\n');
  assert.ok(stripAnsi(plain).includes('Red Panda Forest'), 'plain header names the forest theme');

  syncRainbowMode(true);
  const rainbow = component.render(80).join('\n');
  assert.notEqual(rainbow, plain, 'the rainbow mode must invalidate the header cache');
  assert.ok(
    stripAnsi(rainbow).includes('Red Panda Rainbow Forest'),
    'rainbow header names the rainbow theme',
  );

  // The same inputs must serve the cache: no new array identity.
  const again = component.render(80);
  assert.equal(again, component.render(80), 'unchanged inputs reuse the cached lines');

  fs.rmSync(agentDir, { recursive: true, force: true });
  console.log('PASS: header truncates to width and refreshes for the rainbow mode');
})().catch(error => { console.error(error); process.exitCode = 1; });
