# Integration guide

Toolprep helps you understand the reach of an executable a host will run, whoever wrote it, before deciding how to use it. The author receives local feedback, the reviewer receives SARIF risk signals, and the consumer receives readiness evidence. You judge the findings and choose any host permissions. Toolprep computes no verdict, threshold, gate, or approved state.

This guide is a draft of the intended end-to-end experience, grounded in Mike's November 6, 2026 founding direction and the [product principles](product-principles.md). It describes desired contracts, not an available implementation. Installation, configuration syntax, CLI commands, APIs, and storage formats are not established. Examples below are illustrative review content, not executable syntax or observed output. Items marked [open: D…] or [unverified: V…] are collected in [Not yet settled](#not-yet-settled) with the decision or evidence needed to close them.

## Decide whether it fits

Use toolprep when an agent proposes a narrow tool, when you want to audit the hooks and plugins in your harness, or when you accept work from agents on separate branches. It also applies to scripts maintained in another repository: being outside toolfab's registry does not remove the need to understand reach.

Begin with the [product principles](product-principles.md). Expect evidence about what an artifact executes, network access, reads, writes, and credentials, together with uncertainty. Do not expect a sandbox, a permission manager, or an approval service. Toolfab owns tool lifecycle and its registry; command-steering owns syntactic invocation steering.

The first usable version must cover both shell and TypeScript, including shebang TypeScript modules. Assessed artifacts have no third-party runtime dependencies; this does not constrain toolprep's own dependencies. An artifact outside that scope needs an explicit coverage limitation, not an implied comprehensive assessment. [open: D4]

## Prepare the assessment

1. Identify the entrypoint and exact source revision or content to assess, including its in-language imports. For an installed artifact, identify the installed content rather than assuming it matches a source branch.
2. Choose the one semantic reach policy. Review which statements each language preset cannot express at configuration time. No policy layering is included in the first usable version.
3. Identify the consumer and its comparison baseline, if any. A first assessment has no prior baseline; that is different from evidence of no change.
4. Provide any artifact-and-rule exceptions with required reasons. Keep their rationale visible to the reviewer.
5. Identify evaluators and any supplied SARIF, including security-agent evaluations or human attestations. Preserve each finding's provenance and covered content.
6. Record the relevant host grants separately from semantic reach, so the consumer can understand what unattended use would require.

### PROPOSED policy surface — pending Mike's decision

The ecosystem lead's provisional direction below addresses D1 and the relevant D7 option. **This is a proposal pending Mike's decision, not an accepted policy schema, engine authorization, a new MVP family, or a promise of model efficacy.** Configuration syntax, matching/default/conflict semantics, exception identity, and report formats remain open. Existing hold language elsewhere remains pending that decision. [open: D1, D2, D3, D7]

Research basis: [*ARC Flow domain model: reusable foundations for toolprep*, research date 2026-11-06](/private/tmp/claude-501/-Users-mnorth-Development-sh-ast--claude-worktrees-agent-tool-proposal-ecosystem-ef69e9/5961c5e6-cd08-4d72-8203-82102902b5cf/scratchpad/report-arc-flow.md), specifically §3 “Mapping the five toolprep families,” §3 “Highest-value missing dimensions,” §8.1 “Unit of work and output,” §8.2 “Candidate-by-candidate boundedness,” §8.3 “Cache key requirements,” and “One-page recommendation.” This is external local document research; the link is a local research artifact, not a portable hosted document. Its recommendations do not verify the external implementation or current models' efficacy, cost, or latency. The proposal selects bounded ideas from that research rather than adopting its full domain model.

**Five presentation groups, explicit actions.** Keep the existing five families and their allow/deny lists, but treat the families as presentation groups for capability, action, qualifiers, and scope. The singular labels below describe proposed group meanings, not new configuration keys or aliases:

| Presentation group | Proposed distinctions that must remain visible |
| --- | --- |
| execute | Spawn a known child; opaque interpretation such as eval or piped-to-shell code; module loading. Known-child execution and opaque interpretation are different claims. |
| network | Egress; listen/ingress; redirects. Preserve who controls the target: user, server, or content. Connectivity alone does not describe remote mutation. |
| read | Content; metadata and traversal; environment; repository state. These are distinct kinds of observation. |
| write | Create/modify; delete and destruction, including history rewrite and service control; permissions/ownership/links; remote mutation. Do not flatten these into content writing. |
| credentials | Cross-cutting require, acquire, use, forward, disclose, and mutate actions. A requirement for a credential is neither proof of access nor proof of disclosure; credentials are never one “touch” fact. |

