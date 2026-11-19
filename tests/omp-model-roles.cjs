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
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'red-panda-omp-roles-'));
  const prevAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = tempDir;

  try {
    const { initModelRoles } = await jiti.import('../src/omp/model-roles.ts');
    const { updateOmpConfig } = await jiti.import('../src/omp/config.ts');

    const commands = new Map();
    const handlers = new Map();
    const switchedModels = [];
    const notifications = [];

    const models = [
      { provider: 'p1', id: 'slow-model' },
      { provider: 'p1', id: 'smol-model' },
      { provider: 'p2', id: 'backup-model' },
    ];
    let currentModel = models[0];

    const fakePi = {
      on: (name, fn) => {
        if (!handlers.has(name)) handlers.set(name, []);
        handlers.get(name).push(fn);
      },
      registerCommand: (name, def) => commands.set(name, def),
      registerFlag: () => {},
      getFlag: () => undefined,
      setModel: async (m) => {
        switchedModels.push(`${m.provider}/${m.id}`);
        currentModel = m;
        return true;
      },
    };

    const makeCtx = () => ({
      hasUI: true,
      model: currentModel,
      modelRegistry: {
        find: (p, id) => models.find(m => m.provider === p && m.id === id),
        hasConfiguredAuth: () => true,
        getAvailable: () => models,
      },
      ui: {
        notify: (msg, level) => notifications.push({ msg, level }),
      },
    });

    initModelRoles(fakePi);
    const roleCmd = commands.get('role');
    assert.ok(roleCmd, '/role command must be registered');

    await roleCmd.handler('set smol p1/smol-model', makeCtx());
    await roleCmd.handler('prewalk on', makeCtx());
    await roleCmd.handler('fallback on', makeCtx());

    updateOmpConfig(cur => ({
      ...cur,
      modelFallback: {
        ...cur.modelFallback,
        consecutiveErrorsThreshold: 2,
        chains: {
          'p1/slow-model': ['p2/backup-model'],
        },
      },
    }));

    // Prewalk: first edit triggers switch to smol
    for (const fn of handlers.get('tool_call') || []) {
      await fn({ toolName: 'edit', input: {} }, makeCtx());
    }
    assert.deepEqual(switchedModels, ['p1/smol-model']);

    // Switch back to slow-model via /role
    updateOmpConfig(cur => ({
      ...cur,
      modelRoles: { ...cur.modelRoles, slow: 'p1/slow-model' },
    }));
    await roleCmd.handler('slow', makeCtx());
    assert.equal(`${currentModel.provider}/${currentModel.id}`, 'p1/slow-model');

    // Fallback: two consecutive 500s trigger fallback to p2/backup-model
    for (const fn of handlers.get('after_provider_response') || []) {
      await fn({ status: 500, headers: {} }, makeCtx());
      await fn({ status: 500, headers: {} }, makeCtx());
    }
    assert.equal(`${currentModel.provider}/${currentModel.id}`, 'p2/backup-model');
    assert.ok(notifications.some(n => n.msg.includes('Model fallback')));

    console.log('PASS: omp model-roles, prewalk, and fallbackChains verified');
  } finally {
    if (prevAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = prevAgentDir;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch(err => { console.error(err); process.exitCode = 1; });
