# Repository instructions

Read this file before work. CLAUDE.md points here so both agents share one contract.

## Engineering and ownership

- Mike North alone removes the 0.x release check when contracts are stable. There is no override flag. All manifests, private and public, root and workspace and outside workspace globs, must have valid 0.x SemVer; every projected release is checked too. Major changesets fail independently.
- Before the first usable release, make breaking changes cleanly: no compatibility aliases, shims, re-exports, or deprecation periods.
- Tests first: derive meaningful expected outcomes from specifications or intended behavior. Run and record actual failing tests before implementation, then green checks. Every bug fix has regression coverage at the right layer.
- All new executable logic is strict TypeScript, including tests. No JavaScript or unsigned native helpers. The existing shell setup script retains its entrypoint role. Node 24 and pnpm are required.
- No explicit or implicit any, unsafe any operations, or unsafe narrowing assertions without an explicit justified directive. Every eslint-disable requires a reason and must be used. Do not bypass strict test compilation.
- API Extractor reports and API Documenter Markdown are required for every public programmatic surface when one exists. Use the shared configuration and root checks. Never invent a product API to make tooling look active. Use syncpack, knip, and Changesets CLI 3.0.3 with its matching supported planner stack.
- Run pnpm build, pnpm check, and pnpm test before handoff. Release workflows use frozen installs and visible independent owner gates. Gates run before version/publish and again after version changes. npm trusted publishing uses release.yml and environment npm with no npm token. Do not run live setup or publish without explicit authority.
- Author commits as Mike North <michael.l.north@gmail.com>; use outcome-focused messages, no AI attribution, internal milestones, or codenames.
- Respect the responsibilities in the fenced ecosystem map below. Stop and report work that belongs elsewhere. Product policy allow/deny statements are policy and finding inputs, never a permission enforcement runtime.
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
- See the fenced ecosystem map below for layer responsibilities and assessment contracts.
- Do not invent the location/API of the missing TypeScript shell-string rule; record the integration gap.
- First usable version shell AND TypeScript, five families only, no Python, no policy layering, NO third-party runtime dependencies in assessed artifacts (this restriction is not a ban on toolprep's own dependencies).
- Decision-model APIs option, not commitment: structured sh-analysis facts for one command site + relevant command doc slice, narrow questions (writes outside cwd/network/credentials), cache by command/version/argument-shape fingerprint. Deterministic evaluators always first; model answers carry model-backed provenance and never alone pass an artifact (acceptance belongs consumer/human). No exhaustive CLI corpus classifier.


<!-- ecosystem-map:begin -->
# Ecosystem map

Map version: 2. This file is kept verbatim, byte for byte, in every repository of the
ecosystem. It changes only by a decision of the owner (Mike North), with the version number
raised, and the new text is then copied to every repository in one pass. A copy that differs
from the others is a defect in that repository, not a local variant. Nothing in this file names
a branch, a commit, a terminal, a date, or a person other than the owner, so that it never has to
change for operational reasons.

## Purpose of the ecosystem

Agents propose tools (small programs) for their own autonomous use. While proposing, the agent
gets fast feedback on what the tool reaches and whether that fits policy. A human reviews and
approves quickly, on GitHub. Approved tools become eligible for unattended use, and the human is
told when an approved tool changes in a way that warrants another look.

Six repositories each own one concern. Work that belongs to another layer goes there, even when
it would be quicker to do it here. When a needed capability sits in another layer and does not
exist yet, add it there, or record the gap in that repository, rather than approximating it here.

## Layers

### sh-ast

Owns: shell syntax. A faithful TypeScript binding, through WebAssembly, of the maintained Go fork
of mvdan/sh (mike-north/sh): the AST and its types, positions, traversal, printing. The grammar
itself lives in the fork; grammar and lexer changes go to the fork and arrive here through the
binding.

Must not: interpret words, resolve commands, track working directories, or express any policy.
Reimplement any part of the grammar in TypeScript.

Straying signs: a shell lexer, tokenizer, or heredoc scanner written in TypeScript anywhere in
the ecosystem. A guard that derives every position from sh-ast nodes is consumption of the
binding and is allowed; if such a guard exists only because the binding's positions are
imprecise, that imprecision is a sh-ast (or fork) defect to fix upstream.

### sh-analysis

Owns: observations over sh-ast syntax. Word resolution, command sites and argv0, wrapper chains
(sudo, env, command, xargs and the like), interpreter invocations, working-directory and path
facts, each with explicit uncertainty. Command and dependency harvesting (what a script invokes)
lives here. Facts only.

Must not: parse shell itself, decide what is allowed, format diagnostics, or know about ESLint,
hosts, or agents.

Straying signs: code that returns a verdict, a severity, or advice instead of a fact.

### eslint-sh

Owns: lint policy for shell files on disk. The ESLint language for shell, rules, presets, fixes,
and the projection of sh-analysis facts into diagnostics. Exposes the shell evaluator that
toolprep compiles its policy into.

Must not: intercept commands at run time, reimplement word or command resolution, or approve
tools.

Straying signs: code that reads hook payloads, sockets, or live commands; a rule that resolves
words or enumerates commands itself instead of asking sh-analysis.

### command-steering

Owns: invocation-time steering of an agent's shell commands, on syntax alone. The rule schema
(matcher and action), the engine, host adapters, the daemon and shell shim, decision logs. It
consumes sh-ast and sh-analysis to canonicalize the command it sees. It owns the externally
registrable rule format that other layers register into, and never knows why a rule exists.

Must not: build, vet, or approve tools; act as a sandbox or permission system; understand what a
command means (secrets, network reach, file effects); reimplement parsing or analysis.

Straying signs: code that stages, hashes, or approves a tool; code that inspects words by regex
instead of asking sh-analysis; any wish to know what a command means rather than what it looks
like. A semantic signal steering needs is a rule another layer registers; it is never
understanding steering grows.

### toolprep

Owns: assessment and readiness for agent-authored executables (shell scripts, shebang'd
TypeScript modules, hooks, plugin scripts, MCP server launch commands). One semantic reach
policy, the user-facing policy surface: what a program executes, reaches over the network,
reads, writes, and whether it touches credentials, with allow and deny lists, exceptions keyed
by artifact and rule with a required reason, and compilation of the policy into per-language
lint presets. A coverage report saying at configuration time which statements a language's
preset cannot express. Findings for two audiences, the author iterating (fast local feedback)
and the human reviewer (SARIF on GitHub), each finding carrying provenance (deterministic,
model-backed, or human attestation). Merging SARIF from any evaluator, so a security agent is
just another evaluator. A readiness record per artifact: capability summary, coverage achieved,
exceptions that would be needed, what a host would have to grant for unattended use.
Fingerprints (content identity plus capability summary) and diffs against per-consumer
baselines on re-assessment, so a byte change with the same reach is quiet and a same-purpose
change that adds a host or a credential path is loud. The analysis unit is a process: an
entrypoint plus its in-language imports, with findings attributed over the import graph.

Must not: decide anything. No verdicts, thresholds, gates, or approved states; the human is the
judge, and consumers write their own rules over findings. Implement a language's analysis
itself: eslint-sh owns the shell evaluator; ESLint and typescript-eslint own TypeScript, with one
rule that parses spawn and exec strings through sh-ast. Run as a daemon, watcher, or scheduler;
consumers trigger re-assessment. Know about tool lifecycle, registries, or scaffolds. Analyze
across languages: tool-to-tool calls compose over registry capability summaries at process
boundaries.

Straying signs: a verdict, threshold, or "approved" state computed inside toolprep; a lint rule
implemented inside toolprep instead of in the language's lint plugin; a classification corpus or
catalog of commands maintained inside toolprep; a model-backed answer being the only thing that
passes an artifact.

### toolfab

Owns: the lifecycle of agent-proposed tools, and nothing else. The proposal path an agent walks,
staging, the human review and approval handshake, the registry with its pins and capability
summaries, the toolbox scaffold, and curation: deciding whether a need is met by an existing
tool, a native command, an extension, a consolidation, a new tool, or a retirement, and mining
command history for candidates. A toolbox is a scaffolded project (lint, typecheck, tests) with
a default language and an allowed set. A proposal is a branch and a pull request on the toolbox
repository; approval is the merge; the registry pin is a commit; revocation is a revert.
Submit rules over findings (for example, a proposal with error-level deterministic findings
cannot be submitted) are toolfab's. toolfab calls toolprep at proposal time for findings and the
readiness record, attaches the record to the approval, and calls toolprep again on
re-assessment to learn that an approved tool has drifted. toolfab registers rule instances
("when you see this shape, suggest this tool") through command-steering's rule format, as any
power user would; the only difference is that its use results in new command-line tools
appearing.

Must not: assess, fingerprint, or compute readiness itself; grow its own checker; match or
steer commands at invocation time; define its own rule or matcher format.

Straying signs: code that decides what to do with a command an agent is about to run; a lint or
reach check implemented inside toolfab; a capability summary computed anywhere but from
toolprep's readiness record.

## Interfaces

| Consumer | Provider | What crosses the boundary |
|---|---|---|
| sh-analysis | sh-ast | AST nodes, positions, traversal |
| eslint-sh | sh-ast | parsing of shell files for the ESLint language |
| eslint-sh | sh-analysis | facts (word resolution, command sites, wrappers) projected into diagnostics |
| command-steering | sh-ast, sh-analysis | canonical syntactic shape of the invoked command |
| toolprep | eslint-sh | the shell evaluator preset that toolprep's policy compiles into |
| toolprep | ESLint, typescript-eslint, sh-ast | the TypeScript evaluator; sh-ast parses spawn and exec strings |
| toolprep | any evaluator | SARIF to merge, with provenance |
| toolfab | toolprep | findings, readiness record, re-assessment and drift against toolfab's baseline |
| toolfab | command-steering | rule instances registered in steering's external rule format |
| any consumer | toolprep | findings, readiness record, fingerprints; harness audits, lead acceptance of branches, a repository's own scripts |

Every arrow points downward in the list above. A layer never depends on a layer below it in
this table's consumer column, and never on a consumer of itself.

## Glossary

- artifact: one agent-authored executable toolprep assesses, identified by content.
- process: toolprep's analysis unit, an entrypoint plus its in-language imports.
- fact: an observation sh-analysis makes over syntax, with explicit uncertainty, carrying no judgment.
- finding: one statement about an artifact, with location, rule, severity, and provenance, carried as SARIF.
- provenance: how a finding was produced: deterministic, model-backed, or human attestation.
- evaluator: anything that produces findings for toolprep to merge; eslint-sh and typescript-eslint presets are the first, a security agent is another.
- policy: toolprep's single semantic reach statement: execute, network, read, write, credentials, each with allow and deny lists.
- exception: a policy carve-out keyed by artifact and rule, with a required reason.
- coverage: which policy statements a language's preset can express, reported at configuration time.
- readiness record: toolprep's per-artifact summary: capability summary, coverage achieved, exceptions needed, host grants required for unattended use.
- capability summary: the reach of an artifact in policy terms, part of the readiness record and of the fingerprint.
- fingerprint: content identity plus capability summary; the thing toolprep diffs on re-assessment.
- baseline: a consumer's recorded fingerprint for an artifact, against which drift is reported.
- rule (steering): a matcher and an action in command-steering's format; matches shape only.
- rule instance: one registered rule, for example toolfab's "suggest this tool for this shape".
- toolbox: a toolfab-scaffolded project holding tools, with a default language and an allowed set.
- proposal, approval, pin, revocation: a pull request on the toolbox, its merge, the merge commit recorded in the registry, and a revert.
- judge: the human. No layer decides; layers inform.
<!-- ecosystem-map:end -->
