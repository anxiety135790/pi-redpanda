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
  const {
    anonymizeText,
    buildAnonymizedExport,
    initSessionTools,
  } = await jiti.import('../src/omp/session-tools.ts');

  const home = path.join(os.tmpdir(), 'synthetic-home');
  const cwd = path.join(home, 'project');
  const synthetic = [
    {
      type: 'session',
      version: 3,
      timestamp: '2026-01-01T00:00:00.000Z',
      cwd,
    },
    {
      type: 'message',
      timestamp: '2026-01-01T00:00:01.000Z',
      message: {
        role: 'user',
        content: `Please check ${cwd} and token=password`,
      },
    },
    {
      type: 'message',
      timestamp: '2026-01-01T00:00:02.000Z',
      message: {
        role: 'assistant',
        provider: 'synthetic-provider',
        model: 'synthetic-model',
        content: [
          { type: 'text', text: 'I used password at https://synthetic-user:password@example.invalid/repo' },
          { type: 'toolCall', name: 'bash', arguments: { command: 'echo password' } },
        ],
        usage: { input: 10, output: 20, cacheRead: 3, cost: { total: 0.01 } },
      },
    },
    {
      type: 'message',
      timestamp: '2026-01-01T00:00:03.000Z',
      message: { role: 'toolResult', toolName: 'bash', content: 'done' },
    },
    {
      type: 'message',
      timestamp: '2026-01-01T00:00:04.000Z',
      message: {
        role: 'assistant',
        provider: 'synthetic-provider',
        model: 'synthetic-model',
        content: [
          {
            type: 'text',
            text: '-----BEGIN SYNTHETIC PRIVATE KEY-----\nnot-a-real-key-body\n-----END SYNTHETIC PRIVATE KEY-----',
          },
        ],
      },
    },
  ];

  // 1. Common credentials, credentialed URLs, private keys and paths.
  const secrets = [
    'sk-' + 'S'.repeat(24),
    'ghp_' + 'G'.repeat(24),
    'AIza' + 'A'.repeat(24),
    'AKIA' + 'B'.repeat(16),
    'xoxb-' + '1'.repeat(12),
    'eyJ' + 'a'.repeat(10) + '.' + 'b'.repeat(10) + '.' + 'c'.repeat(10),
  ];
  for (const secret of secrets) {
    const out = anonymizeText(`value=${secret}`, { homeDir: home, cwd });
    assert.ok(!out.includes(secret), `secret must be redacted: ${secret.slice(0, 6)}`);
  }
  const urlOut = anonymizeText('https://synthetic-user:password@example.invalid/repo', {
    homeDir: home,
    cwd,
  });
  assert.ok(!urlOut.includes('password'), 'URL password must be redacted');
  assert.ok(urlOut.includes('example.invalid'), 'the host may remain for context');
  const keyOut = anonymizeText(
    '-----BEGIN SYNTHETIC PRIVATE KEY-----\nnot-a-real-key-body\n-----END SYNTHETIC PRIVATE KEY-----',
    { homeDir: home, cwd },
  );
  assert.ok(!keyOut.includes('not-a-real-key-body'), 'private key body must be redacted');
  const pathOut = anonymizeText(`open ${cwd}/src/a.ts and /home/synthetic/other/b.ts`, {
    homeDir: home,
    cwd,
  });
  assert.ok(!pathOut.includes(cwd), 'workspace path must be redacted');
  assert.ok(!pathOut.includes('/home/synthetic'), 'POSIX home path must be redacted');

  // 2. Default export is a whitelisted summary, no content or secrets.
  const summary = buildAnonymizedExport({ entries: synthetic }, { detailed: false, cwd, homeDir: home });
  assert.equal(summary.mode, 'summary');
  assert.equal(summary.redaction.manualReviewRequired, false);
  assert.equal(summary.session.entryCount, synthetic.length);
  assert.equal(summary.session.messagesByRole.user, 1);
  assert.deepEqual(summary.session.models, ['synthetic-provider/synthetic-model']);
  assert.equal(summary.session.usage.inputTokens, 10);
  assert.equal(summary.session.toolCalls.bash, 1);
  const summaryText = JSON.stringify(summary);
  assert.ok(!summaryText.includes('Please check'), 'summary must not include message content');
  assert.ok(!summaryText.includes('not-a-real-key-body'), 'summary must not include key body');

  // 3. Detailed export is structured and redacted, with a manual-review notice.
  const detailed = buildAnonymizedExport(
    { entries: synthetic },
    { detailed: true, cwd, homeDir: home },
  );
  assert.equal(detailed.mode, 'detailed');
  assert.equal(detailed.redaction.manualReviewRequired, true);
  const detailedText = JSON.stringify(detailed);
  for (const secret of secrets) {
    assert.ok(!detailedText.includes(secret), 'detailed export must redact known credentials');
  }
  assert.ok(!detailedText.includes('not-a-real-key-body'), 'detailed export must redact key material');
  assert.ok(!detailedText.includes('password@example.invalid'), 'detailed export must redact URL credentials');
  assert.ok(!detailedText.includes(cwd), 'detailed export must redact the workspace path');
  assert.ok(detailedText.includes('<PRIVATE_KEY_') || detailedText.includes('<SECRET_'), 'sensitive keys remain marked');

  // 4. Command writes a summary by default and a reviewed detailed file on request.
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'red-panda-anonymize-'));
  try {
    const commands = new Map();
    initSessionTools({
      on: () => {},
      registerCommand: (name, def) => commands.set(name, def),
    });
    const anonymize = commands.get('anonymize');
    assert.ok(anonymize, '/anonymize must be registered');

    const notifications = [];
    const ctx = {
      cwd: tempDir,
      sessionManager: { getEntries: () => synthetic, getSessionFile: () => undefined },
      ui: { notify: (msg, level) => notifications.push({ msg, level }) },
    };
    const summaryPath = path.join(tempDir, 'summary.json');
    await anonymize.handler(summaryPath, ctx);
    const summaryFile = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
    assert.equal(summaryFile.mode, 'summary');
    assert.ok(!fs.readFileSync(summaryPath, 'utf8').includes('Please check'));
    assert.equal(notifications[0].level, 'info');

    const detailedPath = path.join(tempDir, 'detailed.json');
    await anonymize.handler(`--detailed ${detailedPath}`, ctx);
    const detailedFile = JSON.parse(fs.readFileSync(detailedPath, 'utf8'));
    assert.equal(detailedFile.mode, 'detailed');
    assert.equal(detailedFile.redaction.manualReviewRequired, true);
    assert.equal(notifications[1].level, 'warning');
    assert.ok(notifications[1].msg.includes('review the file'), 'detailed export must ask for manual review');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  console.log('PASS: anonymize summary/detailed redaction and manual-review notice verified');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
