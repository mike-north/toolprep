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

await test("release workflow confines version and OIDC publishing to main with independent gates", async () => {
  const source = await readFile(".github/workflows/release.yml", "utf8");
  const workflow = record(parse(source));
  const triggers = record(workflow.on);
  assert.deepEqual(Object.keys(triggers), ["push"]);
  assert.deepEqual(record(triggers.push).branches, ["main"]);
  const jobs = record(workflow.jobs);
  for (const name of ["prepare", "version", "publish"]) {
    const job = record(jobs[name]);
    assert.match(String(job.if), /github.ref == 'refs\/heads\/main'/);
    assert.match(String(job.if), /github.repository == 'mike-north\/toolprep'/);
    assert.ok(Array.isArray(job.steps));
    const steps = job.steps.map((step: unknown) => record(step));
    const commands = steps.map((step) => step.run);
    const g1 = commands.indexOf("pnpm check:changesets");
    const g2 = commands.indexOf("pnpm check:versions");
    assert.ok(g1 >= 0 && g2 > g1);
    assert.equal(steps[g2]?.if, "${{ !cancelled() }}");
    assert.ok(commands.includes("pnpm install --frozen-lockfile"));
    assert.ok(
      steps.some(
        (step) =>
          step.uses === "actions/setup-node@v6" &&
          record(step.with)["node-version-file"] === ".nvmrc",
      ),
    );
    if (name === "publish") {
      assert.equal(job.environment, "npm");
      assert.equal(record(job.permissions)["id-token"], "write");
      assert.equal(record(job.permissions).contents, "read");
      assert.match(String(job.if), /needs.prepare.outputs.mode == 'publish'/);
      assert.ok(commands.includes("pnpm release:publish"));
    } else {
      assert.equal(record(job.permissions)["id-token"], undefined);
    }
    if (name === "version") {
      const step = steps.find(
        (step) => step.uses === "changesets/action/version@v2",
      );
      assert.ok(step);
      assert.equal(record(step.with).script, "pnpm version:packages");
    }
  }
  assert.doesNotMatch(source, /NPM_TOKEN|NODE_AUTH_TOKEN/);
  const manifest = record(JSON.parse(await readFile("package.json", "utf8")));
  const scripts = record(manifest.scripts);
  assert.equal(
    scripts["version:packages"],
    "pnpm check:release && changeset version && pnpm check:release",
  );
  assert.match(String(scripts["release:publish"]), /^pnpm check:release && /);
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
    const fake = `#!/usr/bin/env node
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
  if (args[0] === '--version') console.log('11.6.2');
  else if (args[0] === 'whoami') console.log('mike-north');
  else if (args[0] === 'view') { if (process.env.MISSING_PACKAGE) process.exit(1); console.log(JSON.stringify('0.1.0')); }
  else process.exit(98);
} else process.exit(99);
`;
    for (const command of ["gh", "npm"]) {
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

await test("publish entrypoint fails honestly when there are zero public packages", () => {
  const result = spawnSync(
    process.execPath,
    [resolve("scripts/publishing.ts"), "publish"],
    { encoding: "utf8" },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /no publishable packages/i);
});

await test("OIDC runtime requires Node 24 and npm 11.5.1 or newer", async () => {
  await fixture(async (root, log) => {
    const binary = join(root, "bin/npm.ts");
    for (const [version, expected] of [
      ["11.5.0", 1],
      ["10.9.3", 1],
      ["11.5.1", 0],
      ["11.6.2", 0],
      ["garbage", 1],
    ] as const) {
      await writeFile(
        binary,
        `#!/usr/bin/env node\nconsole.log(${JSON.stringify(version)});\n`,
      );
      const result = spawnSync(
        process.execPath,
        [resolve("scripts/publishing.ts"), "runtime"],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            PATH: `${join(root, "bin")}:${process.env.PATH ?? ""}`,
            SERVICE_LOG: log,
          },
        },
      );
      assert.equal(result.status, expected, result.stdout + result.stderr);
    }
  });
});
