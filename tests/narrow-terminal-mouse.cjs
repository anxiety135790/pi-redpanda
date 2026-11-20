const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');

const root = process.env.PI_TEST_MODULES;
assert.ok(root, 'Set PI_TEST_MODULES to Pi node_modules');
const requirePi = createRequire(path.join(root, 'package.json'));
const { createJiti } = requirePi('jiti');
const { visibleWidth } = requirePi('@earendil-works/pi-tui');
const jiti = createJiti(__filename, {
  alias: Object.fromEntries(['pi-coding-agent', 'pi-tui'].map(name => [
    `@earendil-works/${name}`, path.join(root, '@earendil-works', name, 'dist/index.js'),
  ])),
});

async function main() {
  const theme = {
    appearance: 'dark',
    fg: (_color, text) => text,
    bold: text => text,
    bg: (_color, text) => text,
  };
  globalThis[Symbol.for('@earendil-works/pi-coding-agent:theme')] = theme;

  const { probeCapabilities, enabledFeatures, disabledFeatureWarning } = await jiti.import(
    '../src/starline/mouse/capabilities.ts',
  );
  const wi = await jiti.import('../src/starline/working-indicator.ts');
  const configModule = await jiti.import('../src/starline/config.ts');
  const { renderPillBar } = await jiti.import('../src/starline/pill.ts');
  const config = configModule.mergeConfig({});

  // 1. Mouse features install only when every capability they use is patchable.
  const allMethods = [
    'handleViewportInput',
    'routeWheel',
    'handleSelectionMouseEvent',
    'copyActiveSelectionToClipboard',
    'getCopyOnSelect',
    'getActiveSelectionText',
    'getSelectionBounds',
    'flash',
    'hasOverlay',
    'requestRender',
  ];
  const makePrototype = names => {
    const prototype = {};
    for (const name of names) {
      Object.defineProperty(prototype, name, { value: () => undefined, writable: true, configurable: true });
    }
    return prototype;
  };
  const fullPrototype = makePrototype(allMethods);
  const available = probeCapabilities(fullPrototype);
  assert.equal(available.size, allMethods.length);
  const allEnabled = enabledFeatures(available);
  assert.equal(allEnabled.size, 4);
  assert.equal(disabledFeatureWarning(allEnabled), null);

  const reducedPrototype = makePrototype(allMethods.filter(name => name !== 'requestRender'));
  const reducedAvailable = probeCapabilities(reducedPrototype);
  const reducedEnabled = enabledFeatures(reducedAvailable);
  assert.ok(!reducedEnabled.has('editorWheelScroll'), 'wheel scroll must not install without requestRender');
  assert.ok(!reducedEnabled.has('editorClickToCaret'), 'click-to-caret must not install without requestRender');
  const warning = disabledFeatureWarning(reducedEnabled);
  assert.ok(warning && warning.includes('editorWheelScroll'), 'disabled mouse features must be reported');
  assert.ok(warning.includes('Everything else still works'));

  const emptyEnabled = enabledFeatures(new Set());
  assert.equal(emptyEnabled.size, 0, 'a host with no mouse capabilities must disable every feature');

  // 2. Narrow terminals keep the elapsed top-border label within the width.
  wi.setWorkingIndicator({
    kind: 'working',
    renderSpinnerInBorder: () => '⠋',
  });
  const tracker = new wi.RunPhaseTracker();
  tracker.beginRun(1000);
  for (const width of [1, 4, 8, 12, 20]) {
    const line = wi.workingStatusForBorder(config, width, { uiTheme: theme, now: 6000, tracker });
    assert.equal(typeof line, 'string');
    assert.ok(visibleWidth(line) <= width, `top border must fit width ${width}: ${JSON.stringify(line)}`);
  }
  assert.ok(
    wi.workingStatusForBorder(config, 20, { uiTheme: theme, now: 6000, tracker }).length > 0,
    'narrow rendering must still show the running status',
  );
  wi.setWorkingIndicator(undefined);

  // 3. The pill bar drops whole pills rather than overflowing a narrow terminal.
  const inputs = [
    { key: 'model', text: 'synthetic-model', spec: 'bold blue' },
    { key: 'cwd', text: 'workspace', spec: 'bold green' },
    { key: 'context', text: '42%', spec: 'bold yellow' },
  ];
  for (const width of [1, 4, 10, 18, 30]) {
    const bar = renderPillBar(inputs, theme, 'starship', config.pill, width, { ascii: true });
    assert.ok(visibleWidth(bar) <= width, `pill bar must fit width ${width}: ${JSON.stringify(bar)}`);
  }

  console.log('PASS: mouse capability gating and narrow-terminal rendering verified');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
