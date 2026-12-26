#!/usr/bin/env node
/**
 * Offline upstream version check script for Red Panda (Vendored Architecture).
 *
 * Checks official releases on npm for pi-starline and pi-tidy against
 * the vendored baselines in src/starline and src/tidy, and checks the pinned
 * Pi host runtime (`@earendil-works/pi-coding-agent`) in devDependencies
 * against its latest release.
 *
 * A vendored baseline is a fork snapshot, not a copy: `[UPDATE AVAILABLE]`
 * means upstream published something newer than the snapshot, and each release
 * has to be reviewed for what is portable into Red Panda's own customizations
 * (see docs/ATTRIBUTION.md, "Vendored baselines and upstream drift").
 *
 * Usage: node scripts/check-upstream.mjs [--json]
 */

import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const json = process.argv.includes("--json");

const VENDORED_PACKAGES = [
  {
    name: "pi-starline",
    vendoredVersion: "0.12.0",
    syncedThrough: "0.15.0",
    repo: "https://github.com/Andy8647/pi-starline",
    location: "src/starline",
  },
  {
    name: "pi-tidy",
    vendoredVersion: "0.9.5",
    syncedThrough: "0.14.1",
    repo: "https://github.com/Andy8647/pi-tidy",
    location: "src/tidy",
  },
];

/** The Pi release the extension is typechecked and tested against. */
const HOST_PACKAGE = "@earendil-works/pi-coding-agent";

function latestVersion(name) {
  try {
    const raw = execSync(`npm view ${name} version --json`, {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 10000,
    });
    return { latest: JSON.parse(raw.trim()) };
  } catch (err) {
    return { error: err?.message || String(err) };
  }
}

function declaredHostVersion() {
  try {
    const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf-8"));
    const pin = manifest.devDependencies?.[HOST_PACKAGE];
    return typeof pin === "string" ? pin : undefined;
  } catch {
    return undefined;
  }
}

const vendored = VENDORED_PACKAGES.map((pkg) => {
  const { latest, error } = latestVersion(pkg.name);
  return {
    ...pkg,
    latest,
    error,
    // The fork snapshot never moves; what moves is how far upstream releases have
    // been reviewed and cherry-picked into it (docs/ATTRIBUTION.md).
    upToDate: latest === pkg.syncedThrough,
  };
});

const declared = declaredHostVersion();
const hostQuery = latestVersion(HOST_PACKAGE);
const host = {
  name: HOST_PACKAGE,
  declared,
  latest: hostQuery.latest,
  error: hostQuery.error,
  upToDate: declared !== undefined && declared === hostQuery.latest,
};

if (json) {
  console.log(JSON.stringify({ vendored, host }, null, 2));
  process.exit(0);
}

console.log("=== Red Panda Upstream Version Check (Vendored Mode) ===");
console.log("Architecture: Local Vendored Core with selective upstream syncing\n");

console.log("Vendored extensions:");
for (const pkg of vendored) {
  process.stdout.write(`  Checking ${pkg.name} ... `);
  if (pkg.error) {
    console.log(`[FAILED] Could not query npm registry (${pkg.error})`);
    continue;
  }
  if (pkg.upToDate) {
    console.log(
      `[SYNCED] (Fork baseline: v${pkg.vendoredVersion}, Synced through: v${pkg.syncedThrough}, Latest: v${pkg.latest})`,
    );
    continue;
  }
  console.log("[UPDATE AVAILABLE]");
  console.log(`    - Fork baseline:     v${pkg.vendoredVersion} (in ${pkg.location})`);
  console.log(`    - Synced through:    v${pkg.syncedThrough}`);
  console.log(`    - Latest published:  v${pkg.latest}`);
  console.log(`    - Upstream repo:     ${pkg.repo}`);
  console.log(`    - Tip: review the diff with: git diff v${pkg.syncedThrough}..v${pkg.latest}`);
}

console.log("\nPi host runtime (devDependencies, used for typecheck and tests):");
process.stdout.write(`  Checking ${host.name} ... `);
if (host.error) {
  console.log(`[FAILED] Could not query npm registry (${host.error})`);
} else if (host.declared === undefined) {
  console.log(`[MISSING] Not declared in devDependencies (latest: v${host.latest})`);
} else if (host.upToDate) {
  console.log(`[UP TO DATE] (Declared: v${host.declared}, Latest: v${host.latest})`);
} else {
  console.log(`[UPDATE AVAILABLE] (Declared: v${host.declared}, Latest: v${host.latest})`);
  console.log("    - Bump the devDependency, then run `npm run check` to catch API changes.");
}

console.log("\nNote: a vendored baseline is a fork snapshot with Red Panda's own");
console.log("customizations; an upstream release is reviewed and cherry-picked, not");
console.log("copied wholesale. See docs/ATTRIBUTION.md for what has been synced.");
console.log("\nDone.");
