# Repository tooling

Use Node 24 and pnpm 11.28.10. Install with `pnpm install --frozen-lockfile`, then run `pnpm build`, `pnpm check`, and `pnpm test`. Maintained scripts and tests use strict TypeScript, including type-aware linting. Every suppression needs its own reason. Fixtures live under .tmp/ and are removed after tests.

`pnpm check:changesets` rejects major release declarations independently of `pnpm check:versions`, which validates every source package manifest and every next release from the supported Changesets planner. Privacy and workspace globs do not exempt manifests. Only Mike removes this 0.x policy; there is no bypass. The planner reads present changesets, config, packages and prerelease state, without depending on Git history. CLI status is an independent test oracle, not the gate. With CLI 3.0.3 and planner 7.0.0, tested dependency-only and peer propagation is patch; fixed/linked groups can synchronize versions. Tests make no claim that minor-only intent infers a major bump.

The private root is tooling infrastructure. There is no product API or publishable package yet. Engine work remains on hold pending Mike's review and an engine brief. Product policy allow/deny inputs produce findings, never permission enforcement; consumer judgments never become readiness state.

## Adding a package when its design is approved

Add packages under packages/ with valid 0.x versions and build/check/test scripts. Keep all source and test helpers in strict TypeScript projects. Root `pnpm check` includes package checks, strict compiler/lint checks, syncpack, knip, release gates, publishing configuration, and API reports.

For a programmatic surface, declare the types/exports in package.json and add api-extractor.json extending ../../api-extractor-base.json. The base expects dist/index.d.ts. Build declarations before running API tooling. `pnpm build:docs` explicitly updates api-report/ and docs/api/; review and commit both. `pnpm check:api-report` rejects missing reports, signature drift, disabled reports/models, and stale or extra Markdown pages. API Extractor annotations describe the stability of exported symbols. This shared scaffold is exercised against temporary packages; it does not imply a product API exists.

For multiple declaration entrypoints, extend the infrastructure and tests to enumerate each before introducing that surface; a single index report must never be presented as coverage of unrelated subpaths.

## Release workflow and owner setup

.github/workflows/release.yml runs only on main in mike-north/toolprep. It checks gates, builds, checks and tests, and explicitly skips release work if no publishable packages exist. The Changesets version job creates a Version Packages PR with the repository GitHub token; its command checks release policy before and after updating versions. The independent publishing job runs in GitHub environment npm with id-token: write and contents: read. It rebuilds and checks the merged main revision before invoking Changesets publishing through npm OIDC. It does not create GitHub releases or push tags.

The workflow uses the documented [Changesets v2 sub-actions](https://github.com/changesets/action) compatible with CLI v3. The version sub-action's custom command input is `script`. [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) requires npm 11.5.1 or newer; the release runtime check enforces that floor on Node 24. The trust identity is owner mike-north, repository toolprep, workflow release.yml, environment npm. GitHub-hosted runners are required.

The owner may later run `bash scripts/setup-trusted-publishing.sh` from the checkout. The shell locates the Git root and delegates to tested TypeScript. Setup rejects missing/mismatched workflow configuration, zero public packages, wrong owner/repository, unsupported runtime, and packages absent from npm before environment writes. A private root is never treated as a public package. All publishable workspace packages must already exist on the registry; their first publication is a separate owner operation. Setup configures a main-only environment and refuses to silently accept extra deployment policies. It prints each package's npm settings URL and the exact publisher identity for manual registration. Enable direct npm publish for this publisher, then require two-factor authentication and disallow traditional tokens. New trust configurations have a documented first-publication expiry window; confirm the current npm instructions when commissioning.

The workflow has no npm credential secret. Setup does not log in, open a browser, publish, or verify OIDC end to end. Its tests replace all external services with local TypeScript fakes. Only an authorized real publish can confirm the registry and GitHub configuration. No such publish is part of scaffold validation.
