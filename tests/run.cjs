const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// Tests import Pi's real components through jiti. Prefer the installed host
// modules; fall back to this project's devDependencies so `npm test` works on a
// fresh clone.
const localModules = path.join(__dirname, '..', 'node_modules');
const modules = process.env.PI_TEST_MODULES || localModules;
if (!fs.existsSync(path.join(modules, '@earendil-works', 'pi-coding-agent'))) {
  console.error(`Pi modules not found at ${modules}. Set PI_TEST_MODULES to a directory containing @earendil-works/pi-coding-agent.`);
  process.exit(1);
}

const tests = fs
  .readdirSync(__dirname)
  .filter(name => name.endsWith('.cjs') && name !== 'run.cjs')
  .sort();

let failed = 0;
for (const test of tests) {
  const result = spawnSync(process.execPath, [path.join(__dirname, test)], {
    stdio: 'inherit',
    env: { ...process.env, PI_TEST_MODULES: modules },
  });
  if (result.status !== 0) {
    failed += 1;
    console.error(`FAIL ${test}`);
  }
}

if (failed > 0) {
  console.error(`\n${failed}/${tests.length} test file(s) failed`);
  process.exit(1);
}
console.log(`\n${tests.length} test file(s) passed`);
