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
  const { readPublishedVersionForCwd } = await jiti.import('../src/starline/package-summary.ts');

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'red-panda-package-cache-'));
  const originalFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = async () => {
    fetches += 1;
    return {
      ok: true,
      json: async () => ({ version: '1.0.0' }),
    };
  };
  try {
    const dirs = [];
    for (let i = 0; i < 33; i += 1) {
      const dir = path.join(tempDir, `project-${i}`);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: `synthetic-pkg-${i}` }), 'utf8');
      dirs.push(dir);
    }

    for (const dir of dirs) {
      const published = await readPublishedVersionForCwd(dir);
      assert.equal(published.version, '1.0.0');
    }
    assert.equal(fetches, 33, 'each uncached directory fetches once');

    // The first directory was evicted by the 32-entry cap, so it fetches again.
    await readPublishedVersionForCwd(dirs[0]);
    assert.equal(fetches, 34, 'oldest npm cache entries must be evicted at capacity');

    // A recently used directory is still a cache hit.
    await readPublishedVersionForCwd(dirs[32]);
    assert.equal(fetches, 34, 'recent npm cache entries must remain cached');
  } finally {
    globalThis.fetch = originalFetch;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  console.log('PASS: npm published-version cache capacity eviction verified');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
