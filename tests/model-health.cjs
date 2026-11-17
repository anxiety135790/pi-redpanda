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

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'red-panda-model-health-'));
}

async function main() {
  const {
    diagnoseDefaultModel,
    diagnoseModelSwitchFailure,
    checkAndRepairDefaultModelOnStartup,
    fixDefaultModelSetting,
    findStaleStoreProviders,
  } = await jiti.import('../src/model-health.ts');
  const { setModelSwitcher, modelPickerContent } = await jiti.import('../src/starline/pill-actions.ts');

  const hydrogen = { provider: 'magpie-nous', id: 'agy-cli/gemini-4-hydrogen' };
  const solar = { provider: 'magpie-nous', id: 'nous/upstage/solar-mini4:free' };
  const noAuthModel = { provider: 'magpie-gcloud', id: 'group/gpt-6-sol' };

  const registry = {
    find: (provider, id) => [hydrogen, solar, noAuthModel].find(m => m.provider === provider && m.id === id),
    hasConfiguredAuth: m => m.provider === 'magpie-nous',
    getAvailable: () => [hydrogen, solar],
    getAll: () => [hydrogen, solar, noAuthModel],
    getError: () => undefined,
  };

  // 1. Diagnose states
  assert.equal(diagnoseDefaultModel({}, registry).status, 'unset');
  assert.equal(
    diagnoseDefaultModel({ defaultProvider: 'magpie-nous', defaultModel: 'agy-cli/gemini-4-hydrogen' }, registry).status,
    'ok',
  );
  const prefixed = diagnoseDefaultModel(
    { defaultProvider: 'magpie-nous', defaultModel: 'magpie-nous/agy-cli/gemini-4-hydrogen' },
    registry,
  );
  assert.equal(prefixed.status, 'prefixed');
  assert.equal(prefixed.fixedDefaultModel, 'agy-cli/gemini-4-hydrogen');

  const missing = diagnoseDefaultModel(
    { defaultProvider: 'magpie-nous', defaultModel: 'antigravity/gemini-3.5-flash-lite' },
    registry,
  );
  assert.equal(missing.status, 'missing');
  assert.equal(missing.availableCount, 2);

  const noAuth = diagnoseDefaultModel(
    { defaultProvider: 'magpie-gcloud', defaultModel: 'group/gpt-6-sol' },
    registry,
  );
  assert.equal(noAuth.status, 'no-auth');

  // 2. Startup auto-repair for redundant prefix + session model switch
  const dir = makeTempDir();
  try {
    const settingsPath = path.join(dir, 'settings.json');
    fs.writeFileSync(
      settingsPath,
      JSON.stringify({
        defaultProvider: 'magpie-nous',
        defaultModel: 'magpie-nous/agy-cli/gemini-4-hydrogen',
      }, null, 2),
      'utf8',
    );

    const switchedTo = [];
    const notifications = [];
    const res = await checkAndRepairDefaultModelOnStartup(
      {
        setModel: async (m) => {
          switchedTo.push(m);
          return true;
        },
      },
      {
        hasUI: true,
        ui: { notify: (msg, level) => notifications.push({ msg, level }) },
        model: solar,
        modelRegistry: registry,
      },
      { settingsPath },
    );

    assert.equal(res.repairedPrefix, true);
    assert.equal(res.switchedModel, true);
    assert.equal(switchedTo.length, 1);
    assert.equal(switchedTo[0].id, 'agy-cli/gemini-4-hydrogen');
    const saved = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(saved.defaultModel, 'agy-cli/gemini-4-hydrogen');
    assert.ok(fs.existsSync(`${settingsPath}.bak-redpanda-model-fix`));
    assert.equal(notifications[0].level, 'info');

    // 3. Startup warning when default model is missing upstream
    fs.writeFileSync(
      settingsPath,
      JSON.stringify({
        defaultProvider: 'magpie-nous',
        defaultModel: 'antigravity/gemini-3.5-flash-lite',
      }, null, 2),
      'utf8',
    );
    const missingNotifications = [];
    const missingRes = await checkAndRepairDefaultModelOnStartup(
      { setModel: async () => true },
      {
        hasUI: true,
        ui: { notify: (msg, level) => missingNotifications.push({ msg, level }) },
        model: solar,
        modelRegistry: registry,
      },
      { settingsPath },
    );
    assert.equal(missingRes.diagnosis.status, 'missing');
    assert.equal(missingNotifications.length, 1);
    assert.equal(missingNotifications[0].level, 'warning');
    assert.ok(missingNotifications[0].msg.includes('antigravity/gemini-3.5-flash-lite'));
    assert.ok(missingNotifications[0].msg.includes('magpie-nous/nous/upstage/solar-mini4:free'));

    // 4. fixDefaultModelSetting + stale models-store.json cleanup
    const storePath = path.join(dir, 'models-store.json');
    fs.writeFileSync(
      storePath,
      JSON.stringify({
        'magpie-nous': { models: [hydrogen] },
        'stale-provider': { models: [{ provider: 'stale-provider', id: 'old' }] },
      }, null, 2),
      'utf8',
    );
    assert.deepEqual(
      findStaleStoreProviders(JSON.parse(fs.readFileSync(storePath, 'utf8')), registry),
      ['stale-provider'],
    );
    const fixed = fixDefaultModelSetting(
      { model: hydrogen, modelRegistry: registry },
      { settingsPath, modelsStorePath: storePath },
    );
    assert.equal(fixed.ok, true);
    assert.ok(fixed.message.includes('stale-provider'));
    const fixedSettings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(fixedSettings.defaultProvider, 'magpie-nous');
    assert.equal(fixedSettings.defaultModel, 'agy-cli/gemini-4-hydrogen');
    const fixedStore = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    assert.deepEqual(Object.keys(fixedStore), ['magpie-nous']);

    // 5. Corrupt settings.json is not overwritten
    fs.writeFileSync(settingsPath, '{ bad json', 'utf8');
    const corruptNotifications = [];
    await checkAndRepairDefaultModelOnStartup(
      { setModel: async () => true },
      {
        hasUI: true,
        ui: { notify: (msg, level) => corruptNotifications.push({ msg, level }) },
        model: solar,
        modelRegistry: registry,
      },
      { settingsPath },
    );
    assert.equal(corruptNotifications.length, 1);
    assert.equal(corruptNotifications[0].level, 'warning');
    assert.equal(fs.readFileSync(settingsPath, 'utf8'), '{ bad json');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // 6. Switch error diagnostics in pill-actions
  assert.match(
    diagnoseModelSwitchFailure({ provider: 'magpie-nous', id: 'gone' }, registry) || '',
    /no longer registered/,
  );
  assert.match(
    diagnoseModelSwitchFailure(noAuthModel, registry) || '',
    /no configured auth/,
  );

  const switchErrors = [];
  setModelSwitcher(async () => {
    throw new Error('No API key for magpie-gcloud');
  });
  const pickerCtx = {
    hasUI: true,
    ui: { notify: (msg, level) => switchErrors.push({ msg, level }) },
    model: hydrogen,
    scopedModels: [{ model: hydrogen }, { model: noAuthModel }],
    modelRegistry: registry,
  };
  const bubble = modelPickerContent(pickerCtx);
  const targetLine = bubble.body.find(item => typeof item === 'object' && item.text.includes('group/gpt-6-sol'));
  assert.ok(targetLine && typeof targetLine.onSelect === 'function');
  targetLine.onSelect();
  await new Promise(r => setTimeout(r, 10));
  setModelSwitcher(undefined);
  assert.equal(switchErrors.length, 1);
  assert.equal(switchErrors[0].level, 'error');
  assert.ok(switchErrors[0].msg.includes('No API key for magpie-gcloud'));

  console.log('PASS: model health validation, prefix repair, stale store cleanup, and switch error diagnostics verified');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
