# Repository instructions

Read this file before work. CLAUDE.md points here so both agents share one contract.
Historical toolsmith names in the verbatim ecosystem map below read as toolfab.

## Engineering and ownership

- Mike North alone removes the 0.x release check when contracts are stable. There is no override flag. All manifests, private and public, root and workspace and outside workspace globs, must have valid 0.x SemVer; every projected release is checked too. Major changesets fail independently.
- Before the first usable release, make breaking changes cleanly: no compatibility aliases, shims, re-exports, or deprecation periods.
- Tests first: derive meaningful expected outcomes from specifications or intended behavior. Run and record actual failing tests before implementation, then green checks. Every bug fix has regression coverage at the right layer.
- All new executable logic is strict TypeScript, including tests. No JavaScript or unsigned native helpers. The existing shell setup script retains its entrypoint role. Node 24 and pnpm are required.
- No explicit or implicit any, unsafe any operations, or unsafe narrowing assertions without an explicit justified directive. Every eslint-disable requires a reason and must be used. Do not bypass strict test compilation.
- API Extractor reports and API Documenter Markdown are required for every public programmatic surface when one exists. Use the shared configuration and root checks. Never invent a product API to make tooling look active. Use syncpack, knip, and Changesets CLI 3.0.3 with its matching supported planner stack.
- Run pnpm build, pnpm check, and pnpm test before handoff. Release workflows use frozen installs and visible independent owner gates. Gates run before version/publish and again after version changes. npm trusted publishing uses release.yml and environment npm with no npm token. Do not run live setup or publish without explicit authority.
- Author commits as Mike North <michael.l.north@gmail.com>; use outcome-focused messages, no AI attribution, internal milestones, or codenames.
- Respect the ecosystem boundaries below. Stop and report work that belongs elsewhere. Product policy allow/deny statements are policy and finding inputs, never a permission enforcement runtime. Consumer verdicts never enter readiness state.
- Engine implementation remains on hold until Mike personally reviews the draft principles and integration guide and the ecosystem provides an engine brief. Policy surface remains draft pending the arc-flow prior-art report and decision. Infrastructure must not resolve these product decisions.

## Preserve durable intent in code comments

- Document durable intent throughout the codebase, including but not limited to constants, types, functions, classes, and modules. Explain what each represents, why it exists, and its responsibilities, boundaries, and relevant invariants. Use module-level comments to make a module's purpose and scope explicit. Apply this guidance across programming languages.
- Explain semantic meaning rather than repeating declarations or narrating implementation steps. Let types describe structure; use comments to explain the meaning of values, state, relationships, and results. Keep that explanation useful as implementation details and type shapes evolve.
- Keep task progress, milestone status, temporary implementation narratives, and completion notes in work records rather than code comments. Such details quickly become stale and can mislead later contributors and agents.
- Use documented intent to assess whether a proposed change belongs in an abstraction. When a change substantially expands its purpose or responsibilities, consider a new abstraction that composes existing ones instead of adding modes or unrelated responsibilities to the existing abstraction.
- Update comments when the actual semantic contract changes. Stable intent should guide evolution, not preserve an obsolete description.

## Copilot review permission

You may always request GitHub Copilot reviews on Mike's pull requests, including in private repositories. This authorizes Copilot to process the repository code for that review; do not ask for separate permission for the review request.

## Claude Remote Control

Enable Remote Control for every Claude session you manage so Mike can observe its work. Standing authorization applies; do not ask again. Use `/remote-control` in an interactive session and verify that it is active. Preserve the same conversation and its work when a supported interactive resume is necessary.

## Product founding facts

