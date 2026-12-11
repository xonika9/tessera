/** Consistency checks for package.json, the MV3 manifest, locales, and CHANGELOG.md. */

import { parseVersion } from "./calver";
import { REQUIRED_SECTIONS, sectionBody, topReleaseVersion, unreleasedSection } from "./changelog";

export interface PackageInputs {
  packageJson: Record<string, unknown>;
  manifest: Record<string, unknown>;
  changelog: string;
  /** Locale folder name -> parsed `messages.json`. */
  locales: Record<string, Record<string, unknown>>;
}

const PACKAGE_NAME = "tessera";

function versionError(source: string, version: unknown): string | null {
  if (typeof version !== "string") return `${source} version must be a string`;
  try {
    parseVersion(version);
    return null;
  } catch (error) {
    return `${source}: ${(error as Error).message}`;
  }
}

export function checkPackage({
  packageJson,
  manifest,
  changelog,
  locales,
}: PackageInputs): string[] {
  const errors: string[] = [];
  const pkgVersion = packageJson.version;
  const manifestVersion = manifest.version;

  if (packageJson.name !== PACKAGE_NAME) errors.push(`package.json name must be ${PACKAGE_NAME}`);
  for (const [source, version] of [
    ["package.json", pkgVersion],
    ["public/manifest.json", manifestVersion],
  ] as const) {
    const error = versionError(source, version);
    if (error) errors.push(error);
  }
  if (pkgVersion !== manifestVersion) {
    errors.push(
      `Versions differ: package.json=${String(pkgVersion)}, public/manifest.json=${String(manifestVersion)}`,
    );
  }
  if (manifest.manifest_version !== 3)
    errors.push("public/manifest.json must use manifest_version 3");

  try {
    const unreleased = unreleasedSection(changelog);
    for (const heading of REQUIRED_SECTIONS) sectionBody(unreleased, heading);
    const top = topReleaseVersion(changelog);
    if (top !== pkgVersion) {
      errors.push(
        `Top CHANGELOG.md release ${top ?? "(none)"} must match package version ${String(pkgVersion)}`,
      );
    }
  } catch (error) {
    errors.push((error as Error).message);
  }

  const defaultLocale = manifest.default_locale;
  if (typeof defaultLocale !== "string" || !(defaultLocale in locales)) {
    errors.push(`public/_locales/${String(defaultLocale)}/messages.json is missing`);
  }
  const messageKeys = [...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map(
    (m) => m[1] ?? "",
  );
  for (const [locale, messages] of Object.entries(locales)) {
    for (const key of new Set(messageKeys)) {
      if (!(key in messages)) errors.push(`public/_locales/${locale}/messages.json lacks ${key}`);
    }
  }
  return errors;
}
