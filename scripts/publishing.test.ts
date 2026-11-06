/** Publishing contracts are exercised offline; no test authenticates or publishes. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

/** JSON dictionaries are verified without narrowing assertions. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Treat workflow and service JSON as untrusted input in the tests too. */
function record(value: unknown): Record<string, unknown> {
  assert.ok(isRecord(value));
  return value;
}

await test("CI validates every push and PR while publication requires owner dispatch on main", async () => {
  const ci = record(parse(await readFile(".github/workflows/ci.yml", "utf8")));
  const ciTriggers = record(ci.on);
  assert.deepEqual(Object.keys(ciTriggers).sort(), ["pull_request", "push"]);
  for (const trigger of Object.values(ciTriggers)) {
    assert.ok(
      trigger === null ||
        (isRecord(trigger) && Object.keys(trigger).length === 0),
      "validation must have no branch filters",
    );
  }
  for (const value of Object.values(record(ci.jobs))) {
    const validation = record(value);
    assert.ok(Array.isArray(validation.steps));
    const commands = validation.steps.map((step: unknown) => record(step).run);
    for (const command of [
      "pnpm install --frozen-lockfile",
      "pnpm build",
      "pnpm check",
      "pnpm test",
      "git diff --exit-code",
    ]) {
      assert.ok(commands.includes(command), `every branch must run ${command}`);
    }
  }
  const source = await readFile(".github/workflows/release.yml", "utf8");
  const workflow = record(parse(source));
  assert.deepEqual(Object.keys(record(workflow.on)), ["workflow_dispatch"]);
  const jobs = record(workflow.jobs);
  assert.deepEqual(Object.keys(jobs), ["publish"]);
  const job = record(jobs.publish);
  for (const guard of [
    "github.event_name == 'workflow_dispatch'",
    "github.ref == 'refs/heads/main'",
    "github.repository == 'mike-north/toolprep'",
    "github.actor == 'mike-north'",
  ]) {
    assert.ok(String(job.if).includes(guard), guard);
  }
  assert.equal(job["runs-on"], "ubuntu-latest");
  assert.equal(job.environment, "npm");
  assert.deepEqual(job.permissions, { contents: "read", "id-token": "write" });
  assert.ok(Array.isArray(job.steps));
  const steps = job.steps.map((step: unknown) => record(step));
  const commands = steps.map((step) => step.run);
  const required = [
    "pnpm install --frozen-lockfile",
    "pnpm check:changesets",
    "pnpm check:versions",
    "pnpm build",
    "pnpm check",
    "pnpm test",
    "git diff --exit-code",
    "pnpm release:plan",
    "pnpm release:publish",
  ];
  let previous = -1;
  for (const command of required) {
    const index = commands.indexOf(command);
    assert.ok(
      index > previous,
      `${command} must precede the next release boundary`,
    );
    previous = index;
  }
  assert.equal(
    steps[commands.indexOf("pnpm check:versions")]?.if,
    "${{ !cancelled() }}",
  );
  assert.ok(
    steps.some(
      (step) =>
        step.uses === "actions/setup-node@v6" &&
        record(step.with)["node-version-file"] === ".nvmrc",
    ),
  );
  assert.doesNotMatch(
    source,
    /NPM_TOKEN|NODE_AUTH_TOKEN|changesets\/action\/version/,
  );
  const scripts = record(
    record(JSON.parse(await readFile("package.json", "utf8"))).scripts,
  );
  assert.equal(
    scripts["version:packages"],
    "pnpm check:release && changeset version && pnpm install --lockfile-only --ignore-scripts --no-frozen-lockfile && pnpm check:release",
  );
  assert.equal(
    scripts["release:plan"],
    "pnpm check:release && node scripts/publishing.ts plan",
  );
  assert.equal(
    scripts["release:publish"],
    "pnpm check:release && node scripts/publish.ts .tmp/publish-plan.json",
  );
});

