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
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'red-panda-omp-ttsr-adv-'));
  const prevAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = tempDir;

  try {
    const { updateOmpConfig, readOmpConfig } = await jiti.import('../src/omp/config.ts');
    const { initTtsr } = await jiti.import('../src/omp/ttsr.ts');
    const { initAdvisor } = await jiti.import('../src/omp/advisor.ts');

    // --- TTSR tests ---
    const ttsrEvents = new Map();
    const ttsrCommands = new Map();
    const sentMessages = [];
    const notifications = [];

    const fakePiTtsr = {
      on: (name, handler) => ttsrEvents.set(name, handler),
      registerCommand: (name, def) => ttsrCommands.set(name, def),
      sendMessage: (msg, opts) => sentMessages.push({ msg, opts }),
    };

    initTtsr(fakePiTtsr);
    const ttsrCmd = ttsrCommands.get('ttsr');
    assert.ok(ttsrCmd, '/ttsr command must be registered');

    const ui = { notify: (text, level) => notifications.push({ text, level }) };

    // Add an assistant steer rule and enable TTSR
    await ttsrCmd.handler('add no-sorry sorry Give the conclusion directly without apologizing', { ui });
    await ttsrCmd.handler('on', { ui });
    assert.equal(readOmpConfig().ttsr.enabled, true);
    assert.equal(readOmpConfig().ttsr.rules.length, 1);

    // Also add a tool_call block rule directly in config
    updateOmpConfig((cur) => ({
      ...cur,
      ttsr: {
        ...cur.ttsr,
        rules: [
          ...cur.ttsr.rules,
          { id: 'no-rm-rf', pattern: 'rm\\s+-rf', target: 'tool_call', action: 'block', message: 'rm -rf is forbidden', enabled: true },
        ],
      },
    }));

    const blocked = ttsrEvents.get('tool_call')(
      { toolName: 'bash', input: { command: 'rm -rf /tmp/x' } },
      { ui },
    );
    assert.deepEqual(blocked, { block: true, reason: 'TTSR [no-rm-rf]: rm -rf is forbidden' });

    const allowed = ttsrEvents.get('tool_call')(
      { toolName: 'bash', input: { command: 'ls -la' } },
      { ui },
    );
    assert.equal(allowed, undefined);

    // Assistant turn_end triggers steer once per session
    ttsrEvents.get('session_start')({}, { ui });
    ttsrEvents.get('turn_end')(
      { message: { role: 'assistant', content: [{ type: 'text', text: 'Sorry, I made a mistake.' }] } },
      { ui },
    );
    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].opts.deliverAs, 'steer');

    // Second turn with same rule should not re-trigger in same session
    ttsrEvents.get('turn_end')(
      { message: { role: 'assistant', content: 'Sorry again' } },
      { ui },
    );
    assert.equal(sentMessages.length, 1);

    // Remove rule
    await ttsrCmd.handler('remove no-sorry', { ui });
    assert.equal(readOmpConfig().ttsr.rules.some((r) => r.id === 'no-sorry'), false);

    // --- Advisor tests ---
    const advEvents = new Map();
    const advCommands = new Map();
    const advSent = [];
    const advNotes = [];

    const fakePiAdv = {
      on: (name, handler) => advEvents.set(name, handler),
      registerCommand: (name, def) => advCommands.set(name, def),
      registerFlag: () => {},
      getFlag: () => undefined,
      sendMessage: (msg, opts) => advSent.push({ msg, opts }),
    };

    initAdvisor(fakePiAdv);
    const advCmd = advCommands.get('advisor');
    assert.ok(advCmd, '/advisor command must be registered');

    const advUi = { notify: (text, level) => advNotes.push({ text, level }) };
    await advCmd.handler('on', { ui: advUi });
    assert.equal(readOmpConfig().advisor.enabled, true);

    advEvents.get('session_start')({}, { ui: advUi });

    // 2 consecutive error turns -> followUp advice
    advEvents.get('turn_end')({ toolResults: [{ isError: true }] }, { ui: advUi });
    assert.equal(advSent.length, 0);
    advEvents.get('turn_end')({ toolResults: [{ isError: true }] }, { ui: advUi });
    assert.equal(advSent.length, 1);
    assert.equal(advSent[0].opts.deliverAs, 'followUp');

    // Reset streak on clean tool result, then test unverified edit reminder
    advEvents.get('turn_end')({ toolResults: [{ isError: false }] }, { ui: advUi });
    advEvents.get('tool_call')({ toolName: 'edit', input: { path: 'a.ts' } });
    advNotes.length = 0;
    advEvents.get('turn_end')({ toolResults: [] }, { ui: advUi });
    assert.ok(advNotes.some((n) => n.text.includes('Advisor tip')));

    // Running test command clears unverified-edit flag
    advEvents.get('tool_call')({ toolName: 'edit', input: { path: 'a.ts' } });
    advEvents.get('tool_call')({ toolName: 'bash', input: { command: 'npm test' } });
    advNotes.length = 0;
    advEvents.get('turn_end')({ toolResults: [] }, { ui: advUi });
    assert.equal(advNotes.length, 0);

    console.log('PASS: omp ttsr and advisor verified');
  } finally {
    if (prevAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = prevAgentDir;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch(err => { console.error(err); process.exitCode = 1; });
