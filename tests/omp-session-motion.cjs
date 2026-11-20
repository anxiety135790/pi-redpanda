const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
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
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'red-panda-omp-sess-'));
  const prevAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = tempDir;

  try {
    const { anonymizeText, accumulateTurnUsage } = await jiti.import('../src/omp/session-tools.ts');
    const { initMotion } = await jiti.import('../src/omp/motion.ts');
    const { suggestCommitMessage, classifyGitFailure } = await jiti.import('../src/omp/git-workflow.ts');

    const masked = anonymizeText(
      'key=sk-1234567890abcdef and same=sk-1234567890abcdef in C:\\Users\\Alice\\proj\\a.ts',
      { homeDir: 'C:\\Users\\Alice', cwd: 'C:\\Users\\Alice\\proj' },
    );
    assert.ok(!masked.includes('sk-1234567890abcdef'), 'secret must be masked');
    assert.ok(!masked.includes('Alice'), 'home/cwd must be masked');
    assert.ok(masked.includes('<WORKSPACE>'), 'cwd replaced with <WORKSPACE>');

    const stats = { turns: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, totalCostUsd: 0, byModel: {} };
    accumulateTurnUsage(stats, {
      provider: 'p1',
      model: 'm1',
      usage: { input: 100, output: 50, cacheRead: 25, cost: { total: 0.02 } },
    });
    assert.equal(stats.turns, 1);
    assert.equal(stats.totalCostUsd, 0.02);
    assert.equal(stats.byModel['p1/m1'].outputTokens, 50);

    assert.equal(suggestCommitMessage(['tests/a.cjs']), 'test: update 1 test file(s)');

    // Git failures are classified so the command can give timeout/cancel feedback.
    assert.equal(classifyGitFailure({ name: 'AbortError' }), 'cancelled');
    assert.equal(classifyGitFailure({ code: 'ABORT_ERR' }), 'cancelled');
    assert.equal(classifyGitFailure({ killed: true }), 'timeout');
    assert.equal(classifyGitFailure({ code: 'ETIMEDOUT' }), 'timeout');
    assert.equal(classifyGitFailure(new Error('synthetic failure')), 'failed');
    const controller = new AbortController();
    controller.abort();
    assert.equal(classifyGitFailure(new Error('ignored'), controller.signal), 'cancelled');

    const commands = new Map();
    let indicatorOpts = null;
    initMotion({
      on: () => {},
      registerCommand: (n, d) => commands.set(n, d),
      registerFlag: () => {},
      getFlag: () => undefined,
    });
    const motionCmd = commands.get('motion');
    await motionCmd.handler('none', {
      ui: {
        notify: () => {},
        setWorkingIndicator: (opts) => { indicatorOpts = opts; },
      },
    });
    assert.deepEqual(indicatorOpts, { frames: ['●'], intervalMs: 0 });

    console.log('PASS: omp session-tools, motion, and git-workflow helpers verified');
  } finally {
    if (prevAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = prevAgentDir;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch(err => { console.error(err); process.exitCode = 1; });
