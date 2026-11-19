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
  const theme = {
    appearance: 'dark',
    fg: (color, text) => `<${color}>${text}</${color}>`,
    bold: text => text,
    bg: (_color, text) => text,
  };
  globalThis[Symbol.for('@earendil-works/pi-coding-agent:theme')] = theme;

  const wi = await jiti.import('../src/starline/working-indicator.ts');
  const configModule = await jiti.import('../src/starline/config.ts');
  const frameModule = await jiti.import('../src/starline/editor-frame.ts');
  const config = configModule.mergeConfig({});

  const tracker = new wi.RunPhaseTracker();
  assert.equal(tracker.current().kind, 'idle');

  // 1. Waiting for model response (< 30s)
  tracker.beginRun(1000);
  wi.setWorkingIndicator({
    kind: 'working',
    renderSpinnerInBorder: () => '⠋',
    renderInBorder: () => 'Working... (esc to interrupt)',
  });
  const waitingEarly = wi.workingStatusForBorder(config, 80, {
    uiTheme: theme,
    now: 6000,
    tracker,
  });
  assert.ok(waitingEarly.includes('Waiting for model 5s'), `Expected early wait label, got: ${waitingEarly}`);
  assert.ok(waitingEarly.includes('<accent>⣾</accent>'), `Expected mapped spinner, got: ${waitingEarly}`);

  // 2. Waiting for model response (>= 30s) triggers warning tone
  const waitingSlow = wi.workingStatusForBorder(config, 100, {
    uiTheme: theme,
    now: 1000 + wi.SLOW_MODEL_WAIT_MS + 5000,
    tracker,
  });
  assert.ok(waitingSlow.includes('⚠ Waiting for model 35s'), `Expected slow warning, got: ${waitingSlow}`);
  assert.ok(waitingSlow.includes('<warning>'), `Expected warning color, got: ${waitingSlow}`);

  // 3. Streaming thinking vs text (phase-local timer, preserved across deltas)
  tracker.onStreaming('thinking', 40000);
  tracker.onStreaming('thinking', 41000);
  const thinking = wi.workingStatusForBorder(config, 80, {
    uiTheme: theme,
    now: 42000,
    tracker,
  });
  assert.ok(thinking.includes('Thinking 2s'), `Expected thinking label, got: ${thinking}`);

  tracker.onStreaming('text', 43000);
  tracker.onStreaming('text', 44500);
  const streaming = wi.workingStatusForBorder(config, 80, {
    uiTheme: theme,
    now: 46000,
    tracker,
  });
  assert.ok(streaming.includes('Generating 3s'), `Expected streaming label, got: ${streaming}`);

  // 4. Tool execution and return to model wait
  tracker.onToolStart('bash', 46000);
  const toolRunning = wi.workingStatusForBorder(config, 80, {
    uiTheme: theme,
    now: 50000,
    tracker,
  });
  assert.ok(toolRunning.includes('Running bash 4s'), `Expected tool label, got: ${toolRunning}`);

  tracker.onToolEnd(50000);
  const waitAfterTool = wi.workingStatusForBorder(config, 80, {
    uiTheme: theme,
    now: 52000,
    tracker,
  });
  assert.ok(waitAfterTool.includes('Waiting for model 2s'), `Expected post-tool model wait, got: ${waitAfterTool}`);
  assert.ok(!waitAfterTool.includes('⚠'), 'Fresh model wait after tool should reset 30s slow timer');

  // 5. Non-spinner indicator (retry / compaction) passes through verbatim
  wi.setWorkingIndicator({
    kind: 'retry',
    renderInBorder: () => 'Retrying (1/5) in 4s... (esc to cancel)',
  });
  const retry = wi.workingStatusForBorder(config, 80, {
    uiTheme: theme,
    now: 53000,
    tracker,
  });
  assert.equal(retry, 'Retrying (1/5) in 4s... (esc to cancel)');

  // 6. Top border integration via renderPolishedFrame
  wi.setWorkingIndicator(undefined);
  tracker.clear();
  const topWithStatus = frameModule.renderPolishedFrame({
    width: 70,
    baseRendered: ['┌────┐', '│hi│', '└────┘'],
    autocompleteSource: {},
    uiTheme: { ...theme, fg: (_c, t) => t },
    config,
    borderStatus: wi.formatWorkingBorderStatus(
      { kind: 'waiting_model', startedAt: 0, waitingSince: 0 },
      '⣾',
      65,
      { now: 12000 },
    ),
  })[0];
  assert.ok(topWithStatus.includes('⣾ Waiting for model 12s (esc to interrupt)'), `Top border missing status: ${topWithStatus}`);

  // 7. Cumulative error accumulator formats single-line in-place summary
  const errors = new wi.RunErrorAccumulator();
  assert.equal(errors.formatLine(theme), undefined);
  errors.record('Connect Timeout Error (100.103.7.38:3425)', new Date(2026, 10, 19, 13, 4, 5).getTime());
  const firstErr = errors.formatLine(theme);
  assert.ok(firstErr.includes('Request failed (13:04:05): Connect Timeout Error'), `Unexpected first error line: ${firstErr}`);
  errors.record('Connect Timeout Error (100.103.7.38:3425)', new Date(2026, 10, 19, 13, 4, 15).getTime());
  errors.record('503 No capacity', new Date(2026, 10, 19, 13, 4, 25).getTime());
  const cumErr = errors.formatLine(theme);
  assert.ok(cumErr.includes('Failed ×3 (last 13:04:25): 503 No capacity'), `Unexpected cumulative error line: ${cumErr}`);
  assert.ok(cumErr.includes('<error>'), `Expected error color, got: ${cumErr}`);
  errors.clear();
  assert.equal(errors.formatLine(theme), undefined);

  // 8. Model pill keeps static icon and name without duplicate spinner or timer
  wi.setWorkingIndicator({
    kind: 'working',
    renderSpinnerInBorder: () => '⠋',
  });
  assert.equal(
    wi.modelPillLabel('🤖', 'agy-cli/gemini-4-hydrogen', { timing: { running: 3000 } }),
    '🤖 agy-cli/gemini-4-hydrogen',
  );
  assert.equal(
    wi.modelPillLabel('', 'agy-cli/gemini-4-hydrogen', { timing: { last: 12000 } }),
    'agy-cli/gemini-4-hydrogen',
  );
  wi.setWorkingIndicator(undefined);

  console.log('PASS: working-indicator phase tracker and border status verified');
})().catch(error => { console.error(error); process.exitCode = 1; });
