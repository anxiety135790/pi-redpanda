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
    parseSkillFrontmatter,
    buildSkillCatalog,
    searchSkillCatalog,
  } = await jiti.import('../src/cindy/skill-catalog.ts');
  const {
    EvidenceLedger,
    initEvidenceTracker,
    isVerificationCommand,
  } = await jiti.import('../src/cindy/evidence.ts');
  const {
    parseHexRgb,
    contrastRatio,
    runThemeCheck,
  } = await jiti.import('../src/cindy/theme-check.ts');
  const {
    CINDY_PROMPT_GUIDELINES,
    injectCindyPromptGuidelines,
  } = await jiti.import('../src/cindy/prompt-guardrails.ts');

  // 1. Skill catalog frontmatter & two-stage index
  const sampleSkill = [
    '---',
    'name: sample-skill',
    'description: "Demo skill for testing"',
    '---',
    '',
    '# Body Heading',
    'Step 1',
  ].join('\r\n');
  const parsed = parseSkillFrontmatter(sampleSkill, 'fallback');
  assert.equal(parsed.name, 'sample-skill');
  assert.equal(parsed.description, 'Demo skill for testing');
  assert.equal(parsed.bodyStartLine, 6);

  const multilineSkill = [
    '---',
    'name: multi-skill',
    'description: >',
    '  Line one',
    '  Line two',
    '---',
    '# Body',
  ].join('\n');
  const parsedMulti = parseSkillFrontmatter('\uFEFF' + multilineSkill, 'fallback');
  assert.equal(parsedMulti.name, 'multi-skill');
  assert.equal(parsedMulti.description, 'Line one Line two');
  assert.equal(parsedMulti.bodyStartLine, 7);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'redpanda-cindy-'));
  try {
    const skillsRoot = path.join(tmpDir, 'skills');
    fs.mkdirSync(path.join(skillsRoot, 'alpha-tool'), { recursive: true });
    fs.writeFileSync(path.join(skillsRoot, 'alpha-tool', 'SKILL.md'), sampleSkill, 'utf8');
    const catalogPath = path.join(tmpDir, 'skill-catalog.jsonl');

    const entries = buildSkillCatalog([skillsRoot], catalogPath);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].slug, 'alpha-tool');
    assert.equal(entries[0].bodyStartLine, 6);
    assert.ok(fs.existsSync(catalogPath), 'catalog.jsonl should be written');

    const hits = searchSkillCatalog('demo testing', entries);
    assert.equal(hits.length, 1);
    assert.equal(searchSkillCatalog('nonexistent', entries).length, 0);

    // 2. Evidence ledger (PASS -> STALE on edit, NOT_RUN initially)
    assert.equal(isVerificationCommand('npm run check'), true);
    assert.equal(isVerificationCommand('ls -la'), false);

    const ledger = new EvidenceLedger();
    assert.ok(ledger.formatReport().includes('NOT_RUN'));
    ledger.recordCheck('npm run check', 'PASS', { gitHead: 'abc1234', dirty: false });
    assert.ok(ledger.formatReport().includes('[PASS] npm run check @abc1234'));
    ledger.recordEdit('src/index.ts');
    assert.ok(ledger.formatReport().includes('[STALE] npm run check'));
    ledger.reset();
    assert.ok(ledger.formatReport().includes('NOT_RUN'));

    // 2b. Per-toolCallId ordering & attribution via initEvidenceTracker
    const handlers = new Map();
    const addHandler = (name, fn) => {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
    };
    const runHandlers = async (name, event) => {
      for (const fn of handlers.get(name) || []) await fn(event);
    };
    const trackedLedger = initEvidenceTracker({
      on: addHandler,
      registerCommand: () => {},
    });
    await runHandlers('tool_call', { toolName: 'bash', toolCallId: 'c1', input: { command: 'npm test' } });
    await runHandlers('tool_call', { toolName: 'bash', toolCallId: 'c2', input: { command: 'ls /nonexistent' } });
    await runHandlers('tool_result', { toolName: 'bash', toolCallId: 'c1', isError: false });
    await runHandlers('tool_result', { toolName: 'bash', toolCallId: 'c2', isError: true });
    await runHandlers('tool_call', { toolName: 'edit', toolCallId: 'c3', input: { path: 'src/a.ts' } });
    await runHandlers('tool_result', { toolName: 'edit', toolCallId: 'c3', isError: false });
    await runHandlers('turn_end', { toolResults: [] });
    assert.ok(trackedLedger.formatReport().includes('[STALE] npm test'), 'edit after bash PASS in same turn must mark STALE');

    // Blocked edit (no tool_result, no matched entry in turn_end) must NOT mark PASS as STALE
    await runHandlers('tool_call', { toolName: 'bash', toolCallId: 'c4', input: { command: 'node tests/run.cjs' } });
    await runHandlers('tool_result', { toolName: 'bash', toolCallId: 'c4', isError: false });
    await runHandlers('tool_call', { toolName: 'edit', toolCallId: 'c5', input: { path: 'src/blocked.ts' } });
    await runHandlers('turn_end', { toolResults: [{ toolCallId: 'c4', isError: false }] });
    assert.ok(trackedLedger.formatReport().includes('[PASS] node tests/run.cjs'), 'blocked edit must not invalidate PASS');

    // 3. Theme & contrast validator
    assert.deepEqual(parseHexRgb('#fff'), [255, 255, 255]);
    assert.deepEqual(parseHexRgb('#1a1b26'), [26, 27, 38]);
    assert.deepEqual(parseHexRgb('#7aa2f780'), [122, 162, 247]);
    assert.equal(parseHexRgb('not-hex'), null);
    assert.ok((contrastRatio('#ffffff', '#000000') ?? 0) === 21);

    fs.writeFileSync(
      path.join(tmpDir, 'settings.json'),
      JSON.stringify({ tidy: { messageBorders: { assistant: '#7aa2f7' } } }),
      'utf8',
    );
    const report = runThemeCheck({
      agentDir: tmpDir,
      mascotDir: path.resolve(__dirname, '../src/red-panda-library'),
    });
    assert.equal(report.ok, true);
    assert.equal(report.findings.length, 1);
    assert.equal(report.mascotCount, 16);
    assert.ok(report.unchecked.length >= 2);

    fs.writeFileSync(
      path.join(tmpDir, 'starline.json'),
      JSON.stringify({ customHex: '#zzzzzz' }),
      'utf8',
    );
    const badReport = runThemeCheck({ agentDir: tmpDir, mascotDir: path.resolve(__dirname, '../src/red-panda-library') });
    assert.equal(badReport.ok, false);
    assert.ok(badReport.errors.some(e => e.includes('#zzzzzz')));

    const missingMascotReport = runThemeCheck({ agentDir: tmpDir, mascotDir: path.join(tmpDir, 'missing-mascots') });
    assert.equal(missingMascotReport.ok, false);
    assert.ok(missingMascotReport.errors.some(e => e.includes('Mascot directory does not exist')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 4. Prompt guardrails idempotency
  const guidelines = [];
  injectCindyPromptGuidelines(guidelines);
  assert.equal(guidelines.length, CINDY_PROMPT_GUIDELINES.length);
  injectCindyPromptGuidelines(guidelines);
  assert.equal(guidelines.length, CINDY_PROMPT_GUIDELINES.length);

  console.log('PASS: cindy skill-catalog, evidence ledger, theme-check, and prompt guardrails verified');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
