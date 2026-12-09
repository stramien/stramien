#!/usr/bin/env node
// Keeps every manifest in the repository on one version for a release.
//
//   node scripts/release-versions.mjs sync         Copy the version of the public packages to the
//                                                  root package.json and the demos in apps/. Run by
//                                                  `pnpm release:version` after `changeset version`,
//                                                  which bumps only the @stramien/* packages.
//   node scripts/release-versions.mjs check <tag>  Fail unless <tag> is v<version> for the root,
//                                                  every package and every demo, and every internal
//                                                  @stramien/* range uses the workspace: protocol.
//                                                  Run by .github/workflows/publish.yml before it
//                                                  publishes. Node built-ins only: it runs before
//                                                  `pnpm install`.
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dependencyFields = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

/**
 * Reads the root manifest and every manifest under packages/ and apps/.
 * @param {string} root Repository root.
 * @returns {{ path: string, file: string, manifest: Record<string, any> }[]} `path` is relative
 *   to the root; the root manifest comes first.
 */
export function readManifests(root) {
  const paths = ['package.json'];
  for (const dir of ['packages', 'apps']) {
    if (!existsSync(join(root, dir))) continue;
    for (const name of readdirSync(join(root, dir)).sort()) {
      const path = `${dir}/${name}/package.json`;
      if (existsSync(join(root, path))) paths.push(path);
    }
  }
  return paths.map((path) => {
    const file = join(root, path);
    return { path, file, manifest: JSON.parse(readFileSync(file, 'utf8')) };
  });
}

/**
 * The version every public package is on. Throws when they disagree, which means the changesets
 * `fixed` group was bypassed.
 * @param {ReturnType<typeof readManifests>} manifests
 * @returns {string}
 */
function packageVersion(manifests) {
  const published = manifests.filter((m) => m.path.startsWith('packages/') && !m.manifest.private);
  if (published.length === 0) throw new Error('No public packages found under packages/');
  const version = published[0].manifest.version;
  if (published.some((m) => m.manifest.version !== version)) {
    const list = published.map((m) => `${m.manifest.name}@${m.manifest.version}`).join(', ');
    throw new Error(`The public packages are not on one version: ${list}`);
  }
  return version;
}

/**
 * Sets the root manifest and the private manifests (the demos) to the version of the public
 * packages. Only the top-level `"version"` line changes, so the formatting of each file is kept.
 * @param {string} root Repository root.
 * @returns {string} The version written.
 */
export function syncVersions(root) {
  const manifests = readManifests(root);
  const version = packageVersion(manifests);
  for (const { file, manifest } of manifests) {
    if (manifest.version === version) continue;
    const text = readFileSync(file, 'utf8');
    const updated = text.replace(/^( {2}"version":\s*")[^"]*(")/m, `$1${version}$2`);
    if (updated === text) throw new Error(`No "version" field to update in ${file}`);
    writeFileSync(file, updated);
  }
  return version;
}

/**
 * Checks a release tag against every manifest.
 * @param {string} root Repository root.
 * @param {string} tag The release tag, for example `v0.21.0`.
 * @returns {string[]} One message per problem; empty when the release may be published.
 */
export function checkVersions(root, tag) {
  const errors = [];
  for (const { path, manifest } of readManifests(root)) {
    if (tag !== `v${manifest.version}`) {
      errors.push(`Tag ${tag} does not match ${path} version ${manifest.version}`);
    }
    for (const field of dependencyFields) {
      for (const [name, range] of Object.entries(manifest[field] ?? {})) {
        if (!name.startsWith('@stramien/') || String(range).startsWith('workspace:')) continue;
        errors.push(
          `${path}: ${field}["${name}"] is "${range}"; use "workspace:^" so pnpm writes the range on publish`,
        );
      }
    }
  }
  return errors;
}

function main([command, tag]) {
  const root = process.cwd();
  if (command === 'sync') {
    console.log(`Set the root and the demos to ${syncVersions(root)}`);
    return 0;
  }
  if (command === 'check' && tag) {
    const errors = checkVersions(root, tag);
    for (const error of errors) console.error(`::error::${error}`);
    if (errors.length === 0) console.log(`Every manifest is on ${tag.slice(1)}`);
    return errors.length === 0 ? 0 : 1;
  }
  console.error('Usage: node scripts/release-versions.mjs sync | check <tag>');
  return 2;
}

// Node resolves symlinks in import.meta.url, so compare with the real path of the script argument
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
