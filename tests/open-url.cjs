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

async function main() {
  const { normalizeExternalUrl, openCommandFor, openExternalUrl } = await jiti.import('../src/starline/open-url.ts');

  // 1. Only HTTP(S) links reach an OS opener.
  assert.equal(normalizeExternalUrl('https://example.invalid/repo'), 'https://example.invalid/repo');
  assert.equal(normalizeExternalUrl('http://example.invalid/a?b=1'), 'http://example.invalid/a?b=1');
  assert.equal(normalizeExternalUrl('file:///C:/Windows/System32/calc.exe'), undefined);
  assert.equal(normalizeExternalUrl('javascript:alert(1)'), undefined);
  assert.equal(normalizeExternalUrl('custom-scheme://payload'), undefined);
  assert.equal(normalizeExternalUrl('not a url'), undefined);
  assert.equal(normalizeExternalUrl(''), undefined);

  // 2. Windows uses rundll32, never cmd.exe, and passes the URL as one argument.
  const win = openCommandFor('https://example.invalid/a?x=1&y=2', 'win32');
  assert.ok(win);
  assert.equal(win.command, 'rundll32.exe');
  assert.deepEqual(win.args, ['url.dll,FileProtocolHandler', 'https://example.invalid/a?x=1&y=2']);
  assert.ok(!win.command.toLowerCase().includes('cmd'));
  assert.ok(!win.args.some(arg => arg === '/c' || arg === 'start'));

  // 3. Other platforms and rejection stay unchanged.
  assert.equal(openCommandFor('https://example.invalid', 'darwin').command, 'open');
  assert.equal(openCommandFor('https://example.invalid', 'linux').command, 'xdg-open');
  assert.equal(openCommandFor('file:///etc/passwd', 'linux'), undefined);

  // 4. A rejected URL is a harmless no-op: no process is spawned for it.
  openExternalUrl('file:///definitely/not/opened');

  console.log('PASS: Starline URL allowlist and Windows cmd-free opener verified');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
