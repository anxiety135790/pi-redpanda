const assert = require('node:assert/strict');
const path = require('node:path');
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
  const { __test__ } = await jiti.import('../src/starline/package-version.ts');
  const vlang = __test__.parsers.find(source => source.files.includes('v.mod'));
  assert.ok(vlang, 'v.mod parser must exist');

  assert.equal(
    vlang.parse("Module {\n  name: 'demo'\n  version: '1.2.3'\n  license: 'MIT'\n}"),
    '1.2.3',
    'single-quoted v.mod version must parse cleanly',
  );
  assert.equal(
    vlang.parse('Module {\n  name: "demo"\n  version: "1.2.3"\n  license: "MIT"\n}'),
    '1.2.3',
    'double-quoted v.mod version followed by another quoted field must not over-match',
  );
  assert.equal(
    vlang.parse('Module {\n  name: "demo"\n  version: 0.4.0,\n}'),
    '0.4.0',
    'unquoted numeric v.mod version must still parse',
  );

  console.log('PASS: v.mod package version parser handles single-quoted, double-quoted, and numeric versions');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
