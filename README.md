# toolprep

**Know what a script can reach before you let it run unattended.**

toolprep reads an executable that a host will run (a shell script, a shebang'd TypeScript module,
a hook, a plugin script or an MCP server launch command) and reports what it can do: which
programs it runs, which hosts it contacts, which files it reads and writes, and whether it touches
credentials. It works the same way whoever wrote the program, a person or an agent.

toolprep informs; you decide. It produces evidence for a person to judge, not a pass or fail.

## Status

**toolprep is not usable yet.** There is no package to install, and no CLI or API. The design is
in draft and the engine has not started. Watch or star the repository to follow along, and see the
[integration guide](./docs/integration-guide.md) for how it is meant to work.

Releases will stay in the 0.x series until the contracts are stable.

## How it is meant to be used

You point toolprep at a program and a single reach policy that says what it may execute, reach
over the network, read and write, and which credentials it may use. toolprep then gives you:

- **Feedback while you write the program.** Results appear locally as you iterate, so an author
  (human or agent) can fix a problem before asking for review.
- **Findings for the reviewer.** The same results as [SARIF](https://sarifweb.azurewebsites.net/),
  so they show up as review comments on a GitHub pull request.
- **A readiness record.** A summary of what the program reaches, which policy statements could
  actually be checked for its language, and any exceptions granted with their reasons.
- **Drift on reassessment.** When the program changes, toolprep compares it with what you
  accepted last time. A change that keeps the same reach stays quiet; a change that adds a host or
  a credential path is called out.

Shell and TypeScript are the first languages. toolprep runs on demand (from CI, at install or at
session start); it is not a daemon or a sandbox.

## Getting started (contributors)

You need Node.js 24 or later. pnpm is pinned in `package.json` and provided through
[corepack](https://nodejs.org/api/corepack.html).

```sh
git clone https://github.com/mike-north/toolprep.git
cd toolprep
corepack enable
pnpm install --frozen-lockfile
pnpm build
pnpm check
pnpm test
```

Read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request, and
[SECURITY.md](./SECURITY.md) to report a vulnerability.

## Learn more

- [Integration guide](./docs/integration-guide.md) (draft): the intended experience for authors,
  reviewers and consumers.
- [Product principles](./docs/product-principles.md) (draft): what toolprep is for, and what it
  deliberately is not.
- [Tooling](./docs/tooling.md): how the build, checks and releases work.
- [AGENTS.md](./AGENTS.md): repository rules, and how toolprep fits with
  [sh-ast](https://github.com/mike-north/sh-ast), eslint-sh, toolfab and the other projects it
  works with.

## License

[MIT](./LICENSE)
