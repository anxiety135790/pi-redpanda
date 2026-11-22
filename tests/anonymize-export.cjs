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
    normalizeAnonymizedTimestamp,
    redactStructured,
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
    'glpat-' + 'L'.repeat(24),
    'npm_' + 'N'.repeat(36),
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

  // 2. Default export is a whitelisted summary: fixed labels and aggregates only.
  const summary = buildAnonymizedExport({ entries: synthetic }, { detailed: false, cwd, homeDir: home });
  assert.equal(summary.mode, 'summary');
  assert.equal(summary.redaction.manualReviewRequired, false);
  assert.equal(summary.session.entryCount, synthetic.length);
  assert.equal(summary.session.entriesByType.session, 1);
  assert.equal(summary.session.entriesByType.message, 4);
  assert.equal(summary.session.messagesByRole.user, 1);
  assert.equal(summary.session.messagesByRole.assistant, 2);
  assert.equal(summary.session.messagesByRole.toolResult, 1);
  assert.equal(summary.session.modelCount, 1, 'only an aggregate model count may leave the summary');
  assert.equal(summary.session.toolCallCount, 1, 'only an aggregate tool-call count may leave the summary');
  assert.equal(summary.session.usage.inputTokens, 10);
  assert.equal(summary.session.firstTimestamp, '2026-01-01T00:00:00.000Z');
  assert.equal(summary.session.lastTimestamp, '2026-01-01T00:00:04.000Z');
  const summaryText = JSON.stringify(summary);
  assert.ok(!summaryText.includes('Please check'), 'summary must not include message content');
  assert.ok(!summaryText.includes('not-a-real-key-body'), 'summary must not include key body');
  assert.ok(!summaryText.includes('synthetic-provider'), 'summary must not include provider names');
  assert.ok(!summaryText.includes('synthetic-model'), 'summary must not include model names');
  assert.ok(!summaryText.includes('"bash"'), 'summary must not include tool names');
  for (const secret of secrets) {
    assert.ok(!summaryText.includes(secret), 'summary must not include credentials');
  }

  // Unknown labels collapse into safe aggregate buckets; bad timestamps are omitted.
  const unknownSummary = buildAnonymizedExport(
    {
      entries: [
        { type: 'mystery-' + 'Q'.repeat(8), timestamp: 'not-a-date', message: { role: 'intruder', toolName: 'weird-tool' } },
        { type: 'message', timestamp: '2026-01-01T01:02:03+02:00', message: { role: 'assistant' } },
      ],
    },
    { detailed: false, cwd, homeDir: home },
  );
  assert.equal(unknownSummary.session.entriesByType.other, 1);
  assert.equal(unknownSummary.session.messagesByRole.other, 1);
  assert.equal(unknownSummary.session.firstTimestamp, '2025-12-31T23:02:03.000Z', 'timestamps are normalized to UTC ISO');
  assert.ok(!JSON.stringify(unknownSummary).includes('mystery-'), 'unknown entry labels are not echoed');
  assert.ok(!JSON.stringify(unknownSummary).includes('weird-tool'), 'tool names are not echoed');
  assert.equal(normalizeAnonymizedTimestamp('not-a-date'), undefined);
  assert.equal(normalizeAnonymizedTimestamp({ timestamp: '2026-01-01' }), undefined);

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

  // 3b. Structured keys and values are redacted without corrupting the object.
  const structuredInput = {
    apiKey: 'synthetic-value-not-a-secret',
    nested: { ['glpat-' + 'K'.repeat(24)]: 'ordinary synthetic text', normal: 'keep-me' },
    list: [{ token: 'synthetic-token-value' }, 'plain'],
    count: 3,
  };
  const structuredSnapshot = JSON.parse(JSON.stringify(structuredInput));
  const redacted = redactStructured(structuredInput, { homeDir: home, cwd });
  assert.deepEqual(structuredInput, structuredSnapshot, 'redaction must not mutate the source object');
  assert.equal(redacted.apiKey, '<REDACTED_APIKEY>', 'sensitive key values stay marked');
  assert.equal(redacted.nested.normal, 'keep-me', 'non-sensitive keys and values are preserved');
  assert.equal(redacted.list.length, 2, 'array shape is preserved');
  assert.equal(redacted.list[0].token, '<REDACTED_TOKEN>');
  assert.equal(redacted.count, 3, 'non-string scalars are preserved');
  const redactedText = JSON.stringify(redacted);
  assert.ok(!redactedText.includes('glpat-'), 'credential-looking structured keys are anonymized');
  assert.ok(!redactedText.includes('synthetic-value-not-a-secret'), 'sensitive values are replaced');

  // 3c. An unparsed source never exports a raw transcript.
  const unparsed = buildAnonymizedExport(
    { entries: undefined, unparsedSource: true },
    { detailed: true, cwd, homeDir: home },
  );
  assert.deepEqual(unparsed.entries, []);
  assert.equal(unparsed.redaction.unparsedSourceOmitted, true);
  assert.ok(!('rawText' in unparsed), 'no raw transcript field may be exported');
  assert.ok(!JSON.stringify(unparsed).includes('synthetic raw transcript'));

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
    const summaryFileText = fs.readFileSync(summaryPath, 'utf8');
    const summaryFile = JSON.parse(summaryFileText);
    assert.equal(summaryFile.mode, 'summary');
    assert.ok(!summaryFileText.includes('Please check'));
    assert.ok(!summaryFileText.includes('synthetic-provider'), 'default summary must not name the provider');
    assert.ok(!summaryFileText.includes('synthetic-model'), 'default summary must not name the model');
    assert.equal(notifications[0].level, 'info');

    const detailedPath = path.join(tempDir, 'detailed.json');
    await anonymize.handler(`--detailed ${detailedPath}`, ctx);
    const detailedFile = JSON.parse(fs.readFileSync(detailedPath, 'utf8'));
    assert.equal(detailedFile.mode, 'detailed');
    assert.equal(detailedFile.redaction.manualReviewRequired, true);
    assert.equal(notifications[1].level, 'warning');
    assert.ok(notifications[1].msg.includes('review the file'), 'detailed export must ask for manual review');

    // A similarly named output path is not the --detailed option.
    await anonymize.handler('--detailed-notes.json', ctx);
    const dashedPath = path.join(tempDir, '--detailed-notes.json');
    assert.equal(JSON.parse(fs.readFileSync(dashedPath, 'utf8')).mode, 'summary');
    await anonymize.handler('detailed-output.json', ctx);
    assert.equal(JSON.parse(fs.readFileSync(path.join(tempDir, 'detailed-output.json'), 'utf8')).mode, 'summary');

    // An unparsable session file must not export the raw transcript.
    const brokenSession = path.join(tempDir, 'synthetic-session.jsonl');
    fs.writeFileSync(brokenSession, 'not json\nsynthetic raw transcript\n', 'utf8');
    const brokenCtx = {
      cwd: tempDir,
      sessionManager: { getSessionFile: () => brokenSession },
      ui: { notify: (msg, level) => notifications.push({ msg, level }) },
    };
    const brokenOut = path.join(tempDir, 'unparsed.json');
    await anonymize.handler(`--detailed ${brokenOut}`, brokenCtx);
    const brokenText = fs.readFileSync(brokenOut, 'utf8');
    const brokenFile = JSON.parse(brokenText);
    assert.equal(brokenFile.mode, 'detailed');
    assert.equal(brokenFile.redaction.unparsedSourceOmitted, true);
    assert.ok(!('rawText' in brokenFile), 'unparsed raw transcript must not be exported');
    assert.ok(!brokenText.includes('synthetic raw transcript'), 'unparsed content must not leak');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  console.log('PASS: anonymize summary/detailed redaction and manual-review notice verified');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
