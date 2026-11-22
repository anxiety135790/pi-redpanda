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
    let confirmResult = true;
    let confirmCalls = 0;
    const fakeCtx = {
      hasUI: true,
      model: { provider: 'synthetic', id: 'synthetic-model' },
      modelRegistry: registry,
      ui: {
        notify: (msg, type) => notifications.push({ msg, type }),
        confirm: async () => {
          confirmCalls += 1;
          return confirmResult;
        },
      },
    };

    const settingsPath = getDefaultSettingsPath();
    const storePath = getDefaultModelsStorePath();
    const storeText = JSON.stringify({ synthetic: { cached: true } }, null, 2);
    fs.writeFileSync(storePath, storeText, 'utf8');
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
    const originalSettingsText = fs.readFileSync(settingsPath, 'utf8');

    // Preview first: --dry-run must not write or create a backup.
    notifications.length = 0;
    await registeredDef.handler('apply --dry-run', fakeCtx);
    assert.equal(notifications.length, 1);
    assert.ok(notifications[0].msg.includes('Dry run'), notifications[0].msg);
    assert.ok(notifications[0].msg.includes('retry.maxRetries: 1 -> 6'), 'dry run must preview changes');
    assert.equal(fs.readFileSync(settingsPath, 'utf8'), originalSettingsText, 'dry run must not write');
    assert.ok(!fs.existsSync(`${settingsPath}${RESILIENCE_BACKUP_SUFFIX}`), 'dry run must not create a backup');

    // No dialog and no explicit --yes: refuse instead of writing silently.
    notifications.length = 0;
    await registeredDef.handler('apply', { hasUI: false, ui: { notify: (msg, type) => notifications.push({ msg, type }) } });
    assert.equal(notifications[0].type, 'warning');
    assert.ok(notifications[0].msg.includes('--yes'), notifications[0].msg);
    assert.equal(fs.readFileSync(settingsPath, 'utf8'), originalSettingsText, 'unconfirmed apply must not write');

    // Confirmed apply: managed retry fields only, fresh backup first.
    notifications.length = 0;
    confirmCalls = 0;
    confirmResult = true;
    await registeredDef.handler('apply', fakeCtx);
    assert.equal(confirmCalls, 1, 'apply must ask for confirmation before writing');
    assert.equal(notifications.length, 1);
    assert.ok(notifications[0].msg.includes('Applied resilience retry policy'), notifications[0].msg);
    assert.ok(notifications[0].msg.includes('retry.maxRetries: 1 -> 6'), 'changes must be shown');
    assert.ok(notifications[0].msg.includes('Fresh backup:'), 'the actual backup path must be shown');
    const saved = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(saved.retry.enabled, true);
    assert.equal(saved.retry.maxRetries, 6);
    assert.equal(saved.retry.baseDelayMs, 2000);
    assert.equal(saved.retry.provider.maxRetries, 0);
    assert.equal(saved.retry.customRetryField, 'keep-me');
    assert.equal(saved.retry.provider.customProviderField, 'keep-me-too');
    assert.equal(saved.defaultModel, 'synthetic/synthetic-model', 'apply must not repair the default model');
    assert.equal(fs.readFileSync(storePath, 'utf8'), storeText, 'apply must leave the models store untouched');
    assert.equal(
      fs.readFileSync(`${settingsPath}${RESILIENCE_BACKUP_SUFFIX}`, 'utf8'),
      originalSettingsText,
      'backup must be the exact pre-write settings version',
    );

    // Cancelled confirmation leaves settings unchanged.
    fs.writeFileSync(settingsPath, originalSettingsText, 'utf8');
    fs.rmSync(`${settingsPath}${RESILIENCE_BACKUP_SUFFIX}`, { force: true });
    notifications.length = 0;
    confirmResult = false;
    await registeredDef.handler('apply', fakeCtx);
    assert.ok(notifications[0].msg.includes('cancelled'), notifications[0].msg);
    assert.equal(fs.readFileSync(settingsPath, 'utf8'), originalSettingsText, 'cancelled apply must not write');
    confirmResult = true;

    // 3. Idempotent: a second apply does not rewrite the file.
    await registeredDef.handler('apply', fakeCtx);
    const beforeMtime = fs.statSync(settingsPath).mtimeMs;
    notifications.length = 0;
    confirmCalls = 0;
    await registeredDef.handler('apply', fakeCtx);
    assert.equal(notifications.length, 1);
    assert.ok(notifications[0].msg.includes('already up to date'), notifications[0].msg);
    assert.equal(confirmCalls, 0, 'an unchanged plan must not prompt');
    assert.equal(fs.statSync(settingsPath).mtimeMs, beforeMtime, 'idempotent apply must not rewrite settings');

    // 3b. A second apply after an external edit picks up the new version and
    // backs up exactly that version (the old backup cannot stand in for it).
    const externallyEdited = {
      ...saved,
      retry: { ...saved.retry, maxRetries: 2, externalFlag: true },
      userNote: 'external-edit',
    };
    fs.writeFileSync(settingsPath, JSON.stringify(externallyEdited, null, 2), 'utf8');
    const externalText = fs.readFileSync(settingsPath, 'utf8');
    notifications.length = 0;
    confirmCalls = 0;
    await registeredDef.handler('apply', fakeCtx);
    assert.equal(confirmCalls, 1);
    const second = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(second.retry.maxRetries, 6);
    assert.equal(second.retry.externalFlag, true, 'external retry fields are preserved');
    assert.equal(second.userNote, 'external-edit', 'unrelated external settings are preserved');
    assert.equal(
      fs.readFileSync(`${settingsPath}${RESILIENCE_BACKUP_SUFFIX}`, 'utf8'),
      externalText,
      'the fresh backup must contain the externally edited version',
    );

    // 4. Backup failure aborts before the atomic write and leaves store/settings alone.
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
    assert.equal(failed.wrote, false);
    assert.ok(failed.error && failed.error.includes('Backup path is not a file'), failed.error || 'expected backup error');
    assert.equal(fs.readFileSync(settingsPath, 'utf8'), beforeFailure, 'backup failure must leave settings unchanged');
    assert.equal(JSON.parse(beforeFailure).retry.maxRetries, 2);
    assert.equal(fs.readFileSync(storePath, 'utf8'), storeText, 'backup failure must leave the store untouched');

    // 5. Status remains available and names the isolated path.
    notifications.length = 0;
    await registeredDef.handler('', fakeCtx);
    assert.equal(notifications.length, 1);
    assert.ok(notifications[0].msg.includes('Resilience Status'));
    assert.ok(notifications[0].msg.includes(settingsPath));

    console.log('PASS: resilience retry merge, command boundary, fresh backups, isolated paths and confirmation verified');
  } finally {
    if (prevAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = prevAgentDir;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