/** Each simulated owner run has its own local repository and fake service executables. */
async function fixture(
  run: (root: string, log: string) => Promise<void>,
): Promise<void> {
  await mkdir(".tmp", { recursive: true });
  const root = await mkdtemp(resolve(".tmp/publishing-"));
  try {
    for (const path of [
      "scripts",
      ".github/workflows",
      "bin",
      "packages/example",
    ]) {
      await mkdir(join(root, path), { recursive: true });
    }
    for (const path of [
      "setup-trusted-publishing.sh",
      "setup-trusted-publishing.ts",
      "publishing.ts",
    ]) {
      await copyFile(join("scripts", path), join(root, "scripts", path));
    }
    await copyFile(
      ".github/workflows/release.yml",
      join(root, ".github/workflows/release.yml"),
    );
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({
        name: "fixture",
        version: "0.0.0",
        private: true,
        type: "module",
        packageManager: "pnpm@11.28.10",
      }),
    );
    await writeFile(
      join(root, "pnpm-workspace.yaml"),
      "packages:\n  - packages/*\n",
    );
    await writeFile(
      join(root, "packages/example/package.json"),
      JSON.stringify({ name: "@fixture/example", version: "0.1.0" }),
    );
    // The fake only recognizes requests the setup contract permits. Unexpected calls fail.
    const fake = `#!${process.execPath}
import { appendFileSync } from 'node:fs';
import { basename } from 'node:path';
const command = basename(process.argv[1] ?? '');
const args: string[] = process.argv.slice(2);
appendFileSync(process.env.SERVICE_LOG ?? '', JSON.stringify([command, ...args]) + '\\n');
if (command === 'gh') {
  if (args[0] === 'repo') console.log(JSON.stringify({nameWithOwner: 'mike-north/toolprep'}));
  else if (args[1] === 'user') console.log(JSON.stringify({login: process.env.WRONG_OWNER ? 'outsider' : 'mike-north'}));
  else if (args.some(arg => arg.endsWith('deployment-branch-policies')) && !args.includes('POST')) console.log(JSON.stringify({branch_policies: [{name:'main',type:'branch'}]}));
  else if (args.includes('PUT')) console.log('{}');
  else process.exit(97);
} else if (command === 'npm') {
  if (args[0] === '--version') console.log(process.env.NPM_VERSION ?? '11.6.2');
  else if (args[0] === 'whoami') console.log('mike-north');
  else if (args[0] === 'view') { if (process.env.MISSING_PACKAGE) process.exit(1); console.log(JSON.stringify('0.1.0')); }
  else process.exit(98);
} else if (command === 'pnpm' && args[0] === '--version') {
  console.log(process.env.PNPM_VERSION ?? '11.28.10');
} else process.exit(99);
`;
    for (const command of ["gh", "npm", "pnpm"]) {
      const path = join(root, "bin", command);
      const source = join(root, "bin", `${command}.ts`);
      await writeFile(source, fake);
      await chmod(source, 0o755);
      await symlink(source, path);
    }
    // Shared installed packages are immutable inputs; services remain wholly fake.
    const link = spawnSync("ln", [
      "-s",
      resolve("node_modules"),
      join(root, "node_modules"),
    ]);
    assert.equal(link.status, 0);
    const git = spawnSync("git", ["init", "-b", "main", root], {
      encoding: "utf8",
    });
    assert.equal(git.status, 0, git.stderr);
    await run(root, join(root, "services.jsonl"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** Invoking the real wrapper verifies cwd handling and the TypeScript setup path. */
function setup(root: string, log: string, env: Record<string, string> = {}) {
  return spawnSync(
    "bash",
    [join(root, "scripts/setup-trusted-publishing.sh")],
    {
      cwd: join(root, "packages/example"),
      encoding: "utf8",
      input: "\n",
      env: {
        ...process.env,
        PATH: `${join(root, "bin")}:${process.env.PATH ?? ""}`,
        SERVICE_LOG: log,
        ...env,
      },
    },
  );
}

await test("owner setup targets workspace public packages and exact workflow/environment, never private root", async () => {
  await fixture(async (root, log) => {
    const result = setup(root, log);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /release.yml/);
    assert.match(result.stdout, /Environment name: npm/);
    assert.match(result.stdout, /@fixture\/example/);
    assert.match(result.stdout, /not verified.*publish/i);
    const calls = await readFile(log, "utf8");
    assert.match(calls, /environments\/npm/);
    assert.match(calls, /@fixture\/example/);
    assert.doesNotMatch(calls, /"publish"|"login"|"open"/);
    assert.doesNotMatch(calls, /"view","fixture"/);
  });
});

await test("setup fails before service mutation for broken workflow or zero publishable packages", async () => {
  for (const broken of ["workflow", "empty"]) {
    await fixture(async (root, log) => {
      if (broken === "workflow") {
        const path = join(root, ".github/workflows/release.yml");
        await writeFile(
          path,
          (await readFile(path, "utf8")).replace(
            "environment: npm",
            "environment: wrong",
          ),
        );
      } else {
        await writeFile(
          join(root, "packages/example/package.json"),
          JSON.stringify({
            name: "@fixture/example",
            version: "0.1.0",
            private: true,
          }),
        );
      }
      const result = setup(root, log);
      assert.notEqual(result.status, 0);
      assert.match(
        result.stderr,
        broken === "workflow" ? /environment/i : /no publishable packages/i,
      );
      await assert.rejects(readFile(log), { code: "ENOENT" });
    });
  }
});

await test("setup stops for wrong account or missing registry package before environment writes", async () => {
  for (const env of [{ WRONG_OWNER: "1" }, { MISSING_PACKAGE: "1" }]) {
    await fixture(async (root, log) => {
      const result = setup(root, log, env);
      assert.notEqual(result.status, 0);
      assert.doesNotMatch(await readFile(log, "utf8"), /"PUT"|"POST"/);
    });
  }
});

/** Native npm supplies OIDC publication; pnpm remains the workspace/planning tool. */
const runtimeCases: readonly {
  readonly npm: string | undefined;
  readonly expected: number;
}[] = [
  { npm: "11.5.0", expected: 1 },
  { npm: "10.9.3", expected: 1 },
  { npm: "11.5.1", expected: 0 },
  { npm: "11.6.2", expected: 0 },
  { npm: "12.0.0", expected: 0 },
  { npm: "not-a-version", expected: 1 },
  { npm: undefined, expected: 1 },
];
for (const entry of runtimeCases) {
  await test(`native npm OIDC runtime validates ${entry.npm ?? "unavailable client"}`, async () => {
    await fixture(async (root, log) => {
      if (entry.npm === undefined) {
        await rm(join(root, "bin/npm"));
        await rm(join(root, "bin/npm.ts"));
      }
      const result = spawnSync(
        process.execPath,
        [resolve("scripts/publishing.ts"), "runtime"],
        {
          cwd: root,
          encoding: "utf8",
          env: {
            ...process.env,
            PATH: join(root, "bin"),
            SERVICE_LOG: log,
            PNPM_VERSION: "unsupported",
            NPM_VERSION: entry.npm,
          },
        },
      );
      assert.equal(
        result.status,
        entry.expected,
        result.stdout + result.stderr,
      );
      if (entry.npm !== undefined) {
        const calls = await readFile(log, "utf8");
        assert.match(calls, /"npm","--version"/);
        assert.doesNotMatch(calls, /"pnpm","--version"/);
      }
    });
  });
}

await test("owner setup retains npm login and registry preflight and explains dispatch-only publication", async () => {
  await fixture(async (root, log) => {
    const result = setup(root, log, {
      NPM_VERSION: "11.6.2",
      PNPM_VERSION: "unsupported",
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const calls = await readFile(log, "utf8");
    assert.match(calls, /"npm","whoami"/);
    assert.match(calls, /"npm","view","@fixture\/example"/);
    assert.match(result.stdout, /owner-dispatched.*main/i);
    assert.match(result.stdout, /merge.*never.*publish/i);
    assert.match(result.stdout, /Workflow filename: release.yml/);
    assert.match(result.stdout, /Environment name: npm/);
    assert.doesNotMatch(result.stdout, /attestations|--provenance/);
  });
});
