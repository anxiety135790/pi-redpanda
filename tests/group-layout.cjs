const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');
const os = require('node:os');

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

  const layoutModule = await jiti.import('../src/tidy/tools/group-layout.ts');

  // 1. Test shortenPath
  const home = os.homedir();
  assert.equal(layoutModule.shortenPath(path.join(home, 'projects', 'foo')), '~/projects/foo'.replace(/\//g, path.sep));
  assert.equal(layoutModule.shortenPath('/some/other/path'), '/some/other/path');

  // 2. Test groupAlign min and max bounds
  const { computeGroupAlign, NAME_COLUMN_MIN, NAME_COLUMN_MAX } = layoutModule;
  assert.equal(NAME_COLUMN_MIN, 6);
  assert.equal(NAME_COLUMN_MAX, 14);

  // Short tool name 'sh' should clamp to NAME_COLUMN_MIN (6)
  const align1 = computeGroupAlign([
    { toolName: 'sh', result: { durationMs: 500, isError: false } },
  ]);
  assert.equal(align1.name, 6);
  assert.ok(align1.duration > 0);

  // Very long tool name should clamp to NAME_COLUMN_MAX (14)
  const align2 = computeGroupAlign([
    { toolName: 'extremely_long_mcp_custom_tool_name', result: { durationMs: 1200, isError: false } },
  ]);
  assert.equal(align2.name, 14);

  // 3. Test tickGutter
  const gutter = layoutModule.tickGutter(theme);
  assert.ok(gutter.includes('├─'));

  console.log('PASS: group-layout column alignment, path shortening, and gutter formatting verified');
})().catch(error => { console.error(error); process.exitCode = 1; });
