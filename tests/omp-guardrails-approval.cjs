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
    const { initApprovalGuard, parseApprovalOverride } = await jiti.import('../src/omp/approval.ts');
    const { resolveApprovalMode, readOmpConfig, getOmpConfigPath, updateOmpConfig } = await jiti.import('../src/omp/config.ts');

    assert.equal(parseDurationSeconds('10m'), 600);
    assert.equal(parseDurationSeconds('1h'), 3600);
    assert.equal(parseDurationSeconds('45'), 45);

    const configPath = getOmpConfigPath();
    const writeConfig = value => fs.writeFileSync(configPath, JSON.stringify(value, null, 2), 'utf8');

    // --- Approval mode resolution: unconfigured / explicit / corrupt ---
    assert.equal(resolveApprovalMode().source, 'unconfigured');
    assert.equal(resolveApprovalMode().mode, 'yolo');
    writeConfig({ approval: { mode: 'yolo' } });
    assert.deepEqual(
      { mode: resolveApprovalMode().mode, source: resolveApprovalMode().source },
      { mode: 'yolo', source: 'explicit' },
    );
    writeConfig({ approval: { mode: 'banana' } });
    assert.equal(resolveApprovalMode().source, 'corrupt');
    assert.equal(resolveApprovalMode().mode, 'always-ask', 'invalid approval.mode must fail closed');
    assert.equal(readOmpConfig().approval.mode, 'always-ask', 'readOmpConfig must not downgrade damage to yolo');
    writeConfig({ approval: 'broken' });
    assert.equal(resolveApprovalMode().source, 'corrupt');
    assert.equal(readOmpConfig().approval.mode, 'always-ask', 'non-object approval must fail closed');
    fs.writeFileSync(configPath, '{ bad json', 'utf8');
    assert.equal(resolveApprovalMode().source, 'corrupt');
    assert.equal(resolveApprovalMode().mode, 'always-ask', 'corrupt JSON must fail closed');
    assert.equal(readOmpConfig().approval.mode, 'always-ask');
    fs.rmSync(configPath, { force: true });

    // Pi 1.5.2 stores a bare `--approval-mode` as boolean true, and
    // `--approval-mode=` as an empty string; both are invalid supplied values.
    assert.deepEqual(parseApprovalOverride(undefined), { kind: 'absent' });
    assert.deepEqual(parseApprovalOverride('always-ask'), { kind: 'valid', mode: 'always-ask', raw: 'always-ask' });
    assert.equal(parseApprovalOverride(true).kind, 'invalid');
    assert.ok(parseApprovalOverride(true).display.includes('missing value'));
    assert.equal(parseApprovalOverride('').kind, 'invalid');
    assert.equal(parseApprovalOverride('   ').kind, 'invalid');
    assert.equal(parseApprovalOverride('banana').kind, 'invalid');

    // Shared read/write must never turn a damaged approval config into yolo.
    for (const damaged of [
      { approval: { mode: 'banana' } },
      { approval: 'broken' },
      { approval: null },
      { approval: { mode: 42 } },
    ]) {
      writeConfig(damaged);
      const next = updateOmpConfig(cur => ({ ...cur, motion: 'full' }));
      assert.equal(next.approval.mode, 'always-ask', `damaged approval must not merge as yolo: ${JSON.stringify(damaged)}`);
      const persisted = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      assert.equal(persisted.approval.mode, 'always-ask', 'rewritten damaged config must stay fail-closed');
    }
    fs.writeFileSync(configPath, '{ bad json', 'utf8');
    const repaired = updateOmpConfig(cur => ({ ...cur, motion: 'full' }));
    assert.equal(repaired.approval.mode, 'always-ask', 'corrupt JSON must never materialize yolo');
    assert.equal(JSON.parse(fs.readFileSync(configPath, 'utf8')).approval.mode, 'always-ask');
    fs.rmSync(configPath, { force: true });

    // --- Fake extension host ---
    let flagValue;
    const commands = new Map();
    const handlers = new Map();
    const notifications = [];
    let confirmCalls = 0;
    let confirmMessages = [];
    let confirmResult = true;
    let confirmThrows = false;

    const fakePi = {
      on: (name, fn) => {
        if (!handlers.has(name)) handlers.set(name, []);
        handlers.get(name).push(fn);
      },
      registerCommand: (name, def) => commands.set(name, def),
      registerFlag: () => {},
      getFlag: name => (name === 'approval-mode' ? flagValue : undefined),
    };

    const makeCtx = (overrides = {}) => ({
      hasUI: true,
      mode: 'tui',
      cwd: path.join(tempDir, 'workspace'),
      sessionManager: { getSessionId: () => 'session-a' },
      ui: {
        notify: (msg, level) => notifications.push({ msg, level }),
        setStatus: () => {},
        confirm: async (title, msg) => {
          confirmCalls += 1;
          confirmMessages.push(msg);
          if (confirmThrows) throw new Error('dialog failed');
          return confirmResult;
        },
      },
      ...overrides,
    });

    let ctx = makeCtx();
    const resetConfirm = (value = true) => {
      confirmCalls = 0;
      confirmMessages = [];
      confirmResult = value;
      confirmThrows = false;
    };
    const callTool = async (toolName, input, callCtx = ctx) => {
      let result;
      for (const fn of handlers.get('tool_call') || []) {
        const res = await fn({ toolName, input }, callCtx);
        if (res && res.block) result = res;
      }
      return result;
    };

    initGuardrails(fakePi);
    initApprovalGuard(fakePi);

    const budgetCmd = commands.get('budget');
    const approvalCmd = commands.get('approval');
    assert.ok(budgetCmd && approvalCmd, '/budget and /approval commands must be registered');

    // --- write mode covers the optional powershell tool ---
    await approvalCmd.handler('write', ctx);
    resetConfirm(true);
    await callTool('read', { path: 'a.txt' });
    assert.equal(confirmCalls, 0, 'write mode must not prompt for read');
    await callTool('powershell', { command: 'Get-ChildItem' });
    assert.equal(confirmCalls, 1, 'write mode must prompt for powershell');
    await callTool('bash', { command: 'git status' });
    assert.equal(confirmCalls, 2, 'write mode must prompt for bash');
    await callTool('write', { path: 'b.txt', content: 'x' });
    assert.equal(confirmCalls, 3, 'write mode must prompt for write');
    await callTool('edit', { path: 'b.txt', oldText: 'x', newText: 'y' });
    assert.equal(confirmCalls, 4, 'write mode must prompt for edit');

    // --- always-ask-cached: only the explicit read-only tools are cached ---
    await approvalCmd.handler('always-ask-cached', ctx);
    resetConfirm(true);
    await callTool('read', { path: 'a.txt' });
    await callTool('read', { path: 'a.txt' });
    assert.equal(confirmCalls, 1, 'identical read calls must be cached once');
    assert.ok(confirmMessages[0].includes('"path": "a.txt"'), 'full input must be shown');
    await callTool('read', { path: 'a.txt', offset: 2 });
    assert.equal(confirmCalls, 2, 'different full input must ask again');
    await callTool('grep', { pattern: 'x', path: '.' });
    await callTool('grep', { pattern: 'x', path: '.' });
    assert.equal(confirmCalls, 3, 'grep must be cached by full input');

    const otherCwd = makeCtx({ cwd: path.join(tempDir, 'other') });
    await callTool('read', { path: 'a.txt' }, otherCwd);
    assert.equal(confirmCalls, 4, 'a different working directory must ask again');
    const otherSession = makeCtx({ sessionManager: { getSessionId: () => 'session-b' } });
    await callTool('read', { path: 'a.txt' }, otherSession);
    assert.equal(confirmCalls, 5, 'a different session must ask again');

    for (const [toolName, input] of [
      ['bash', { command: 'git status' }],
      ['bash', { command: 'git status' }],
      ['write', { path: 'c.txt', content: 'x' }],
      ['write', { path: 'c.txt', content: 'x' }],
      ['edit', { path: 'c.txt', oldText: 'x', newText: 'y' }],
      ['edit', { path: 'c.txt', oldText: 'x', newText: 'y' }],
      ['extension_tool', { value: 1 }],
      ['extension_tool', { value: 1 }],
    ]) {
      await callTool(toolName, input);
    }
    assert.equal(confirmCalls, 13, 'shell, write, edit and unknown tools must ask every time');

    // Longitudinal cache isolation: same read in another session after cache warp.
    const before = confirmCalls;
    await callTool('read', { path: 'a.txt' }, makeCtx({ sessionManager: { getSessionId: () => 'session-c' } }));
    assert.equal(confirmCalls, before + 1, 'cache must not leak between sessions');

    // --- Confirmation cannot complete: block instead of allowing ---
    await approvalCmd.handler('always-ask', ctx);
    resetConfirm(true);
    const printCtx = makeCtx({ hasUI: false, mode: 'print', ui: { notify: () => {} } });
    const printBlock = await callTool('bash', { command: 'git status' }, printCtx);
    assert.ok(printBlock && printBlock.block, 'print mode must block calls that need approval');
    const jsonCtx = makeCtx({ hasUI: false, mode: 'json', ui: { notify: () => {} } });
    assert.ok((await callTool('read', { path: 'a.txt' }, jsonCtx)).block, 'json mode must block calls that need approval');

    resetConfirm(true);
    confirmThrows = true;
    const thrownBlock = await callTool('bash', { command: 'git status' });
    assert.ok(thrownBlock && thrownBlock.block, 'confirmation exception must block the call');

    // RPC keeps normal confirmation: hasUI true and confirm works.
    resetConfirm(false);
    const rpcCtx = makeCtx({ mode: 'rpc' });
    const rpcDenied = await callTool('bash', { command: 'git status' }, rpcCtx);
    assert.equal(confirmCalls, 1, 'RPC must use the normal confirmation dialog');
    assert.ok(rpcDenied && rpcDenied.block, 'RPC denial must block the call');

    // --- Invalid --approval-mode override blocks every call, not merely warns ---
    writeConfig({ approval: { mode: 'yolo' } });
    flagValue = 'banana';
    resetConfirm(true);
    const invalidBlock = await callTool('read', { path: 'a.txt' });
    assert.ok(invalidBlock && invalidBlock.block, 'invalid flag must block even a read under a yolo config');
    assert.ok(invalidBlock.reason.includes('banana'), 'blocked result must name the invalid value');
    assert.equal(confirmCalls, 0, 'invalid flag must not fall through to a confirmation or to yolo');
    assert.ok(notifications.some(n => n.msg.includes('Invalid --approval-mode value')), 'invalid flag must be reported');
    assert.ok(notifications.some(n => n.msg.includes('blocked')), 'report must say calls are blocked');

    // Blank and bare (boolean true) overrides are invalid supplied values too.
    flagValue = '   ';
    const blankBlock = await callTool('bash', { command: 'git status' });
    assert.ok(blankBlock && blankBlock.block, 'blank --approval-mode must block');
    assert.ok(blankBlock.reason.includes('(blank)'), 'blank override must be identified as blank');
    flagValue = true;
    const bareBlock = await callTool('read', { path: 'a.txt' });
    assert.ok(bareBlock && bareBlock.block, 'bare --approval-mode (boolean true) must block');
    assert.ok(bareBlock.reason.includes('(missing value)'), 'bare override must be identified as missing its value');
    assert.equal(confirmCalls, 0, 'invalid overrides must never prompt or run');

    notifications.length = 0;
    flagValue = 'banana';
    await approvalCmd.handler('', ctx);
    assert.ok(notifications.some(n => n.msg.includes('invalid --approval-mode banana')), 'status must name the invalid override');
    assert.ok(!notifications.some(n => n.msg.includes('undefined')), 'status must not show undefined for an invalid override');

    flagValue = 'write';
    resetConfirm(true);
    await callTool('read', { path: 'a.txt' });
    assert.equal(confirmCalls, 0, 'valid write override must take effect immediately');
    flagValue = undefined;

    // Corrupt config is reported and fails closed through the guard.
    fs.writeFileSync(configPath, '{ bad json', 'utf8');
    resetConfirm(true);
    await callTool('read', { path: 'a.txt' });
    assert.equal(confirmCalls, 1, 'corrupt config must require confirmation');
    notifications.length = 0;
    await approvalCmd.handler('', ctx);
    assert.ok(notifications.some(n => n.msg.includes('corrupt config')), 'status must identify corrupt config');
    assert.ok(notifications.some(n => n.msg.includes('always-ask')));
    fs.rmSync(configPath, { force: true });

    // --- Budget warn + max enforcement ---
    ctx = makeCtx();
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