Cross-cutting **authority** records escalation, impersonation, and security context: allowing rm never implies allowing sudo rm. Cross-cutting **scope and target identity** distinguish path, host, repository, and principal, with evidence for their resolution. These dimensions add no top-level policy families. Preserve relevant data/control-flow relationships and whether an input is data, code, or arguments; family membership alone must not erase server- or content-controlled destinations. The research basis is §3 and §4.2–4.3, drawing on `d/04-reference/domain-models/arc-flow/classified-command/capability.ts`, `command-patterns.ts`, and `behavior.ts`, plus `d/04-reference/domain-models/arc-flow/normalized-command/credentials.ts` in the report's source checkout.

**Unknown is an available outcome in every evaluation.** An effect outside the vocabulary must be reported as unknown or unsupported, never absent. A known non-effect requires adequate evidence; an empty category or a model answer alone cannot establish it. Unknown scope and unknown effect are separate: knowing that deletion occurs while its path is unresolved differs from not knowing which effect a value selects. For example, a URL-shaped argument may select local-file reading or network access depending on its scheme. Preserve conditions and evidence limits instead of converting either uncertainty into a negative claim. See report §4.1 “Uncertainty is not one score,” including its conflict between the scope-only slogan and value-dependent effects in `d/04-reference/domain-models/arc-flow/classified-command/argument.ts` and the curl analysis.

**Optional D7: cache semantic propositions, then evaluate policy separately.** Deterministic evaluators come first. If a bounded decision-model experiment is adopted, ask a narrow semantic question about one source site using structured language facts and relevant documentation with source spans and hashes. Cache an evidence-backed proposition with its conditions or an explicit unknown, never a policy verdict. Bind concrete scope locally and evaluate policy separately; a reusable proposition does not grant permission. Report §8.1–8.3 recommends the following cache dependencies:

- Question and answer/schema revision; evaluator, prompt, and model revision/configuration where relevant.
- Exact implementation identity and documentation evidence identity: resolved executable/interpreter and wrapper/applet selection, implementation/package/build/platform details as relevant, original version bytes and available content identity; documentation hashes, slice ranges and context, collection identity, and preparation revisions. If documentation-to-implementation correspondence is unknown, preserve that limit.
- Semantic argv shape: ordered arguments and flags, repetitions and flag scope, argument roles, wrappers, active modes, expansions/nested execution, and value-dependent discriminants. An unordered flag set or a generic string placeholder cannot replace behavior-changing values.
- Any concrete/configuration/context evidence on which the proposition depends. Preserve and key those dependencies, or keep the answer conditional/unknown. Bind a concrete path, host, repository, or principal locally only where the proposition is invariant under that binding. Do not retain secrets merely to make a cache entry reusable.

For example, literal request data, a file-input marker, and a stdin-input marker can have similar broad flag shapes but different read effects. Likewise, an inner command under an authority-changing wrapper cannot reuse an answer that erased the wrapper. These contrast cases and unsupported-evidence/unknown-dependency cases are validation needs, not demonstrations that a model works.

A version-identity helper is only a candidate after narrow validation. Report §8.3 identifies `d/04-reference/domain-models/stress-tests/VersionGraph/schemas/version-parsers.v0.2.ts` as older helper code whose fallback and formatting behavior need checking. Its `isSameUpstream` comparison must never be used as semantic-cache equality: common upstream versions do not establish identical package revisions, builds, or behavior. No helper adoption or API is committed here.

All findings retain deterministic, model-backed, or human-attestation provenance. Model answers never alone pass an artifact. Toolprep computes no verdict, threshold, gate, or approved state; consumers and humans judge. Shell evaluation stays with eslint-sh and sh-analysis facts; TypeScript evaluation and the missing spawn/exec shell-string rule stay with the responsible ESLint/typescript-eslint tooling. This proposal does not locate or implement that missing rule inside toolprep.

**Leave behind the catalog and inheritance machinery.** Do not start a command catalog/corpus, lineage graph, baseline/delta inheritance system, or numeric risk-score project. Report §8.2 and “One-page recommendation” reject these as prerequisites for bounded per-site assessment. That rejection concerns reusable CLI-version lineage and corpus-baseline machinery; it does not reject the existing founding design's per-consumer artifact baselines or content/capability drift comparisons. The remaining decision is Mike's choice of the bounded policy vocabulary and whether to authorize any D7 experiment; engine work remains on hold.

Packaging, runtime requirements, evaluator invocation, and evidence transport need a documented integration contract before these journeys can be performed. Toolprep runs no daemon, watcher, or scheduler. You or your consumer trigger assessment at install, update, session start, CI, or on demand. [open: D8] [unverified: V1]

