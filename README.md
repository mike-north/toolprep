# toolprep

Assessment and readiness for executables a host will run, whoever wrote them: shell scripts,
shebang'd TypeScript modules, hooks, plugin scripts and MCP server launch commands. Agent-authored
tools are one subject among many. toolprep reports what a program executes, reaches over the
network, reads and writes, and whether it touches credentials, so that a person can judge it.

toolprep decides nothing. It produces no verdicts, thresholds, gates or approved states. The human
judges; toolprep prepares what the judgment needs.

## Status

Pre-release, at the design stage. There is no package to install yet, and no CLI or API. What exists
today is the draft design in [`docs/`](./docs) and the repository tooling. Releases stay in the 0.x
series until the project's release check is lifted.

## What it will provide

- **One reach policy.** A single statement of what a program may execute, reach over the network,
  read and write, and whether it may touch credentials, with allow and deny lists and exceptions that
  carry a required reason. The policy compiles into per-language lint presets, and a coverage report
  says up front which statements a language's preset cannot express.
- **Findings for two audiences.** Fast local feedback for the author iterating, and SARIF for the
  reviewer on GitHub. Each result records its provenance: deterministic, model-backed or human
  attestation. SARIF from any evaluator can be merged, so a security agent is just another evaluator.
- **A readiness record per subject.** The capability summary (what the subject reaches, in policy
  terms), its coverage (which policy statements could actually be checked), and the exceptions in
  force, listed rather than hidden.
- **Fingerprints and drift.** Content identity plus capability summary, diffed against a consumer's
  baseline on re-assessment. A byte change with the same reach is quiet; a change that adds a host or
  a credential path is loud.

## Where it fits

toolprep is one layer of a small ecosystem in which each layer owns one concern:

| Layer | Owns |
|---|---|
| [sh-ast](https://github.com/mike-north/sh-ast) | Shell syntax: a typed syntax tree, positions, traversal and printing. |
| sh-analysis | Facts about shell text: word resolution, command sites, wrapper chains, with explicit uncertainty. |
| eslint-sh | Lint policy for shell files, and the shell evaluator toolprep compiles its policy into. |
| command-steering | Invocation-time steering of an agent's shell commands, on syntax alone. |
| **toolprep** | Assessment and readiness of executables: policy, findings, readiness records, fingerprints. |
| toolfab | The lifecycle of agent-proposed tools: proposal, review, approval, registry and curation. It calls toolprep for results and readiness. |
| [sarif-to-comment](https://github.com/mike-north/sarif-to-comment) | Delivery: renders SARIF as pull request review comments. |

toolprep does not implement a language's analysis itself. Shell goes through eslint-sh, and
TypeScript through ESLint and typescript-eslint. Any consumer can use toolprep's results, readiness
records and fingerprints. The full responsibilities, boundaries and glossary are in the ecosystem map
in [AGENTS.md](./AGENTS.md).

## Documentation

- [Product principles](./docs/product-principles.md) (draft): what toolprep is for and the founding
  decisions behind it.
- [Integration guide](./docs/integration-guide.md) (draft): the intended end-to-end experience for
  authors, reviewers and consumers.
- [Tooling](./docs/tooling.md): how the repository's build, checks and release gates work.
- [AGENTS.md](./AGENTS.md): repository instructions and the ecosystem map.

The drafts describe intended contracts, not available behavior.

## Building and checking

Requires Node.js 24 or later and [pnpm](https://pnpm.io); the pnpm version is pinned by `packageManager` in
`package.json` and is available through [corepack](https://nodejs.org/api/corepack.html).

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm build
pnpm check
pnpm test
```
