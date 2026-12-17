#!/usr/bin/env node
// Copies the repository's CHANGELOG.md into a package, so the published package carries the
// release notes (an install from a mirror has no access to the repository).
// Usage: node scripts/copy-changelog.mjs <destination file>
import { copyFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const destination = process.argv[2];
if (!destination) {
  console.error('Usage: node scripts/copy-changelog.mjs <destination file>');
  process.exit(1);
}
copyFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../CHANGELOG.md'), destination);