## Journey 1: Propose a tool with toolfab, then reassess it

### Start with the task and proposed executable

You ask an agent to replace repeated broad shell work with a narrow tool. Toolfab owns the proposal, scaffold, staging, and eventual lifecycle. As the agent writes a shell script or shebang TypeScript module, toolfab supplies its entrypoint and source context for assessment. The same preparation applies if you invoke assessment directly while authoring.

The evaluator follows in-language imports and attributes findings over that graph. A TypeScript helper's imported module must not disappear from the assessment just because it is not the entrypoint. Shell evaluation belongs to eslint-sh over sh-analysis facts; TypeScript evaluation belongs to ESLint/typescript-eslint and the needed shell-string rule for spawn/exec calls. A missing rule or unresolved import is reported as a gap, not replaced by analysis implemented inside toolprep. [open: D4, D6]

If the tool invokes another registered tool as a process, assessment consumes that tool's registry capability summary. It does not traverse the new process into another language. An unavailable or stale summary leaves an explicit limitation. Toolfab supplies registry context; toolprep does not create a registry. [open: D4]

### Give the author actionable feedback

Consider an illustrative helper intended to read repository issue metadata. The author's feedback should let them identify:

- A known API destination and the source command site responsible for it.
- A credential read in an imported helper, with its relationship to the entrypoint.
- A dynamically selected output path whose write reach remains unresolved.
- Any policy statement that the selected language preset cannot express.

Each finding carries deterministic, model-backed, or human-attestation provenance. The author can narrow the implementation, improve the available evidence, or supply a reasoned exception for the artifact and rule. An exception explains a remaining concern; it does not remove the capability from the summary or grant a host permission. [open: D2, D3]

Deterministic evaluation comes first. A future narrow model-backed question about an unresolved command is an option, not a required service or a way to pass the artifact. If used, its answer and limits remain visible beside deterministic findings. [open: D7]

### Review the readiness evidence

The consumer presents the reviewer with SARIF findings and a readiness record tied to the assessed content. The desired review content includes:

| Evidence | What the reviewer can learn |
| --- | --- |
| Capability summary | Executed programs, network destinations, reads, writes, and credential reach, including uncertainty. |
| Achieved coverage | Entrypoint/import coverage, evaluator scope, unsupported statements, and unresolved or failed evaluation. |
| Exceptions | Artifact-and-rule relationship, required reason, and the concern needing judgment. |
| Host grants | Permissions required for unattended use, with the limits of the host mapping. |
| Provenance | Which findings are deterministic, model-backed, or human attestations and which content they concern. |
| Fingerprints and comparison | Content identity, capability identity, and changes relative to this consumer's baseline. |

This table describes intended information, not a settled record schema. The reviewer judges whether the evidence is sufficient and the reach appropriate. Toolfab records its own lifecycle decision and manages registration or revocation; toolprep produces no approved state. [open: D3, D5, D8] [unverified: V2]

### Reassess an update

When the author revises the tool, toolfab triggers another assessment and identifies its prior baseline. You should be able to distinguish these cases:

| Revision | Intended comparison |
| --- | --- |
| A comment changes; reach and coverage remain the same. | Record new content identity; stay quiet about capability drift. |
| The same-purpose helper contacts a new host. | Call attention to the changed network reach. |
| It reads a credential from a new path. | Call attention to the changed credential/read reach, even if the tool name and purpose remain unchanged. |
| An evaluator fails or an import becomes unresolved. | Show the loss of coverage; do not imply that previously observed reach vanished. |
| A harness consumer has a different prior revision. | Compare against that consumer's own baseline rather than substituting toolfab's. |

The human reviews changes needing a look and the consumer chooses what to do next. Baseline storage, summary comparison, and exception applicability after revision remain open. Updating a baseline is a consumer action, not a toolprep approval. [open: D2, D5]

## Journey 2: Audit my harness

### Establish what actually runs

You want to understand the reach of the agent environment you already use. Inventory hooks, third-party plugins, skill scripts, and MCP server launch commands, including scripts fetched from or maintained in other repositories. Capture their installed entrypoints and content, launch context, relevant configuration, and host permission allowlists.

The consumer supplies this inventory. Toolprep assesses the supplied artifacts; discovery is not a promise of automatic scanning. An inventory of one project or host surface does not establish coverage of every surface you use. Third-party plugin provenance does not itself exclude a script; the first-version restriction concerns third-party runtime dependencies in the assessed artifact. [open: D4, D8]