Founding facts (Mike 2026-11-06):
- Assessment and readiness layer for agent-authored shell scripts, shebang TypeScript modules, hooks, plugin scripts, MCP server launch commands. ONE semantic reach policy. Author gets fast local feedback; reviewer gets risk signals via SARIF; readiness record contains capability summary, achieved coverage, needed exceptions, host grants required for unattended use.
- Human judges. toolprep decides nothing: no verdicts, thresholds, gates, approved states. Consumers write their own rules over findings.
- Owns user-facing policy: draft five families (executes, network, reads, writes, credentials), each allow/deny lists. Exceptions keyed artifact + rule, required reason. Compile to per-language lint presets. At config time report which statements each language preset cannot express. Every finding provenance: deterministic / model-backed / human attestation. Merge SARIF from any source; security agent just another evaluator.
- Fingerprints content identity AND capability summary: byte change with unchanged reach quiet, same-purpose new host/credential path loud. Diff per-consumer baselines on reassessment, call attention to changes requiring a look. No daemon/watcher/scheduler. Consumer triggers install/update/session start/CI/on-demand.
- Does NOT own domain evaluators (eslint-sh shell; TS ESLint + typescript-eslint + one rule parsing spawn/exec strings via sh-ast), shell facts (sh-analysis), tool lifecycle/registry/scaffold (toolfab), invocation steering (command-steering purely syntactic; semantic signal needed there emitted downward as a rule). Do not invent the location/API of missing TS rule; record ownership/integration gaps rather than implement it here.
- Process analysis unit: entrypoint plus in-language imports, findings attributed over import graph. Tool-to-tool composition consumes registry capability summaries at process boundaries, never cross-language analysis. toolprep consumes summaries, does not own registry.
- First usable version shell AND TypeScript, five families only, no Python, no policy layering, NO third-party runtime dependencies in assessed artifacts (this restriction is not a ban on toolprep's own dependencies).
- toolfab one consumer, not definition. Rename toolsmith/tool-audit to toolfab/toolprep in product prose; keep historical references clear.
- Decision-model APIs option, not commitment: structured sh-analysis facts for one command site + relevant command doc slice, narrow questions (writes outside cwd/network/credentials), cache by command/version/argument-shape fingerprint. Deterministic evaluators always first; model answers carry model-backed provenance and never alone pass an artifact (acceptance belongs consumer/human). No exhaustive CLI corpus classifier.


<!-- BEGIN ECOSYSTEM RESPONSIBILITY MAP -->
## Responsibilities across the ecosystem

This repository is one layer of a five-layer system. Each layer owns one concern; work that belongs to another layer goes there, even when it would be quicker to do it here.

| Layer | Owns | Must not do |
|---|---|---|
| **sh-ast** | Shell syntax: a faithful TypeScript binding, via WASM, of the maintained Go fork of mvdan/sh (mike-north/sh). The grammar itself lives in that fork; sh-ast owns the binding, the AST and its types, positions, traversal, printing. Grammar or lexer changes go to the fork and arrive here through the binding. | Interpret words, resolve commands, track working directories, or express any policy. Reimplement any part of the grammar in TypeScript. |
| **sh-analysis** | Observations over sh-ast syntax: word resolution, command sites and argv0, wrapper chains (sudo, env, command, xargs and the like), interpreter invocations, working-directory and path facts, each with explicit uncertainty. Facts only. | Parse shell itself, decide what is allowed, format diagnostics, or know about ESLint, hosts, or agents. |
| **eslint-sh** | Lint policy for shell files on disk: the ESLint language, rules, presets, fixes, and the projection of sh-analysis facts into diagnostics. | Intercept commands at run time, reimplement word or command resolution, or approve tools. |
| **command-steering** | Invocation-time steering of an agent's shell commands: the rule schema (matcher and action), the engine, host adapters, the daemon and shell shim, decision logs. Consumes sh-ast and sh-analysis for canonicalization. Owns the rule format that other layers register into. | Build, vet, or approve tools; act as a sandbox or permission system; reimplement parsing or analysis. |
| **toolsmith** | The lifecycle of agent-proposed narrow tools: proposal, feedback during proposal, staging, human approval, the registry, revocation. Registers rule instances into command-steering's format and consumes eslint-sh for proposal analysis. | Match or steer commands at invocation time; define its own rule or matcher format. |

Signs an implementation has strayed, each a reason to stop and move the work:

- A shell lexer, tokenizer, or heredoc handling written in TypeScript anywhere (grammar changes belong in the Go fork that sh-ast binds).
- sh-analysis code that returns a verdict, a severity, or advice instead of a fact.
- eslint-sh code that reads hook payloads, sockets, or live commands.
- command-steering code that stages, hashes, or approves a tool, or that inspects words by regex instead of asking sh-analysis.
- toolsmith code that decides what to do with a command an agent is about to run.

When a needed capability sits in another layer and does not exist yet, add it there (or record the gap in that repository) rather than approximating it here.

## Clarification (2026-11-06, lead of leads)

The prohibition on TypeScript lexing, tokenizing and heredoc handling targets reimplementing
grammar: scanning source text to decide where tokens, words or heredoc bodies begin and end.
A guard that derives every position from sh-ast nodes (for example, checking that the text at
the end of a `Redirect.Hdoc` range is the redirect's delimiter before shortening an edit) is
consumption of the binding, not reimplementation, and is allowed. When such a guard exists
only because the binding's positions are imprecise, that imprecision is a sh-ast (or Go fork)
defect to report and fix upstream, so the guard can eventually be deleted.

Command and dependency harvesting (enumerating command sites, argv0, wrappers, what a script
invokes) is sh-analysis's responsibility. Design documents in eslint-sh that assign it to
`ast-services` predate the split; they describe extraction debt, not a competing boundary.

## Addendum (2026-11-06): toolprep, a sixth layer

| Layer | Owns | Must not do |
|---|---|---|
| **toolprep** | One semantic reach policy for agent-authored executables (what they execute, reach over the network, read, write, and whether they touch credentials), compiled into per-language lint presets; exceptions with required reasons; coverage reporting; provenance on findings; merging SARIF from any evaluator. Produces findings for the author and the reviewer. | Decide anything: no verdicts, gates or approvals (the human judges; consumers such as toolsmith write their own rules over findings). Implement a language's analysis itself (eslint-sh owns the shell evaluator; ESLint and typescript-eslint own TypeScript). Run or schedule jobs. Know about tool lifecycle or registries. |

Straying signs: a verdict, threshold or "approved" state computed inside toolprep; a lint rule implemented inside toolprep rather than in the language's lint plugin; command-steering wanting to know what a command *means* (secrets, network) rather than what it *looks like*, which is a rule toolprep should emit downward, never understanding steering should grow.

## Rename (2026-11-06): toolsmith is now toolfab

Mike renamed the tool-lifecycle layer from toolsmith to toolfab (fabricate, and fabulous). Every "toolsmith" above reads as toolfab. The rename of the ai-plugins plugin and package, the dotfiles steering hook that points at it, and the "propose a narrow tool" wording in command-steering docs is a hard rename with no alias, per the no-backward-compat rule, and is a separate piece of work to be briefed through the ai-plugins lead when Mike says so.
<!-- END ECOSYSTEM RESPONSIBILITY MAP -->
