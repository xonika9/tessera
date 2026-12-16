/** Consistency checks for package.json, the MV3 manifest, locales, and CHANGELOG.md. */

import { parseVersion } from "./calver";
import { REQUIRED_SECTIONS, sectionBody, topReleaseVersion, unreleasedSection } from "./changelog";

export interface PackageInputs {
  packageJson: Record<string, unknown>;
  manifest: Record<string, unknown>;
  changelog: string;
  /** Locale folder name -> parsed `messages.json`. */
  locales: Record<string, Record<string, unknown>>;
  /** Returns true when a repository-relative path exists. */
  fileExists: (path: string) => boolean;
}

const PACKAGE_NAME = "tessera";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectIconPaths(manifest: Record<string, unknown>): string[] {
  const paths: string[] = [];
  const collect = (value: unknown) => {
    if (typeof value === "string") {
      paths.push(value);
    } else if (isRecord(value)) {
      for (const path of Object.values(value)) {
        if (typeof path === "string") paths.push(path);
      }
    }
  };
  collect(manifest.icons);
  if (isRecord(manifest.action)) collect(manifest.action.default_icon);
  return paths;
}

function collectHtmlPaths(manifest: Record<string, unknown>): string[] {
  const paths: string[] = [];
  if (isRecord(manifest.action) && typeof manifest.action.default_popup === "string") {
    paths.push(manifest.action.default_popup);
  }
  if (
    isRecord(manifest.chrome_url_overrides) &&
    typeof manifest.chrome_url_overrides.newtab === "string"
  ) {
    paths.push(manifest.chrome_url_overrides.newtab);
  }
  return paths;
}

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
  fileExists,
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
      if (!Object.hasOwn(messages, key)) {
        errors.push(`public/_locales/${locale}/messages.json lacks ${key}`);
        continue;
      }
      const entry = messages[key];
      const message =
        isRecord(entry) && Object.hasOwn(entry, "message") ? entry.message : undefined;
      if (typeof message !== "string" || message.trim() === "") {
        errors.push(
          `public/_locales/${locale}/messages.json ${key}.message must be a non-empty string`,
        );
      }
    }
  }

  for (const path of new Set(collectIconPaths(manifest))) {
    if (!fileExists(`public/${path}`)) {
      errors.push(`public/manifest.json references missing icon public/${path}`);
    }
  }
  for (const path of new Set(collectHtmlPaths(manifest))) {
    if (!fileExists(path)) {
      errors.push(`public/manifest.json references missing HTML entry ${path}`);
    }
  }
  return errors;
}
