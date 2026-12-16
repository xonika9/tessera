/** Validate version sync and package metadata: `bun scripts/check-package.ts`. */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkPackage } from "./release/package-metadata";

const ROOT = resolve(import.meta.dirname, "..");
const readJson = (path: string) =>
  JSON.parse(readFileSync(join(ROOT, path), "utf8")) as Record<string, unknown>;

const localesDir = join(ROOT, "public/_locales");
const locales = Object.fromEntries(
  readdirSync(localesDir).map((locale) => [
    locale,
    readJson(`public/_locales/${locale}/messages.json`),
  ]),
);

const errors = checkPackage({
  packageJson: readJson("package.json"),
  manifest: readJson("public/manifest.json"),
  changelog: readFileSync(join(ROOT, "CHANGELOG.md"), "utf8"),
  locales,
  fileExists: (path) => existsSync(join(ROOT, path)),
});

if (errors.length > 0) {
  for (const error of errors) console.error(`FAIL: ${error}`);
  process.exit(1);
}
console.log(`PASS: package metadata for ${String(readJson("package.json").version)}`);
