const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');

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
  const { CustomMessageComponent } = await jiti.import('@earendil-works/pi-coding-agent');
  const { patchContainerBoxes } = await jiti.import('../src/tidy/messages/message-frame.ts');
  const { tidyEnabled } = await jiti.import('../src/tidy/live.ts');

  const theme = {
    appearance: 'dark',
    fg: (_color, text) => text,
    bold: text => text,
    bg: (_color, text) => text,
  };
  globalThis[Symbol.for('@earendil-works/pi-coding-agent:theme')] = theme;
  tidyEnabled.set(true);

  patchContainerBoxes({ user: '#10B981', custom: '#06B6D4' }, { icons: true });

  // 1. Notice click toggles expanded
  const noticeMsg = { customType: 'subagent_notification', content: 'Worker failed with timeout' };
  const noticeComp = Object.create(CustomMessageComponent.prototype);
  noticeComp.message = noticeMsg;
  const linesClosed = noticeComp.render(60);
  assert.ok(linesClosed.length > 0);

  // Click on notice frame
  const clickResult = noticeComp.handleMouse({ type: 'click', button: 'left', y: 0, x: 5 });
  assert.deepEqual(clickResult, { handled: true, render: true });

  // 2. Custom renderer mouse coordinates translation
  let receivedMouse = null;
  const customComp = Object.create(CustomMessageComponent.prototype);
  customComp.message = { customType: 'custom_widget' };
  customComp.customComponent = {
    render: () => ['line 1', 'line 2'],
    handleMouse: (ev) => { receivedMouse = ev; return { handled: true }; },
  };

  customComp.render(60);
  // Clicks inside the framed customComponent: top is 1, inset is 2
  const widgetClick = customComp.handleMouse({ type: 'click', button: 'left', y: 2, x: 10 });
  assert.ok(receivedMouse, 'customComponent should receive translated mouse event');
  assert.equal(receivedMouse.x, 8, 'x translated by inset 2');
  assert.equal(receivedMouse.y, 1, 'y translated by top 1');
  assert.deepEqual(widgetClick, { handled: true });

  console.log('PASS: message frame notice and custom component mouse events translated correctly');
})().catch(error => { console.error(error); process.exitCode = 1; });
