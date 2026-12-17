// Checks the documentation that ships inside the @stramien packages. An install from a mirror
// has no access to the repository, so every package must carry its docs, and every link in
// them must work in node_modules: to a file that is there, and to a heading that is in it.
//
// check-packages.mjs runs it on the packed tarballs, installed side by side in a scratch
// node_modules/@stramien, which is where links such as ../core/docs/guides.md resolve.
// scripts/tests/check-package-docs.test.ts also runs it on packages/ in the repository.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

/** The files each package must ship, relative to its root (CHANGELOG.md is copied by the build). */
export const REQUIRED_DOCS = {
  core: [
    'README.md',
    'llms.txt',
    'CHANGELOG.md',
    'docs/api.md',
    'docs/guides.md',
    'docs/theming.md',
    'docs/coming-from-another-grid.md',
  ],
  charts: ['README.md', 'llms.txt', 'CHANGELOG.md', 'docs/charts.md'],
  react: ['README.md', 'llms.txt', 'CHANGELOG.md'],
  vue: ['README.md', 'llms.txt', 'CHANGELOG.md'],
  angular: ['README.md', 'llms.txt', 'CHANGELOG.md'],
};

// Docs that must be read in the package, not on the repository's site (which shows main, not
// the installed version, and which a closed network cannot reach)
const REPO_FILE_LINK = /^https?:\/\/github\.com\/stramien\/stramien\/blob\//;

/** Markdown with fenced code blocks and inline code removed, so code is not read as links. */
function withoutCode(markdown) {
  return markdown.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '').replace(/`[^`\n]*`/g, '');
}

/** The anchor a heading gets on GitHub and npm: lower case, punctuation dropped, spaces as `-`. */
export function headingSlug(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/** Every anchor in a markdown file, with `-1`, `-2` for a heading that repeats. */
export function anchorsOf(markdown) {
  const anchors = new Set();
  const seen = new Map();
  const text = markdown.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '');
  for (const match of text.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const slug = headingSlug(match[1].replace(/`/g, ''));
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    anchors.add(count === 0 ? slug : `${slug}-${count}`);
  }
  return anchors;
}

/** Every link target in a markdown (or llms.txt) file. */
export function linksOf(markdown) {
  return [
    ...withoutCode(markdown).matchAll(/\]\(\s*(?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\s*\)/g),
  ].map((match) => match[1] ?? match[2]);
}

/** The files of a package whose links are checked: its top-level docs and everything in docs/. */
function docFiles(packageDir) {
  const files = readdirSync(packageDir)
    .filter((name) => /\.md$|^llms\.txt$/.test(name) && name !== 'CHANGELOG.md')
    .map((name) => join(packageDir, name));
  const docsDir = join(packageDir, 'docs');
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith('.md')) files.push(path);
    }
  };
  if (existsSync(docsDir)) walk(docsDir);
  return files;
}

/**
 * Checks the docs of the packages in `scopeDir` (a node_modules/@stramien folder, or packages/
 * in the repository, which has the same layout).
 *
 * @param {string} scopeDir The folder that holds one folder per package.
 * @param {{ requireFiles?: boolean }} [options] `requireFiles: false` skips the files a build
 *   makes (the repository has no CHANGELOG.md in the packages until they are built).
 * @returns {string[]} One message per problem; empty when the docs are fine.
 */
export function checkPackageDocs(scopeDir, { requireFiles = true } = {}) {
  const errors = [];
  const anchorCache = new Map();
  const anchorsIn = (file) => {
    if (!anchorCache.has(file)) anchorCache.set(file, anchorsOf(readFileSync(file, 'utf8')));
    return anchorCache.get(file);
  };
  const root = resolve(scopeDir);

  for (const [pkg, required] of Object.entries(REQUIRED_DOCS)) {
    const packageDir = join(root, pkg);
    if (requireFiles) {
      for (const file of required) {
        if (!existsSync(join(packageDir, file)))
          errors.push(`@stramien/${pkg}: ${file} is missing`);
      }
    }
    if (!existsSync(packageDir)) continue;

    for (const file of docFiles(packageDir)) {
      const where = `@stramien/${pkg}/${relative(packageDir, file).split(sep).join('/')}`;
      for (const link of linksOf(readFileSync(file, 'utf8'))) {
        if (REPO_FILE_LINK.test(link)) {
          errors.push(`${where}: ${link} points at the repository; link the file in the package`);
          continue;
        }
        if (/^[a-z][a-z0-9+.-]*:/i.test(link)) continue;
        const hash = link.indexOf('#');
        const path = hash < 0 ? link : link.slice(0, hash);
        const anchor = hash < 0 ? '' : decodeURIComponent(link.slice(hash + 1));
        const target = path === '' ? file : resolve(dirname(file), decodeURIComponent(path));
        if (target !== root && !target.startsWith(root + sep)) {
          errors.push(`${where}: ${link} leaves the @stramien packages`);
          continue;
        }
        // The build copies CHANGELOG.md into each package; the repository has no copy to link
        if (!requireFiles && target.endsWith(`${sep}CHANGELOG.md`)) continue;
        if (!existsSync(target)) {
          errors.push(`${where}: ${link} points at a file that is not there`);
          continue;
        }
        if (anchor && target.endsWith('.md') && !anchorsIn(target).has(anchor)) {
          errors.push(`${where}: ${link} points at a heading that is not there`);
        }
      }
    }
  }
  return errors;
}
