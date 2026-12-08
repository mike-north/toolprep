# Repository tooling

Use Node.js 24 or later and pnpm 11.28.10. Install with `pnpm install --frozen-lockfile`, then run `pnpm build`, `pnpm check`, and `pnpm test`. Maintained scripts and tests use strict TypeScript, including type-aware linting. Every suppression needs its own reason. Fixtures live under .tmp/ and are removed after tests.

`pnpm check:changesets` rejects major release declarations independently of `pnpm check:versions`, which validates every source package manifest and every next release from the supported Changesets planner. Privacy and workspace globs do not exempt manifests. The 0.x policy has no bypass. The planner reads present changesets, config, packages and prerelease state, without depending on Git history. CLI status is an independent test oracle, not the gate. With CLI 3.0.3 and planner 7.0.0, tested dependency-only and peer propagation is patch; fixed/linked groups can synchronize versions. Tests make no claim that minor-only intent infers a major bump.

The private root is tooling infrastructure. There is no product API or publishable package yet. Engine work has not started. Product policy allow/deny inputs produce findings, never permission enforcement; consumer judgments never become readiness state.

## Adding a package when its design is approved

Add packages under packages/ with valid 0.x versions and build/check/test scripts. Keep all source and test helpers in strict TypeScript projects. Root `pnpm check` includes package checks, strict compiler/lint checks, syncpack, knip, release gates, publishing configuration, and API reports.

For a programmatic surface, declare the types/exports in package.json and add api-extractor.json extending ../../api-extractor-base.json. The base expects dist/index.d.ts. The prepared extractor entrypoint must match the actual explicit declaration file in package.json; override `mainEntryPointFilePath` for another location such as `<projectFolder>/dist/public.d.ts`. Build declarations before running API tooling. `pnpm build:docs` explicitly updates api-report/ and docs/api/; review and commit both. `pnpm check:api-report` rejects missing reports, signature drift, disabled reports/models, and stale or extra Markdown pages. API Extractor annotations describe the stability of exported symbols. This shared scaffold is exercised against temporary packages; it does not imply a product API exists.

The bounded scaffold accepts package-local .d.ts paths in types/typings and explicit declaration exports, including root types conditions and conditional routes that all resolve to the same file. Each types condition must precede other conditions. It rejects conflicting aliases/conditions, missing files, runtime-only exports (even with legacy types), fallback arrays, versioned types routing, and unconfigured extra subpaths rather than infer TypeScript resolution from runtime files.

### Strict API contract

The shared base treats every API Extractor, TSDoc and compiler message as an error, in local builds as well as in CI, and keeps them out of the report file so a problem can never be accepted by committing a report. In particular:

- Every exported symbol needs exactly one release tag: `@public`, `@beta`, `@alpha` or `@internal` (`ae-missing-release-tag`, `ae-extra-release-tag`).
- An `@internal` export's name starts with `_` (`ae-internal-missing-underscore`).
- Release stages do not mix: a declaration cannot reference a less mature one (`ae-incompatible-release-tags`), and merged declarations of one symbol share a single tag (`ae-different-release-tags`, `ae-internal-mixed-release-tag`).
- Every type a public signature refers to is exported from the entrypoint (`ae-forgotten-export`, with `includeForgottenExports` off).
- Every exported item is documented and every `{@link}` resolves (`ae-undocumented`, `ae-unresolved-link`).

`@api-extractor-tools/eslint-plugin` gives the same feedback while editing. Every rule is an error for files under `packages/*/src`, and the rules that mirror API Extractor messages read their configuration from the package's api-extractor.json. API Extractor remains the authority: the plugin sees one file at a time, so a reference to a less mature type exported from another module, or a missing `@packageDocumentation` on a source entrypoint that package.json names only through dist/, is caught by `pnpm check:api-report` rather than by lint. The plugin is loaded with `createRequire` in eslint.config.ts because its published declarations import a path that @typescript-eslint/utils does not export; knip cannot see that call, so knip.json lists the plugin under `ignoreDependencies`.