For an MCP server launch command, distinguish the command's observable launch reach from the server's behavior. If the launched server is outside supported language/dependency coverage, or only a process-boundary summary is available, report that boundary. Assessing a launch string does not establish the reach of every MCP tool it exposes. [open: D4, D6]

### Compare host grants with semantic reach

Submit each supported entrypoint under the same policy and inspect its readiness evidence. Match the host's actual allowlist to the invocation it permits, then compare that grant with what the artifact can reach. For example:

| Harness item | Permission context | Assessment question |
| --- | --- | --- |
| Repository hook | Host can invoke a fixed hook path. | Does that hook read credentials or invoke other programs? |
| Third-party plugin helper | Host permits its launcher. | Does an update add a destination or write outside its expected workspace? |
| Skill script in another repo | Host permits a narrow-looking invocation. | What imported code and subprocess capabilities lie behind that invocation? |
| MCP launch command | Host can start a server process. | What is known about startup, and what server behavior remains outside the assessment? |

These are questions to demonstrate, not findings about an actual harness. A permission pattern may be narrow in spelling while permitting an executable with broad reach. Conversely, static reach does not prove that the host grants access or that a capability was exercised. Toolprep must report host grants required for unattended use with any mapping uncertainty; you change grants through the host's own controls. [open: D8] [unverified: V3]

### Resolve findings and retain a baseline

Review source-attributed SARIF, unsupported statements, achieved coverage, and supplied security-agent findings together. Decide whether to revise a script, request changes from its maintainer, retain a reasoned exception, change host grants, or stop using it. These are your choices and the consumer's workflow, not toolprep verdicts.

The harness consumer retains its own baseline for each assessed artifact. At install or update, session start, CI, or an explicit audit, the consumer triggers reassessment. A changed launcher with the same name must still produce a new content identity; a new host or credential path must appear as reach drift. Toolprep does not watch installations between those triggers. Missing inventory or stale evidence stays a visible coverage limitation. [open: D5, D8]

Keep audit coverage specific: which host surface, installed artifact revisions, entrypoints, policy, evaluators, and process-boundary summaries were examined. A complete report for the supplied inventory is not proof of complete harness discovery. [unverified: V3]

## Journey 3: Accept work from worker branches

### Give workers the assessment context

As a lead, identify the executable entrypoints affected by the assignment and provide the shared policy plus the consumer's baseline. Include relevant scripts in other repositories when they are part of the work's consumer context; name unavailable revisions or summaries as gaps instead of implying they were examined. Workers can trigger local assessment while authoring and attach the resulting SARIF and readiness evidence to their branch handoff.

Assessment is about the resulting entrypoints and import graphs, not only changed lines. A tiny edit in an imported helper can change credential reach for an otherwise unchanged launcher. The worker's branch description must identify the assessed content so the lead can relate the report to the proposed branch. [open: D3, D4, D8]

### Review the exact proposed content

At handoff, compare the branch's content identity with the report and inspect the capability diff against your baseline. Merge evaluator SARIF with preserved provenance; a worker's model-backed reassurance must not replace a deterministic finding or a missing evaluator result. Review exceptions and host-grant implications alongside the code.

If the branch moved after assessment, request or trigger assessment of the proposed content. If a rebase or integration changes imports or process composition, the old record remains evidence about the old content; it does not establish the integrated result. How content identity covers the graph and external summaries needs specification. [open: D3, D4, D5]

For example, a worker may describe a “read-only reporting helper,” while the assessment shows it launches a writer or adds a credential path. You can inspect the source, ask for a narrower design, or accept the explained reach through your own review process. Toolprep supplies that discrepancy and uncertainty; it does not accept or reject the branch.

### Close the handoff and assess integration

The lead owns branch acceptance and any subsequent merge, release, or permission decision. Preserve the reviewed evidence and the consumer's chosen baseline so later comparisons have context. Reassess the integrated content when it differs from the assessed proposal. A quiet capability comparison does not stand in for tests, code review, or live host proof. [open: D5, D8] [unverified: V2]

## Journey steps that imply MVP scope

The first usable version follows from completing these journeys; this list is delivery scope, not an automated acceptance gate:

