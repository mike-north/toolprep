/** Publishing contracts are exercised offline; no test authenticates or publishes. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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

await test("CI validates every push and PR while release runs only for pushes to main", async () => {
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
  assert.deepEqual(record(workflow.on), { push: { branches: ["main"] } });
  const jobs = record(workflow.jobs);
  assert.deepEqual(Object.keys(jobs), ["release"]);
  const job = record(jobs.release);
  assert.equal(job.if, "github.repository == 'mike-north/toolprep'");
  assert.equal(job["runs-on"], "ubuntu-latest");
  assert.equal(job.environment, "npm");
  assert.deepEqual(job.permissions, {
    contents: "write",
    "pull-requests": "write",
    "id-token": "write",
  });
  assert.doesNotMatch(source, /NPM_TOKEN|NODE_AUTH_TOKEN|npm_config_/i);
  assert.ok(Array.isArray(job.steps));
  const steps = job.steps.map((step: unknown) => record(step));
  const commands = steps.map((step) => step.run);
  const installIndex = commands.indexOf("pnpm install --frozen-lockfile");
  const actionIndex = steps.findIndex(
    (step) => step.uses === "changesets/action@v1",
  );
  assert.ok(installIndex >= 0, "install must be frozen");
  assert.ok(actionIndex > installIndex, "the action runs after the install");
  assert.ok(
    steps.some(
      (step) =>
        step.uses === "actions/setup-node@v6" &&
        record(step.with)["node-version-file"] === ".nvmrc",
    ),
  );
  assert.deepEqual(record(steps[actionIndex]?.with), {
    version: "pnpm version-packages",
    publish: "pnpm release",
    title: "Version Packages",
    commit: "Version Packages",
  });
});

await test("versioning and publication run the 0.x gates around Changesets and publish through changeset publish", async () => {
  const scripts = record(
    record(JSON.parse(await readFile("package.json", "utf8"))).scripts,
  );
  assert.equal(
    scripts["version-packages"],
    "pnpm check:release && changeset version && pnpm install --lockfile-only --ignore-scripts --no-frozen-lockfile && pnpm check:release",
  );
  assert.equal(
    scripts.release,
    "pnpm build && pnpm check && pnpm test && pnpm check:release && git diff --exit-code && changeset publish",
  );
  for (const retired of [
    "version:packages",
    "release:plan",
    "release:publish",
  ]) {
    assert.equal(scripts[retired], undefined, `${retired} is retired`);
  }
});

await test("the release workflow check rejects tokens, other triggers, a missing environment or missing OIDC permission", async () => {
  const good = await readFile(".github/workflows/release.yml", "utf8");
  const mutations: readonly (readonly [string, string, RegExp])[] = [
    ["environment: npm", "environment: wrong", /environment/i],
    ["id-token: write", "id-token: read", /id-token/],
    ["pull-requests: write", "pull-requests: read", /pull-requests/],
    ["branches: [main]", "branches: [main, dev]", /push to main/i],
    ["push:", "workflow_dispatch:", /push to main/i],
    [
      "title: Version Packages",
      "title: Release\n          env_marker: NPM_TOKEN",
      /token/i,
    ],
  ];
  for (const [from, to, expected] of mutations) {
    assert.ok(good.includes(from), `fixture anchor ${from}`);
    await fixture(async (root) => {
      await writeFile(
        join(root, ".github/workflows/release.yml"),
        good.replace(from, to),
      );
      const result = spawnSync(
        process.execPath,
        [resolve("scripts/publishing.ts"), "check"],
        { cwd: root, encoding: "utf8" },
      );
      assert.notEqual(result.status, 0, from);
      assert.match(result.stderr, expected);
    });
  }
});

await test("zero public packages: no changesets means no release plan and publishing publishes nothing", async () => {
  await fixture(async (root, log) => {
    await mkdir(join(root, ".changeset"), { recursive: true });
    await writeFile(
      join(root, ".changeset/config.json"),
      JSON.stringify({
        changelog: "@changesets/cli/changelog",
        commit: false,
        access: "restricted",
        baseBranch: "main",
      }),
    );
    // Only the private root remains: the example package is private here.
    await writeFile(
      join(root, "packages/example/package.json"),
      JSON.stringify({
        name: "@fixture/example",
        version: "0.1.0",
        private: true,
      }),
    );
    const changeset = fileURLToPath(
      import.meta.resolve("@changesets/cli/bin.js"),
    );
    const env = {
      ...process.env,
      PATH: `${join(root, "bin")}:${process.env.PATH ?? ""}`,
      SERVICE_LOG: log,
    };
    // No changeset files: the Changesets action keys on this to skip versioning, so no
    // Version Packages pull request is opened.
    assert.deepEqual(await readdir(join(root, ".changeset")), ["config.json"]);
    const publish = spawnSync(process.execPath, [changeset, "publish"], {
      cwd: root,
      encoding: "utf8",
      env,
    });
    assert.equal(publish.status, 0, publish.stdout + publish.stderr);
    assert.match(
      publish.stdout + publish.stderr,
      /No unpublished projects to publish/,
    );
    let calls = "";
    try {
      calls = await readFile(log, "utf8");
    } catch {
      // No registry or publish client was invoked at all.
    }
    assert.doesNotMatch(calls, /"publish"|"info"|"pack"/);
  });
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

await test("owner setup retains npm login and registry preflight and explains the Version Packages release flow", async () => {
  await fixture(async (root, log) => {
    const result = setup(root, log, {
      NPM_VERSION: "11.6.2",
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const calls = await readFile(log, "utf8");
    assert.match(calls, /"npm","whoami"/);
    assert.match(calls, /"npm","view","@fixture\/example"/);
    assert.match(result.stdout, /Version Packages/);
    assert.match(result.stdout, /merging.*publish/i);
    assert.doesNotMatch(result.stdout, /owner-dispatched|dispatch/i);
    assert.match(result.stdout, /Workflow filename: release.yml/);
    assert.match(result.stdout, /Environment name: npm/);
    assert.doesNotMatch(result.stdout, /attestations|--provenance/);
  });
});