A package with a `main`, `module` or `browser` entrypoint but no declaration route fails the API check instead of being skipped. Packages that expose only `bin` executables have no programmatic surface and are skipped.

For multiple declaration entrypoints, extend the infrastructure and tests to enumerate each before introducing that surface; a single index report must never be presented as coverage of unrelated subpaths.

## Release workflow and owner setup

CI validates every branch push and every pull request using a frozen install, independent 0.x gates, build, strict checks, API reports, tests and a tracked-artifact drift check.

.github/workflows/release.yml runs on pushes to main and composes the `select-mode`, `version` and `publish` sub-actions of `changesets/action` (v2.1.2), all pinned to one full commit SHA, in three jobs. The workflow grants no permissions by default. `select-mode` (contents read) inspects pending changesets and unpublished versions and picks `version`, `publish` or nothing for the commit. `version` (contents and pull-requests write) opens or updates a pull request titled and committed as "Version Packages". `publish` (contents write and id-token write, in environment npm) publishes the unpublished public packages, pushes one git tag per published package and creates a GitHub Release for each. Only `publish` receives the OIDC token or the environment. Every job runs after a frozen install and a visible `pnpm check:release`. The action learns what was published from the file named by `CHANGESETS_OUTPUT`, which Changesets CLI 3 writes during `changeset publish`; `pnpm release` passes the variable through.

`pnpm version-packages` is the `version` job's script and is also available locally. It runs the release gates before and after `changeset version` and a lockfile refresh (`pnpm install --lockfile-only --ignore-scripts --no-frozen-lockfile`). Only that explicit versioning operation permits lock mutation; subsequent installs remain frozen. The changelog generator is `@changesets/changelog-github` for mike-north/toolprep; it reads pull request metadata with the workflow's `GITHUB_TOKEN`, so running `changeset version` locally needs a `GITHUB_TOKEN` too. The version-to-frozen-install regression uses a workspace-only release graph and a separate copy of the installed tooling, with verified offline mode and an empty metadata cache.

`pnpm release` is the `publish` job's script: it runs build, check, test, the release gates and a clean-tree check, then `changeset publish`. In a pnpm workspace `changeset publish` runs `pnpm publish --no-git-checks` in each unpublished public package. pnpm resolves `workspace:` dependency specifiers to registry versions while packing, and pnpm 11 performs the npm trusted-publishing token exchange itself, so publication needs neither a separate npm client version nor an npm token. Changesets skips versions already on the registry, and private packages are never published.

With zero public packages the flow does nothing. There are no changesets and the publish plan is empty, so `select-mode` selects no mode, no pull request is opened and `pnpm release` is never run. The private root is never published, and there is no placeholder package. The tests run the real Changesets CLI against a fixture with only private packages and a fake pnpm and npm that record every call; `changeset publish` there reports that there are no unpublished projects.

OIDC authentication and provenance are separate. The [npm documentation](https://docs.npmjs.com/trusted-publishers/#automatic-provenance-generation) says private repositories cannot generate provenance, including for public packages. This private repository passes no provenance flag and makes no attestation claim.

The trust identity is owner mike-north, repository toolprep, workflow release.yml, environment npm. The owner may later run `bash scripts/setup-trusted-publishing.sh` from the checkout. The shell locates the Git root and delegates to tested TypeScript. Setup rejects a missing or mismatched release workflow, zero public packages, wrong owner or repository, and registry-absent packages before environment writes. npm whoami/view remain independent owner login and registry preflights. Setup configures a main-only environment and refuses extra deployment policies, then prints per-package npm settings URLs and the exact publisher identity. Enable direct npm publish for that publisher and require two-factor authentication while disallowing traditional tokens. First package publication and manual npm trusted-publisher registration are separate owner operations; confirm npm's current first-publication expiry instructions when commissioning.

No npm credential secret is configured. Setup never publishes, logs in, or claims end-to-end OIDC verification. Tests use local fake npm and pnpm executables and the real Changesets CLI; no live setup or publication is part of scaffold validation. Only a real run of the release workflow on main can establish external registration, exchange and registry acceptance.
