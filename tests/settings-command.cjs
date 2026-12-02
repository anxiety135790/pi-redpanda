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
  const theme = {
    appearance: 'dark',
    fg: (_color, text) => text,
    bold: text => text,
    bg: (_color, text) => text,
  };
  globalThis[Symbol.for('@earendil-works/pi-coding-agent:theme')] = theme;

  const configModule = await jiti.import('../src/starline/config.ts');
  const initialConfig = configModule.mergeConfig({});

  // 1. Test argument parsing & completions
  const argsModule = await jiti.import('../src/starline/settings-args.ts');
  assert.equal(typeof argsModule.parseDirectFeatureCommand, 'function');
  assert.equal(typeof argsModule.parseMouseCommand, 'function');
  assert.equal(typeof argsModule.argumentCompletions, 'function');

  const cmdEditor = argsModule.parseDirectFeatureCommand('editor enable', initialConfig);
  assert.deepEqual(cmdEditor, { feature: 'editor', enabled: true });

  const cmdRainbowToggle = argsModule.parseDirectFeatureCommand('rainbow toggle', initialConfig);
  assert.deepEqual(cmdRainbowToggle, { feature: 'rainbow', enabled: true });

  const cmdMouseOff = argsModule.parseMouseCommand('mouse disable', initialConfig);
  assert.deepEqual(cmdMouseOff, { enabled: false });

  const completions = argsModule.argumentCompletions('ed');
  assert.ok(completions && completions.length > 0);
  assert.ok(completions.some(c => c.value === 'editor enable'));

  // 2. Test items builder
  const itemsModule = await jiti.import('../src/starline/settings-items.ts');
  assert.equal(typeof itemsModule.buildItems, 'function');

  const activeStatuses = new Map([['test-ext', 'Active']]);
  const coloringItems = itemsModule.buildItems('coloring', initialConfig, activeStatuses);
  assert.ok(coloringItems.some(i => i.id === 'starship'));

  const featureItems = itemsModule.buildItems('features', initialConfig, activeStatuses);
  assert.ok(featureItems.some(i => i.id === 'rainbow'));
  assert.ok(featureItems.some(i => i.id === 'copyFriendly'));

  const layoutItems = itemsModule.buildItems('layout', initialConfig, activeStatuses);
  assert.ok(layoutItems.some(i => i.id === 'pathDepth'));

  const pillItems = itemsModule.buildItems('pills', initialConfig, activeStatuses);
  assert.ok(pillItems.length > 0);

  const extItems = itemsModule.buildItems('extensionSegments', initialConfig, activeStatuses);
  assert.ok(extItems.some(i => i.id.includes('test-ext')));

  // 3. Test settings command registration and instance opener
  const settingsCmdModule = await jiti.import('../src/starline/settings-command.ts');
  const commands = new Map();
  const fakePi = {
    registerCommand: (name, opts) => commands.set(name, opts),
  };

  let opened = false;
  const fakeDeps = {
    sessionLifecycle: {},
    getConfig: () => initialConfig,
    setColorSources: () => {},
    setUiFeatures: () => ({ applied: true }),
    setIconMode: () => {},
    setContextStyle: () => {},
    setPathDisplay: () => {},
    setGitBranch: () => {},
    setPillSegments: () => {},
    getActiveExtensionStatuses: () => activeStatuses,
    setExtensionStatusPlacement: () => {},
    setExtensionStatusColorMode: () => {},
    setMouseConfig: () => {},
    requestRender: () => {},
  };

  const controller = settingsCmdModule.registerStarlineSettingsCommand(fakePi, fakeDeps);
  assert.ok(commands.has('starline'), 'starline command must be registered');
  assert.ok(controller && typeof controller.openSettings === 'function', 'controller must export openSettings');

  // Test opening settings through custom UI
  let menuLines;
  const fakeCtx = {
    hasUI: true,
    ui: {
      theme,
      notify: () => {},
      custom: async (component) => {
        opened = true;
        // Verify component render doesn't crash
        const lines = component({ requestRender: () => {} }, theme, {}, () => {});
        assert.ok(lines && typeof lines.render === 'function');
        const renderedLines = lines.render(80);
        assert.ok(Array.isArray(renderedLines));
        assert.ok(renderedLines.length > 0);
        menuLines = renderedLines;
      },
    },
  };

  await controller.openSettings(fakeCtx);
  assert.equal(opened, true, 'openSettings must invoke ctx.ui.custom');
  assert.ok(
    menuLines.some(line => line.includes('to switch sections')),
    "the rendered menu must carry Pi's section keys",
  );

  // 4. The section keys ride on Pi's own key hint, whatever keys it printed.
  // Pi 1.6 builds that line from keybindings (`enter/space to change · escape to
  // cancel`); matching one literal wording made the section hint disappear.
  assert.equal(typeof itemsModule.withSectionFooter, 'function');
  const piHint = '  type to search · enter/space to change · escape to cancel';
  const withFooter = itemsModule.withSectionFooter([piHint]);
  assert.ok(
    withFooter[0].includes('tab/shift+tab to switch sections'),
    `section keys must join pi's hint: ${JSON.stringify(withFooter[0])}`,
  );
  assert.ok(
    withFooter[0].includes('enter/space to change') && withFooter[0].includes('escape to cancel'),
    "Pi's own keys must stay as Pi printed them",
  );
  assert.equal(withFooter[0].includes('Enter/Space'), false, 'no literal Pi 1.5 wording');
  const untouched = itemsModule.withSectionFooter(['  no key hint here']);
  assert.deepEqual(untouched, ['  no key hint here'], 'a line without the joint stays untouched');

  console.log('PASS: settings-command args, items, and menu instance separated cleanly');
})().catch(error => { console.error(error); process.exitCode = 1; });
