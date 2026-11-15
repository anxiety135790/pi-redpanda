const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createRequire } = require('node:module');

const root = process.env.PI_TEST_MODULES;
assert.ok(root, 'Set PI_TEST_MODULES to Pi node_modules');
const requirePi = createRequire(path.join(root, 'package.json'));
const { createJiti } = requirePi('jiti');
const jiti = createJiti(__filename, {
  alias: Object.fromEntries(['pi-coding-agent', 'pi-tui'].map(name => [
    `@earendil-works/${name}`, path.join(root, '@earendil-works', name, 'dist/index.js'),
  ])),
});

async function main() {
  const { initResilience } = await jiti.import('../src/resilience.ts');
  assert.equal(typeof initResilience, 'function');

  let registeredCommand = null;
  let registeredDef = null;

  const fakePi = {
    registerCommand: (name, def) => {
      registeredCommand = name;
      registeredDef = def;
    },
  };

  initResilience(fakePi);
  assert.equal(registeredCommand, 'resilience');
  assert.equal(typeof registeredDef.handler, 'function');

  // Test status notification
  const notifications = [];
  const fakeCtx = {
    ui: {
      notify: (msg, type) => {
        notifications.push({ msg, type });
      },
    },
  };

  await registeredDef.handler('', fakeCtx);
  assert.equal(notifications.length, 1);
  assert.ok(notifications[0].msg.includes('Resilience Status'));

  console.log('PASS: /resilience command registers and displays status correctly');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