- Supply entrypoints, in-language source context, one policy, exceptions, evaluator SARIF, and per-consumer baselines through a documented integration route.
- Assess shell and TypeScript together, including shebang TypeScript and shell strings at TypeScript spawn/exec sites through the responsible language tooling.
- Compile the five draft policy families to per-language lint presets and report unexpressible statements at configuration time; keep the policy surface on hold until D1 is resolved.
- Attribute findings over import graphs and consume registry capability summaries at process boundaries; expose unresolved imports, unsupported dependencies, absent summaries, and evaluator failures as coverage limits.
- Give authors useful local feedback and reviewers merged SARIF preserving deterministic, model-backed, and human-attestation provenance.
- Produce readiness evidence containing capability summary, achieved coverage, needed reasoned exceptions, and required host grants for unattended use.
- Fingerprint content and capabilities separately, compare per-consumer baselines, and distinguish quiet byte changes from reach changes and coverage loss.
- Support consumer-triggered install/update/session-start/CI/on-demand assessment without a daemon, watcher, or scheduler.
- Demonstrate all three journeys with exact-content evidence; leave lifecycle decisions to toolfab, harness choices to the operator, and branch acceptance to the lead.

No Python, policy layering, third-party runtime dependencies in assessed artifacts, lifecycle registry, or domain evaluator implementation belongs in this scope. Optional decision-model evaluation is not a prerequisite commitment.

## Not yet settled

These decisions and evidence gaps do not authorize speculative implementation. Mike personally reviews both documents before engine work; no engine brief exists yet.

1. **D1 — Policy surface, HOLD:** Await the arc-flow prior-art report delivered through the lead, then review only bounded, tractable ideas. Mike's review must settle the five-family surface, meanings and overlaps, allow/deny matching, defaults and conflicts, configuration representation, and unsupported-statement reporting. The current family table is a draft, not a finalized schema.
2. **D2 — Exceptions:** Settle artifact and rule identities, reason representation, visibility, and applicability after revisions. Outcome examples must demonstrate that exceptions neither leak to unrelated artifacts/rules nor hide capability reach or grant host permissions.
3. **D3 — Findings and readiness:** Specify the record representation, source/content attribution, evaluator identity and coverage, SARIF merge identities, duplicates/conflicts, provenance retention, and handling of stale or failed evaluations. Validate with conflicting deterministic/model-backed findings and human attestations without converting provenance into certainty.
4. **D4 — Analysis and composition:** Specify supported shell/TypeScript forms, import resolution and graph identity, third-party runtime-dependency detection, and process-boundary summary identity/freshness. Demonstrate imported findings, dynamic imports, absent summaries, and unsupported MCP server behavior without cross-language traversal. Resolve the dependency restriction's relationship to local imports and summary-backed tools.
5. **D5 — Fingerprints and baselines:** Specify content identity scope, capability-summary canonicalization, unknown/coverage comparison, consumer identity, and baseline transport/storage responsibilities. Demonstrate comment-only quietness, new-host and new-credential attention, reduced-coverage visibility, and two consumers with different baselines. No hash algorithm or persistence API is selected here.
6. **D6 — Evaluator and steering integrations:** Confirm who houses the missing TypeScript spawn/exec shell-string rule and its integration contract with sh-ast and language tooling; do not invent its package or API. Resolve the preset capability-reporting interface and the interface for emitting a semantic signal downward as a command-steering rule. These gaps belong with their respective owners, not in a new toolprep evaluator.
7. **D7 — Optional decision models:** Decide whether narrow model-backed questions are needed after deterministic coverage is understood. If adopted, specify documentation slices, privacy, uncertainty, command/version/argument-shape cache keys and invalidation; collect outcome evidence. No exhaustive CLI corpus classifier or model-only pass follows from this option.
8. **D8 — Consumer and host integration:** Settle packaging/runtime prerequisites, invocation and feedback routes, inventory supply, report retention, consumer baseline handling, and host-grant mapping. Document how unavailable host information limits unattended-use claims. Demonstrate other-repository scripts without treating toolfab registration as a prerequisite; keep scheduling and lifecycle outside toolprep.
9. **V1 — Implementation:** No assessment engine, installation route, CLI/API, or runtime behavior was verified in preparing this draft. Working integrations plus outcome tests for the contracts above are needed before presenting these journeys as available behavior.
10. **V2 — Proposal and branch evidence:** Demonstrate author feedback, exact-content SARIF/readiness handoff, a moved branch, integrated-content reassessment, and per-consumer comparisons in toolfab and lead-review workflows. Tests of a record format alone do not prove the end-to-end handoff or human acceptance.
11. **V3 — Harness evidence:** Demonstrate an inventory containing hooks, third-party plugin helpers, skill scripts from another repository, and MCP launch commands on each claimed host surface. Compare real grants with observed assessment reach and record incomplete discovery/analysis. This establishes only the examined surfaces and revisions, not runtime containment or exhaustive server behavior.
