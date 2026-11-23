#!/usr/bin/env node
/**
 * Offline upstream version check script for Red Panda (Vendored Architecture).
 *
 * Checks official releases on npm for pi-starline and pi-tidy against
 * the vendored baselines in src/starline and src/tidy.
 */

import { execSync } from "node:child_process";

const VENDORED_PACKAGES = [
  {
    name: "pi-starline",
    vendoredVersion: "0.12.0",
    repo: "https://github.com/Andy8647/pi-starline",
    location: "src/starline",
  },
  {
    name: "pi-tidy",
    vendoredVersion: "0.9.5",
    repo: "https://github.com/Andy8647/pi-tidy",
    location: "src/tidy",
  },
];

console.log("=== Red Panda Upstream Version Check (Vendored Mode) ===");
console.log("Architecture: Local Vendored Core with selective upstream syncing\n");

for (const pkg of VENDORED_PACKAGES) {
  process.stdout.write(`Checking ${pkg.name} ... `);
  try {
    const raw = execSync(`npm view ${pkg.name} version --json`, {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 10000,
    });
    const latest = JSON.parse(raw.trim());
    if (latest === pkg.vendoredVersion) {
      console.log(`[UP TO DATE] (Vendored: v${pkg.vendoredVersion}, Latest: v${latest})`);
    } else {
      console.log(`[UPDATE AVAILABLE]`);
      console.log(`  - Vendored baseline: v${pkg.vendoredVersion} (in ${pkg.location})`);
      console.log(`  - Latest published:  v${latest}`);
      console.log(`  - Upstream repo:     ${pkg.repo}`);
      console.log(`  - Tip: To sync a feature, inspect diff with: git diff v${pkg.vendoredVersion}..v${latest}`);
    }
  } catch (err) {
    console.log(`[FAILED] Could not query npm registry (${err?.message || err})`);
  }
}
console.log("\nDone.");
