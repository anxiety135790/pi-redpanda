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

(async () => {
  const { UserMessageComponent } = await jiti.import('@earendil-works/pi-coding-agent');
  const { patchContainerBoxes } = await jiti.import('../src/tidy/messages/message-frame.ts');
  const { tidyEnabled } = await jiti.import('../src/tidy/live.ts');
  globalThis[Symbol.for('@earendil-works/pi-coding-agent:theme')] = {
    fg(color, text) {
      if (color.startsWith('#')) throw new Error('Theme tokens do not accept hex');
      return text;
    },
    bold: text => text,
  };
  tidyEnabled.set(true);
  patchContainerBoxes({ user: '#10B981', custom: 'accent' }, { includeUser: true });
  const message = Object.create(UserMessageComponent.prototype);
  message.children = [{ render: () => ['\x1b[48;2;220;230;240m hello \x1b[49m'] }];
  const lines = message.render(80);
  assert.ok(lines[0].includes('╭'), 'User message must use the rounded frame, not fallback');
  assert.ok(lines.join('\n').includes('hello'));
  assert.ok(!/\x1b\[48[;:]/.test(lines.join('\n')), 'Remove panel background');
  assert.ok(lines[0].includes('\x1b[38;2;16;185;129m'), 'Keep configured hex border');
  console.log('PASS: rounded user message, no panel fill, configured hex border');
})().catch(error => { console.error(error); process.exitCode = 1; });
