const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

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

(async () => {
  const config = await jiti.import('../src/starline/config.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'red-panda-config-'));
  const file = path.join(dir, 'starline.json');

  // copyFriendly is a saved user choice, not a hardcoded false.
  config.saveUiFeaturesPatch({ copyFriendly: true }, file);
  assert.equal(config.loadConfig(file).features.copyFriendly, true);
  config.saveUiFeaturesPatch({ copyFriendly: false }, file);
  assert.equal(config.loadConfig(file).features.copyFriendly, false);

  // rainbow persists next to the other features.
  config.saveUiFeaturesPatch({ rainbow: true }, file);
  assert.equal(config.loadConfig(file).features.rainbow, true);
  config.saveUiFeaturesPatch({ rainbow: false }, file);
  assert.equal(config.loadConfig(file).features.rainbow, false);

  // path depth is stored as `depth` and clamped to 0..5.
  config.savePathDisplayPatch({ mode: 'full', depth: 3 }, file);
  const saved = config.loadConfig(file).pathDisplay;
  assert.equal(saved.mode, 'full');
  assert.equal(saved.depth, 3);

  config.savePathDisplayPatch({ depth: 9 }, file);
  assert.equal(config.loadConfig(file).pathDisplay.depth, 5);

  // An unknown feature key is ignored rather than written.
  config.saveUiFeaturesPatch({ nope: true }, file);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal('nope' in (raw.features ?? {}), false);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('PASS: feature, rainbow and path-depth config round-trip');
})().catch(error => { console.error(error); process.exitCode = 1; });
