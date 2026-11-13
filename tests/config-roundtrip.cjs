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

  // Missing file returns defaults safely
  const missing = path.join(dir, 'does-not-exist.json');
  const missingConfig = config.loadConfig(missing);
  assert.ok(missingConfig && missingConfig.pill);
  assert.equal(missingConfig.features.statusLine, true);

  // Corrupt file falls back to defaults for loadConfig, but throws for mutate
  const corrupt = path.join(dir, 'corrupt.json');
  fs.writeFileSync(corrupt, '{ bad json', 'utf8');
  const corruptConfig = config.loadConfig(corrupt);
  assert.ok(corruptConfig && corruptConfig.pill);
  assert.throws(() => config.saveUiFeaturesPatch({ editor: false }, corrupt));

  // Legacy fixedEditor settings migration
  const legacyFile = path.join(dir, 'legacy.json');
  fs.writeFileSync(legacyFile, JSON.stringify({ fixedEditor: { enabled: true, mouseScroll: false } }), 'utf8');
  const migrated = config.loadConfig(legacyFile);
  assert.equal(migrated.mouse.enabled, true);
  assert.equal(migrated.mouse.wheelRouting, false);

  // Round-trip other patches
  config.saveColorSourcesPatch({ starship: 'terminal' }, file);
  assert.equal(config.loadConfig(file).colorSources.starship, 'terminal');

  config.saveIconsModePatch('nerd', file);
  assert.equal(config.loadConfig(file).icons.mode, 'nerd');

  config.saveContextStylePatch('gauge', file);
  assert.equal(config.loadConfig(file).contextStyle, 'gauge');

  config.saveContextThresholdsPatch({ warning: 85 }, file);
  assert.equal(config.loadConfig(file).contextThresholds.warning, 85);

  config.savePillSegmentsPatch(['model', 'git'], file);
  assert.deepEqual(config.loadConfig(file).pill.segments, ['model', 'git']);

  config.saveGitBranchPatch({ maxLength: 15 }, file);
  assert.equal(config.loadConfig(file).git.branch.maxLength, 15);

  config.saveExtensionStatusPlacement('customExt', 'right', file);
  assert.equal(config.getExtensionStatusPlacement(config.loadConfig(file), 'customExt'), 'right');

  config.saveExtensionStatusColorMode('customExt', 'themed', file);
  assert.equal(config.getExtensionStatusColorMode(config.loadConfig(file), 'customExt'), 'themed');

  config.saveMousePatch({ enabled: true, copyNotice: true }, file);
  const mouseConfig = config.loadConfig(file).mouse;
  assert.equal(mouseConfig.enabled, true);
  assert.equal(mouseConfig.copyNotice, true);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('PASS: feature, rainbow and path-depth config round-trip');
})().catch(error => { console.error(error); process.exitCode = 1; });
