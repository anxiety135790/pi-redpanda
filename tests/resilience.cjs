const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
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
    initResilience,
    mergeManagedRetrySettings,
    describeRetryChanges,
    applyResilienceSettings,
    RESILIENCE_BACKUP_SUFFIX,
  } = await jiti.import('../src/resilience.ts');
  const { getDefaultSettingsPath, getDefaultModelsStorePath } = await jiti.import('../src/model-health.ts');
  assert.equal(typeof initResilience, 'function');

  const prevAgentDir = process.env.PI_CODING_AGENT_DIR;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'red-panda-resilience-'));
  process.env.PI_CODING_AGENT_DIR = tempDir;
  try {
    // 1. Unified Pi user-directory resolution honours PI_CODING_AGENT_DIR.
    assert.equal(getDefaultSettingsPath(), path.join(tempDir, 'settings.json'));
    assert.equal(getDefaultModelsStorePath(), path.join(tempDir, 'models-store.json'));

    // 2. Merge only managed retry/provider fields.
    const merged = mergeManagedRetrySettings({
      enabled: false,
      maxRetries: 1,
      baseDelayMs: 1,
      customRetryField: 'keep-me',
      provider: { maxRetries: 9, customProviderField: 'keep-me-too' },
    });
    assert.equal(merged.enabled, true);
    assert.equal(merged.maxRetries, 6);
    assert.equal(merged.baseDelayMs, 2000);
    assert.equal(merged.customRetryField, 'keep-me');
    assert.equal(merged.provider.maxRetries, 0);
    assert.equal(merged.provider.customProviderField, 'keep-me-too');
    assert.deepEqual(describeRetryChanges({ maxRetries: 1 }, { maxRetries: 6 }), ['retry.maxRetries: 1 -> 6']);

    let registeredCommand = null;
    let registeredDef = null;
    initResilience({
      registerCommand: (name, def) => {
        registeredCommand = name;
        registeredDef = def;
      },
    });
    assert.equal(registeredCommand, 'resilience');
    assert.equal(typeof registeredDef.handler, 'function');

    const notifications = [];
    const registry = {
      find: (provider, id) => (provider === 'synthetic' && id === 'synthetic-model' ? { provider, id } : undefined),
      hasConfiguredAuth: () => true,
      getAvailable: () => [{ provider: 'synthetic', id: 'synthetic-model' }],
      getAll: () => [{ provider: 'synthetic', id: 'synthetic-model' }],
      getError: () => undefined,
    };
    const fakeCtx = {
      hasUI: true,
      model: { provider: 'synthetic', id: 'synthetic-model' },
      modelRegistry: registry,
      ui: {
        notify: (msg, type) => notifications.push({ msg, type }),
      },
    };

    const settingsPath = getDefaultSettingsPath();
    fs.writeFileSync(
      settingsPath,
      JSON.stringify({
        defaultProvider: 'synthetic',
        defaultModel: 'synthetic/synthetic-model',
        retry: {
          enabled: false,
          maxRetries: 1,
          baseDelayMs: 1,
          customRetryField: 'keep-me',
          provider: { maxRetries: 9, customProviderField: 'keep-me-too' },
        },
      }, null, 2),
      'utf8',
    );

    notifications.length = 0;
    await registeredDef.handler('apply', fakeCtx);
    assert.equal(notifications.length, 1);
    assert.ok(notifications[0].msg.includes('Applied resilience retry policy'), notifications[0].msg);
    assert.ok(notifications[0].msg.includes('retry.maxRetries: 1 -> 6'), 'changes must be shown');
    assert.ok(notifications[0].msg.includes('Backup:'), 'backup path must be shown');
    const saved = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(saved.retry.enabled, true);
    assert.equal(saved.retry.maxRetries, 6);
    assert.equal(saved.retry.baseDelayMs, 2000);
    assert.equal(saved.retry.provider.maxRetries, 0);
    assert.equal(saved.retry.customRetryField, 'keep-me');
    assert.equal(saved.retry.provider.customProviderField, 'keep-me-too');
    assert.equal(saved.defaultModel, 'synthetic-model', 'apply uses the existing fix-model repair');
    assert.ok(fs.existsSync(`${settingsPath}${RESILIENCE_BACKUP_SUFFIX}`), 'backup must exist before the write');

    // 3. Idempotent: a second apply does not rewrite the file.
    const beforeMtime = fs.statSync(settingsPath).mtimeMs;
    notifications.length = 0;
    await registeredDef.handler('apply', fakeCtx);
    assert.equal(notifications.length, 1);
    assert.ok(notifications[0].msg.includes('already up to date'), notifications[0].msg);
    assert.equal(fs.statSync(settingsPath).mtimeMs, beforeMtime, 'idempotent apply must not rewrite settings');

    // 4. Backup failure aborts before the atomic write.
    fs.rmSync(`${settingsPath}${RESILIENCE_BACKUP_SUFFIX}`, { force: true });
    fs.mkdirSync(`${settingsPath}${RESILIENCE_BACKUP_SUFFIX}`);
    fs.writeFileSync(
      settingsPath,
      JSON.stringify({ retry: { enabled: false, maxRetries: 2 } }, null, 2),
      'utf8',
    );
    const beforeFailure = fs.readFileSync(settingsPath, 'utf8');
    const failed = applyResilienceSettings(settingsPath);
    assert.equal(failed.changed, false);
    assert.ok(failed.error && failed.error.includes('Backup path is not a file'), failed.error || 'expected backup error');
    assert.equal(fs.readFileSync(settingsPath, 'utf8'), beforeFailure, 'backup failure must leave settings unchanged');
    assert.equal(JSON.parse(beforeFailure).retry.maxRetries, 2);

    // 5. Status remains available and names the isolated path.
    notifications.length = 0;
    await registeredDef.handler('', fakeCtx);
    assert.equal(notifications.length, 1);
    assert.ok(notifications[0].msg.includes('Resilience Status'));
    assert.ok(notifications[0].msg.includes(settingsPath));

    console.log('PASS: resilience retry merge, isolated paths, idempotence and backup failure verified');
  } finally {
    if (prevAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = prevAgentDir;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
