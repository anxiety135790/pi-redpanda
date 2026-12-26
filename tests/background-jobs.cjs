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

// pi-tidy 0.13.2, ported into Red Panda:
//  - a refused ending brings no exit code, signal or times (#117)
//  - a job that just started does not wait out the minute an older job set (#118)

function fakeProvider(seed) {
  return {
    fromToolResult: tool => (tool.toolName === 'fake' ? { ...seed, id: tool.toolCallId } : undefined),
    lookup: () => undefined,
    fromMessage: () => undefined,
    subscribe: (_events, update) => {
      handlers.push(update);
      return () => {};
    },
  };
}

const handlers = [];

function eventBus() {
  return { on: () => () => {}, emit: () => {} };
}

(async () => {
  const jobs = await jiti.import('../src/tidy/tools/background-jobs.ts');

  // ── 1. A refused ending takes no exit code, signal or times with it ────────
  handlers.length = 0;
  jobs.resetJobs([fakeProvider({ name: 'ticker', status: 'running', startTime: Date.now() - 60_000 })]);
  jobs.connectJobs(eventBus());
  const update = handlers[0];
  assert.equal(typeof update, 'function', 'the provider must be subscribed');

  const tool = { toolCallId: 'job-1', toolName: 'fake', isPartial: false, result: { details: {} } };
  const started = jobs.jobForTool(tool);
  assert.equal(started.status, 'running');

  const firstEnd = Date.now();
  update('job-1', { status: 'done', exitCode: 0, endTime: firstEnd });
  assert.equal(started.status, 'done');
  assert.equal(started.exitCode, 0);

  // A later answer that contradicts the ending: the status is refused, and so is
  // everything that ending carried.
  update('job-1', { status: 'failed', exitCode: 1, signal: 'SIGTERM', endTime: firstEnd + 5_000 });
  assert.equal(started.status, 'done', 'an ended job must not change state');
  assert.equal(started.exitCode, 0, 'a refused ending must not rewrite the exit code');
  assert.equal(started.signal, undefined, 'a refused ending must not attach a signal');
  assert.equal(started.endTime, firstEnd, 'a refused ending must not move the end time');

  // A `gone` job still yields to a real answer.
  update('job-1', { status: 'gone' });
  assert.equal(started.status, 'done', 'a done job ignores `gone`');
  const gone = jobs.jobForTool({ toolCallId: 'job-2', toolName: 'fake', isPartial: false, result: { details: {} } });
  update('job-2', { status: 'gone' });
  assert.equal(gone.status, 'gone');
  update('job-2', { status: 'done', exitCode: 3 });
  assert.equal(gone.status, 'done', '`gone` yields to a real answer');
  assert.equal(gone.exitCode, 3, 'and takes that answer whole');

  // ── 2. A young job does not wait out an older job's minute ────────────────
  handlers.length = 0;
  let rendered = 0;
  const ui = { requestRender: () => { rendered += 1; } };
  jobs.resetJobs([{
    ...fakeProvider({ status: 'running' }),
    // `old` is past the animation window, `young` started just now.
    fromToolResult: tool => (tool.toolName === 'fake'
      ? {
        id: tool.toolCallId,
        name: tool.toolCallId,
        status: 'running',
        startTime: tool.toolCallId === 'old' ? Date.now() - 10 * 60_000 : Date.now(),
      }
      : undefined),
  }]);
  jobs.connectJobs(eventBus());

  // The old job sets the once-a-minute tick.
  jobs.jobForTool({ toolCallId: 'old', toolName: 'fake', isPartial: false, result: { details: {} }, ui });
  assert.equal(rendered, 0, 'starting a row does not repaint by itself');

  // A job started now must bring the tick back to a second.
  jobs.jobForTool({ toolCallId: 'young', toolName: 'fake', isPartial: false, result: { details: {} }, ui });
  await new Promise(resolve => setTimeout(resolve, 1_500));
  assert.ok(rendered >= 1, 'a young job must tick within a second, not after the older job\'s minute');

  jobs.resetJobs([]);
  console.log('PASS: background job endings keep their exit code and the ticker follows a young job');
})().catch(error => { console.error(error); process.exitCode = 1; });
