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
  const { tpsChartLines } = await jiti.import('../src/starline/tps-history.ts');

  assert.deepEqual(tpsChartLines([]), [], 'empty points should produce no chart lines');

  const cases = [
    {
      name: 'narrow single-digit band (1%-4%)',
      points: [
        { tps: 40, percent: 1, at: 1 },
        { tps: 42, percent: 4, at: 2 },
      ],
      expectedLeft: '1%',
      expectedRight: '4%',
    },
    {
      name: 'single-to-double-digit range (0%-10%)',
      points: [
        { tps: 40, percent: 0, at: 1 },
        { tps: 50, percent: 10, at: 2 },
      ],
      expectedLeft: '0%',
      expectedRight: '10%',
    },
    {
      name: 'narrow double-digit band (12%-20%)',
      points: [
        { tps: 35, percent: 12.1, at: 1 },
        { tps: 45, percent: 19.9, at: 2 },
      ],
      expectedLeft: '12%',
      expectedRight: '20%',
    },
    {
      name: 'full range (0%-100%)',
      points: [
        { tps: 60, percent: 5, at: 1 },
        { tps: 30, percent: 95, at: 2 },
      ],
      expectedLeft: '0%',
      expectedRight: '100%',
    },
  ];

  for (const tc of cases) {
    const lines = tpsChartLines(tc.points);
    const axisLine = lines[lines.length - 2];
    const labelLine = lines[lines.length - 1];
    assert.equal(
      labelLine.length,
      axisLine.length,
      `${tc.name}: x-axis label line width (${labelLine.length}) must match axis rule width (${axisLine.length})`,
    );
    assert.ok(
      labelLine.trimStart().startsWith(tc.expectedLeft),
      `${tc.name}: expected left label ${tc.expectedLeft} in "${labelLine}"`,
    );
    assert.ok(
      labelLine.endsWith(tc.expectedRight),
      `${tc.name}: expected right label ${tc.expectedRight} in "${labelLine}"`,
    );
  }

  console.log('PASS: tpsChartLines x-axis label alignment verified');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
