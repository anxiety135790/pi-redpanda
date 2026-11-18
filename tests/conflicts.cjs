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
    getBorderEditorConflictState,
    disableBorderEditor,
    enableBorderEditor,
  } = await jiti.import('../src/branding/conflicts.ts');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'redpanda-conflicts-'));
  try {
    const extDir = path.join(tmpDir, 'extensions');
    fs.mkdirSync(extDir, { recursive: true });

    assert.equal(getBorderEditorConflictState(tmpDir), 'absent');
    const absentRes = disableBorderEditor(tmpDir);
    assert.equal(absentRes.ok, true);
    assert.equal(absentRes.changed, false);

    const activeFile = path.join(extDir, 'border-status-editor.ts');
    const disabledFile = path.join(extDir, 'border-status-editor.ts.disabled');
    fs.writeFileSync(activeFile, '// dummy', 'utf8');

    assert.equal(getBorderEditorConflictState(tmpDir), 'active');
    const disRes = disableBorderEditor(tmpDir);
    assert.equal(disRes.ok, true);
    assert.equal(disRes.changed, true);
    assert.equal(disRes.state, 'disabled');
    assert.equal(fs.existsSync(activeFile), false);
    assert.equal(fs.existsSync(disabledFile), true);

    // Idempotent second disable
    const disAgain = disableBorderEditor(tmpDir);
    assert.equal(disAgain.ok, true);
    assert.equal(disAgain.changed, false);

    // Restore
    const enRes = enableBorderEditor(tmpDir);
    assert.equal(enRes.ok, true);
    assert.equal(enRes.changed, true);
    assert.equal(enRes.state, 'active');
    assert.equal(fs.existsSync(activeFile), true);
    assert.equal(fs.existsSync(disabledFile), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('PASS: border-status-editor conflict detection and toggle verified');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
