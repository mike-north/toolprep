# Product principles

Toolprep prepares the evidence a human needs to judge an executable a host will run, whoever wrote it; agent-authored tools are one subject among many. An author gets fast local feedback; a reviewer gets risk signals through SARIF; a consumer gets a readiness record describing capabilities, achieved coverage, needed exceptions, and host grants required for unattended use. Toolprep decides nothing. It computes no verdict, threshold, gate, or approved state.

This is a documentation draft for maintainer review. The founding decisions below describe intended contracts, not demonstrated implementation. The [integration guide](integration-guide.md) develops the end-to-end journeys that imply delivery scope. The policy surface remains a draft pending a prior-art review of comparable policy systems and subsequent decisions. Neither document authorizes engine work.

## What we solve for

An agent can write a short script whose permitted invocation hides broad reach: a hook can read credentials, a plugin helper can contact a new host, or a TypeScript launcher can spawn a shell command that writes outside the project. The operator needs to see that reach without repeatedly reconstructing it from source and host allowlists.

Toolprep supplies one semantic reach policy across shell scripts, shebang TypeScript modules, hooks, plugin scripts, and MCP server launch commands. Toolfab is one consumer, not the definition of the product. A harness audit or a lead reviewing worker branches needs the same evidence for scripts that live in other repositories, without first registering them as tools.

Success means an author can locate and address a finding, a reviewer can distinguish evidence from uncertainty, and a consumer can compare an assessment with its own prior baseline. Fewer unexplained findings and clearer coverage gaps matter more than an assessment looking clean. The human judges whether the remaining reach is appropriate; consumers write their own rules over findings.

## Evidence before conclusions

### Readiness describes what is known

A readiness record must relate its evidence to the assessed content, entrypoint, policy, and evaluators. It contains a capability summary, achieved coverage and unresolved analysis, needed exceptions with reasons, and host grants needed for unattended use. Its representation and persistence are open design, not a published API.

Every finding carries provenance: **deterministic**, **model-backed**, or **human attestation**. Merging SARIF from any evaluator must preserve where a claim came from and what it covered. A security agent is another evaluator, not a privileged source whose answer replaces other evidence. Missing, failed, or unsupported evaluation cannot be presented as successful coverage. A human attestation must remain distinguishable from analysis even when it addresses the same concern.

