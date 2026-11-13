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

const HEX = /^#[0-9a-fA-F]{6}$/;

(async () => {
  const pi = await jiti.import('@earendil-works/pi-coding-agent');
  const { patchMessageBoxes, patchContainerBoxes } = await jiti.import('../src/tidy/messages/message-frame.ts');
  const { tidyEnabled } = await jiti.import('../src/tidy/live.ts');

  // The real Theme.fg throws for a hex token; the frame code must never hand it one.
  globalThis[Symbol.for('@earendil-works/pi-coding-agent:theme')] = {
    fg(color, text) {
      if (HEX.test(color)) throw new Error('Theme.fg cannot paint hex');
      return text;
    },
    bold: text => text,
  };
  tidyEnabled.set(true);

  const renderBox = (component, width) => component.render(width);

  // Compaction box: hex border color used to throw and fall back to pi's box.
  patchMessageBoxes({ compaction: '#123456', branch: '#654321', skill: '#abcdef' }, false, true);
  const compaction = Object.create(pi.CompactionSummaryMessageComponent.prototype);
  compaction.children = [{ render: () => [' summary line '] }];
  const compactionLines = renderBox(compaction, 60);
  assert.ok(compactionLines.join('\n').includes('╭'), 'compaction must keep the rounded frame');
  assert.ok(compactionLines.join('\n').includes('\x1b[38;2;18;52;86m'), 'compaction border keeps its hex SGR');

  // Custom extension box, hex border + Nerd glyph in the top border.
  patchContainerBoxes({ user: '#10B981', custom: '#06B6D4' }, { icons: true });
  const custom = Object.create(pi.CustomMessageComponent.prototype);
  custom.message = { customType: 'my-extension' };
  custom.children = [{ render: () => ['[my-extension]', ' body '] }];
  const customLines = renderBox(custom, 60);
  assert.ok(customLines.join('\n').includes('╭'), 'custom message must keep the rounded frame');
  assert.ok(customLines.join('\n').includes('\x1b[38;2;6;182;212m'), 'custom border keeps its hex SGR');

  // A renderer-provided custom body goes through frameCustom, which paints its glyph.
  const customRenderer = Object.create(pi.CustomMessageComponent.prototype);
  customRenderer.message = { customType: 'subagent-notice' };
  customRenderer.customComponent = { render: () => [' extension content '] };
  const rendererLines = renderBox(customRenderer, 60);
  assert.ok(rendererLines.join('\n').includes('╭'), 'renderer box must keep the rounded frame');
  assert.ok(!/\x1b\[48[;:]/.test(rendererLines.join('\n')), 'renderer box must not keep the panel fill');

  console.log('PASS: hex borders survive compaction, custom and renderer message frames');
})().catch(error => { console.error(error); process.exitCode = 1; });
