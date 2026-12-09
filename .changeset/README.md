# Changesets

This folder holds [changesets](https://github.com/changesets/changesets): small Markdown files that
say how the next release bumps the version. `pnpm changeset` writes one; `pnpm release:version`
consumes them all.

- **One version for everything.** `config.json` puts every `@stramien/*` package in one `fixed`
  group, so a changeset for any package bumps all five to the same version. `pnpm release:version`
  then copies that version to the root `package.json` and the demos in `apps/`.
- **Before 1.0, a breaking change is a `minor` changeset.** New features are `minor` too, and bug
  fixes are `patch`. A `major` changeset turns 0.x into 1.0.0, so only use it for the 1.0 release.
- **Release notes stay in `CHANGELOG.md`.** Changesets writes no changelogs here
  (`"changelog": false`). Describe the change in the `[Unreleased]` section of the root
  `CHANGELOG.md` in the same pull request; the changeset's summary can be one line.
- **Publishing is not done by changesets.** `changeset publish` and `changeset tag` are not used:
  `.github/workflows/publish.yml` publishes when a GitHub release is published.

The full release steps are in [CONTRIBUTING.md](../CONTRIBUTING.md#releasing).