For example, a deterministic finding about a known network target and a model-backed concern about a dynamically selected target may coexist. A reviewer must see both claims and their limits; merging them must not silently promote the second into deterministic evidence. Merge identity and conflict representation remain open [D3](integration-guide.md#not-yet-settled).

### Deterministic analysis comes first

Language evaluators supply the first evidence. Decision-model APIs are an option for narrow unresolved questions, not a commitment. One possible use takes structured sh-analysis facts for one command site plus the relevant command documentation slice, asks whether it writes outside cwd, uses network access, or touches credentials, and caches the answer by command, version, and argument-shape fingerprint.

Such answers retain model-backed provenance and uncertainty. They never alone pass an artifact: acceptance belongs to the consumer and human. Toolprep does not build an exhaustive classifier over a CLI corpus. Model selection, documentation provenance, privacy, cache invalidation, and evaluation evidence need decisions before this option becomes a contract [D7](integration-guide.md#not-yet-settled).

## Policy surface — draft on hold

**Do not finalize this section until a prior-art review of comparable policy systems is complete and its bounded, tractable ideas are reviewed.** The founding direction establishes one policy and five draft families; it does not settle syntax, matching, precedence, defaults, or serialization. The hold does not prevent drafting the other journeys.

| Draft family | Reach the operator wants to describe |
| --- | --- |
| executes | Programs or processes the artifact invokes. |
| network | Network destinations the artifact can contact. |
| reads | Files or paths the artifact can read. |
| writes | Files or paths the artifact can create, modify, or remove. |
| credentials | Credential access the artifact can exercise. |

Each family has allow and deny lists. Exceptions are keyed by artifact plus rule and require a reason. These statements express user-facing assessment policy; an exception does not change the artifact's reach, prove safety, or grant host permission. For example, a justified exception for one artifact's credential-access rule must not silently become an exception for another artifact or an unrelated rule. Artifact identity across revisions and exception validity need explicit design [D2](integration-guide.md#not-yet-settled).

Toolprep compiles the policy into per-language lint presets. At configuration time it reports which statements each language preset cannot express. A policy that can be expressed for shell but not TypeScript must expose that difference before assessment; an empty finding list must not hide it. Configuration coverage and the achieved coverage of a particular artifact are different evidence.

The first usable version has only these five families and no policy layering. Family overlaps, allow/deny conflicts, path and destination matching, credential meaning, and how a preset reports unsupported statements remain decisions under the hold [D1](integration-guide.md#not-yet-settled).

## Assess processes at their boundaries

The analysis unit is an entrypoint plus its in-language imports, with findings attributed over that import graph. A finding in an imported TypeScript helper needs its source location and relationship to the entrypoint; assessing only the launcher would conceal relevant reach. An incomplete graph is an explicit coverage limitation.

At a tool-to-tool process boundary, consume the registry's capability summary. Do not follow that boundary into cross-language analysis. A TypeScript program that launches a shell command uses the TypeScript evaluator's shell-string integration; it does not make toolprep a shell parser. Missing, stale, or unavailable summaries leave a visible integration or coverage gap rather than an inferred capability claim. Summary identity and freshness are open [D4](integration-guide.md#not-yet-settled).

The first usable version covers shell and TypeScript together. Assessed artifacts have no third-party runtime dependencies. This restriction does not prohibit toolprep's own dependencies. The meaning and detection of that artifact restriction, including distinguishing runtime dependencies from in-language project imports and process-boundary summaries, needs a precise contract [D4](integration-guide.md#not-yet-settled). Python is outside this version's scope.

## Reassessment preserves the useful distinction

Fingerprint both content identity and the capability summary. A byte change that leaves reach unchanged should be quiet about capability drift while still recording the new content identity. A same-purpose revision that adds a host or credential path should call attention to the changed reach. “Same purpose” is not evidence of unchanged capability.

Diff against each consumer's baseline. Toolfab's prior proposal assessment and a harness owner's installed-plugin assessment need not have the same baseline. Toolprep reports the comparison; the consumer chooses and maintains its baseline and decides what needs action. Neither an unchanged summary nor an exception establishes acceptance.

For example, a comment-only revision changes content identity without a reach alert; replacing a service host changes the capability comparison even if the helper keeps its name. Unknown or reduced coverage must remain visible so the comparison cannot imply that newly invisible reach disappeared. Canonicalization and comparison semantics need specification and outcome tests [D5](integration-guide.md#not-yet-settled).

There is no daemon, watcher, or scheduler. Consumers trigger assessment at install, update, session start, CI, or on demand. Recording a baseline does not enroll an artifact in monitoring.

## Ownership and boundaries

| Owner | Responsibility |
| --- | --- |
| toolprep | User-facing semantic reach policy, preset compilation, explained exceptions, coverage, provenance, SARIF merging, readiness evidence, and per-consumer drift comparison. |
| eslint-sh | Shell rules and presets, projecting shell facts into diagnostics. |
| sh-analysis | Shell facts, including command sites, resolution, wrappers, paths, and explicit uncertainty. |
| sh-ast | Shell parsing and syntax through its maintained binding; no policy. |
| ESLint and typescript-eslint ecosystem | TypeScript evaluation, including a needed rule that parses spawn/exec shell strings through sh-ast. That rule's package location and integration API are not decided here. |
| toolfab | Tool proposal, scaffold, lifecycle, human approval, registry, and revocation; consumes assessment evidence. |
| command-steering | Syntactic invocation steering and its rule format. Any needed semantic signal is emitted downward as a rule; steering does not grow semantic analysis. |

Toolprep consumes registry summaries but owns no registry. It implements no domain evaluator and does not approximate missing upstream analysis. The TypeScript shell-string rule and the semantic-signal integration with steering are ownership/integration gaps to resolve, not permission to implement them here [D6](integration-guide.md#not-yet-settled).

Historical ecosystem materials call toolfab “toolsmith” and toolprep “tool-audit.” Those are historical names, not supported aliases or alternate products. Older steering documents describe that product's choices; they do not establish toolprep runtime, permissions, or lifecycle decisions.

## What we are not solving for

- Sandboxing, execution containment, or permission enforcement. A host allowlist is not a capability summary, and an assessment does not restrict actual execution.
- Autonomous judgment: no verdict, threshold, gate, or approved state computed by toolprep.
- Tool lifecycle, registry ownership, scaffolding, or invocation steering.
- Language analysis implemented inside toolprep, cross-language process traversal, or exhaustive CLI classification.
- Background execution or scheduling, Python support, policy layering, or third-party runtime dependencies in assessed artifacts in the first usable version.

## How we validate the product

The guide's journeys supply intended outcomes for later tests. Before software implementation, write tests that distinguish unsupported policy from supported policy, provenance from certainty, content changes from reach changes, and permission patterns from actual reach. Cover unresolved imports, absent summaries, evaluator failure, and per-consumer baselines as well as successful assessments.

Documentation checks establish consistency and usable links, not implemented behavior. A future local evaluator test will not establish host permission coverage or a human's acceptance. Keep those evidence boundaries visible in reports and durable semantic intent in code comments. Every package stays in the 0.x series until the package contracts are declared stable, with no override; before the first usable version, make changes cleanly without compatibility shims or aliases.
