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
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'red-panda-omp-guard-'));
  const prevAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = tempDir;

  try {
    const { initGuardrails, parseDurationSeconds } = await jiti.import('../src/omp/guardrails.ts');
    const { initApprovalGuard } = await jiti.import('../src/omp/approval.ts');

    assert.equal(parseDurationSeconds('10m'), 600);
    assert.equal(parseDurationSeconds('1h'), 3600);
    assert.equal(parseDurationSeconds('45'), 45);

    const commands = new Map();
    const handlers = new Map();
    const notifications = [];
    let confirmCalls = 0;

    const fakePi = {
      on: (name, fn) => {
        if (!handlers.has(name)) handlers.set(name, []);
        handlers.get(name).push(fn);
      },
      registerCommand: (name, def) => commands.set(name, def),
      registerFlag: () => {},
      getFlag: () => undefined,
    };

    const ctx = {
      hasUI: true,
      ui: {
        notify: (msg, level) => notifications.push({ msg, level }),
        setStatus: () => {},
        confirm: async () => {
          confirmCalls += 1;
          return true;
        },
      },
    };

    initGuardrails(fakePi);
    initApprovalGuard(fakePi);

    const budgetCmd = commands.get('budget');
    const approvalCmd = commands.get('approval');
    assert.ok(budgetCmd && approvalCmd, '/budget and /approval commands must be registered');

    // Approval cached mode: asks once per signature
    await approvalCmd.handler('always-ask-cached', ctx);
    for (const fn of handlers.get('tool_call') || []) {
      await fn({ toolName: 'bash', input: { command: 'git status' } }, ctx);
      await fn({ toolName: 'bash', input: { command: 'git diff' } }, ctx);
    }
    assert.equal(confirmCalls, 2);
    // Repeat git status -> cached, no confirm
    for (const fn of handlers.get('tool_call') || []) {
      await fn({ toolName: 'bash', input: { command: 'git status' } }, ctx);
    }
    assert.equal(confirmCalls, 2);

    // Budget warn + max enforcement
    await budgetCmd.handler('warn 0.05', ctx);
    await budgetCmd.handler('max 0.10', ctx);
    for (const fn of handlers.get('turn_end') || []) {
      await fn({ message: { usage: { cost: { total: 0.06 } } } }, ctx);
    }
    assert.ok(notifications.some(n => n.msg.includes('Budget alert')));

    for (const fn of handlers.get('turn_end') || []) {
      await fn({ message: { usage: { cost: { total: 0.05 } } } }, ctx);
    }
    let blocked = false;
    for (const fn of handlers.get('tool_call') || []) {
      const res = await fn({ toolName: 'read', input: { path: 'a.txt' } }, ctx);
      if (res && res.block) blocked = true;
    }
    assert.equal(blocked, true, 'max-cost violation must block tool_call');

    console.log('PASS: omp guardrails and approval-mode verified');
  } finally {
    if (prevAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = prevAgentDir;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch(err => { console.error(err); process.exitCode = 1; });
