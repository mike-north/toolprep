/** Real Changesets plans consume fake registry evidence; native npm is always a local fake. */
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

/** JSON fixture outputs remain untrusted until their dictionary shape is checked. */
function record(value: unknown): Record<string, unknown> {
  assert.ok(
    typeof value === "object" && value !== null && !Array.isArray(value),
  );
  return Object.fromEntries(Object.entries(value));
}

/** All subprocess clients are fixture-local; unexpected commands fail rather than forward. */
async function fixture(
  run: (root: string, env: NodeJS.ProcessEnv) => Promise<void>,
): Promise<void> {
  await mkdir(".tmp", { recursive: true });
  const root = await mkdtemp(resolve(".tmp/native-publish-"));
  try {
    for (const path of [
      "bin",
      ".changeset",
      ".github/workflows",
      "packages/example",
      "packages/dependent",
    ]) {
      await mkdir(join(root, path), { recursive: true });
    }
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
    await copyFile(
      ".changeset/config.json",
      join(root, ".changeset/config.json"),
    );
    await copyFile(
      ".github/workflows/release.yml",
      join(root, ".github/workflows/release.yml"),
    );
    await writeFile(
      join(root, "packages/example/package.json"),
      JSON.stringify({
        name: "example",
        version: "0.1.0",
        publishConfig: { access: "public" },
      }),
    );
    await writeFile(
      join(root, "packages/dependent/package.json"),
      JSON.stringify({
        name: "dependent",
        version: "0.1.0",
        publishConfig: { access: "public" },
        dependencies: { example: "workspace:0.1.0" },
      }),
    );
    await symlink(resolve("node_modules"), join(root, "node_modules"));
    const fake = `#!${process.execPath}
import { appendFileSync } from 'node:fs';
import { basename } from 'node:path';
const command = basename(process.argv[1] ?? '');
const args: string[] = process.argv.slice(2);
appendFileSync(process.env.FIXTURE_CALLS ?? '', JSON.stringify({command, args, cwd:process.cwd()}) + '\\n');
if (command === 'pnpm') {
  if (args[0] === '--version') console.log('11.28.10');
  else if (args[0] === 'info') {
    const versions: unknown = JSON.parse(process.env.FIXTURE_VERSIONS ?? '[]');
    console.log(JSON.stringify({versions, 'dist-tags': {latest: '0.1.0'}}));
  } else process.exit(97);
} else if (command === 'npm') {
  if (args[0] === '--version') console.log(process.env.NPM_VERSION ?? '11.6.2');
  else if (args[0] === 'publish') { if (process.env.FAIL_PUBLISH) process.exit(1); }
  else process.exit(98);
} else process.exit(99);
`;
    for (const command of ["npm", "pnpm"]) {
      const source = join(root, "bin", `${command}.ts`);
      await writeFile(source, fake);
      await chmod(source, 0o755);
      await symlink(source, join(root, "bin", command));
    }
    await run(root, {
      ...process.env,
      PATH: join(root, "bin"),
      FIXTURE_CALLS: join(root, "calls.jsonl"),
      FIXTURE_VERSIONS: '["0.0.1"]',
      GITHUB_ACTIONS: "true",
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_REF: "refs/heads/main",
      GITHUB_REPOSITORY: "mike-north/toolprep",
      GITHUB_ACTOR: "mike-north",
      ACTIONS_ID_TOKEN_REQUEST_URL: "https://oidc.invalid",
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: "fixture-only",
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** The real command boundary is exercised, including exit status and diagnostics. */
function invoke(
  root: string,
  env: NodeJS.ProcessEnv,
  script: string,
  args: readonly string[],
) {
  return spawnSync(process.execPath, [resolve("scripts", script), ...args], {
    cwd: root,
    encoding: "utf8",
    env,
  });
}

/** Decode fake service calls without silently accepting malformed intercepted evidence. */
async function calls(root: string): Promise<Record<string, unknown>[]> {
  let source: string;
  try {
    source = await readFile(join(root, "calls.jsonl"), "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
  return source
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => record(JSON.parse(line)));
}

/** Publication calls are distinct from version checks and fake registry transport. */
async function publications(root: string) {
  return (await calls(root)).filter(
    (call) =>
      call.command === "npm" &&
      Array.isArray(call.args) &&
      call.args[0] === "publish",
  );
}

/** Concrete intended plan entries come from the fixture source contracts. */
const example = {
  kind: "publish",
  name: "example",
  version: "0.1.0",
  access: "public",
  tag: "latest",
};
const dependent = { ...example, name: "dependent" };

await test("real installed publish-plan orders unpublished packages; native npm rerun is a deliberate no-op", async (context) => {
  await fixture(async (root, env) => {
    const cli = record(
      JSON.parse(
        await readFile(
          new URL(import.meta.resolve("@changesets/cli/package.json")),
          "utf8",
        ),
      ),
    );
    assert.equal(cli.version, "3.0.3");
    const planned = invoke(root, env, "publishing.ts", ["plan"]);
    assert.equal(planned.status, 0, planned.stdout + planned.stderr);
    const plan: unknown = JSON.parse(
      await readFile(join(root, ".tmp/publish-plan.json"), "utf8"),
    );
    assert.deepEqual(plan, { version: 1, plan: [[example], [dependent]] });
    assert.equal(
      (await calls(root)).filter(
        (call) =>
          call.command === "pnpm" &&
          Array.isArray(call.args) &&
          call.args[0] === "info",
      ).length,
      2,
    );
    assert.deepEqual(await publications(root), []);
    const published = invoke(root, env, "publish.ts", [
      ".tmp/publish-plan.json",
    ]);
    assert.equal(published.status, 0, published.stdout + published.stderr);
    assert.deepEqual(
      await publications(root),
      ["example", "dependent"].map((name) => ({
        command: "npm",
        args: ["publish", "--access", "public", "--tag", "latest"],
        cwd: join(root, "packages", name),
      })),
    );
    const rerun = invoke(
      root,
      { ...env, FIXTURE_VERSIONS: '["0.0.1","0.1.0"]' },
      "publishing.ts",
      ["plan"],
    );
    assert.equal(rerun.status, 0, rerun.stdout + rerun.stderr);
    assert.deepEqual(
      JSON.parse(await readFile(join(root, ".tmp/publish-plan.json"), "utf8")),
      { version: 1, plan: [] },
    );
    const before = await publications(root);
    const noOp = invoke(root, env, "publish.ts", [".tmp/publish-plan.json"]);
    assert.equal(noOp.status, 0, noOp.stdout + noOp.stderr);
    assert.match(noOp.stdout, /already published; nothing to do/i);
    assert.deepEqual(await publications(root), before);
    context.diagnostic(
      `Real CLI plan: ${JSON.stringify(plan)}; rerun: ${noOp.stdout.trim()}; native npm calls: ${JSON.stringify(before)}`,
    );
  });
});

await test("zero public packages produce a real empty plan and truthful no-op", async () => {
  await fixture(async (root, env) => {
    await rm(join(root, "packages"), { recursive: true });
    const result = invoke(root, env, "publishing.ts", ["plan"]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual(
      JSON.parse(await readFile(join(root, ".tmp/publish-plan.json"), "utf8")),
      { version: 1, plan: [] },
    );
    const publish = invoke(root, env, "publish.ts", [".tmp/publish-plan.json"]);
    assert.equal(publish.status, 0, publish.stdout + publish.stderr);
    assert.match(publish.stdout, /no publishable packages; nothing to do/i);
    assert.deepEqual(await publications(root), []);
    assert.ok(
      !(await calls(root)).some(
        (call) => Array.isArray(call.args) && call.args[0] === "info",
      ),
    );
  });
});

/** Guard failures must precede every registry/publication request, even for a missing plan. */
const unauthorized: readonly Readonly<Record<string, string | undefined>>[] = [
  { GITHUB_ACTIONS: "false" },
  { GITHUB_EVENT_NAME: "push" },
  { GITHUB_EVENT_NAME: "pull_request" },
  { GITHUB_REF: "refs/heads/feature" },
  { GITHUB_REPOSITORY: "outsider/toolprep" },
  { GITHUB_ACTOR: "outsider" },
  { ACTIONS_ID_TOKEN_REQUEST_URL: undefined },
  { ACTIONS_ID_TOKEN_REQUEST_TOKEN: undefined },
];
for (const [index, override] of unauthorized.entries()) {
  await test(`owner dispatch guard rejects context ${String(index)} before registry and publication`, async () => {
    await fixture(async (root, env) => {
      for (const [script, args] of [
        ["publishing.ts", ["plan"]],
        ["publish.ts", ["missing-plan.json"]],
      ] as const) {
        const result = invoke(root, { ...env, ...override }, script, args);
        assert.equal(result.status, 1, result.stdout + result.stderr);
        assert.match(result.stderr, /owner-dispatched main workflow/i);
        assert.deepEqual(await calls(root), []);
      }
    });
  });
}

/** Unknown/ambiguous authority is rejected in full before the first publication. */
const invalidPlans: Readonly<Record<string, unknown>> = {
  "wrong schema": { version: 2, plan: [] },
  "missing plan": { version: 1 },
  "invalid chunk": { version: 1, plan: [example] },
  "unknown package after valid entry": {
    version: 1,
    plan: [[example], [{ ...example, name: "unknown" }]],
  },
  "wrong version": { version: 1, plan: [[{ ...example, version: "0.2.0" }]] },
  "nonzero major": { version: 1, plan: [[{ ...example, version: "1.0.0" }]] },
  "invalid semver": {
    version: 1,
    plan: [[{ ...example, version: "0.1.0-01" }]],
  },
  "wrong access": {
    version: 1,
    plan: [[{ ...example, access: "restricted" }]],
  },
  "wrong tag": { version: 1, plan: [[{ ...example, tag: "unrequested" }]] },
  "unsafe tag": { version: 1, plan: [[{ ...example, tag: "--flag" }]] },
  "tag-only operation": {
    version: 1,
    plan: [[{ ...example, kind: "tag-only" }]],
  },
  "duplicate chunk entry": { version: 1, plan: [[example, example]] },
  "duplicate across chunks": { version: 1, plan: [[example], [example]] },
  "arbitrary path": { version: 1, plan: [[{ ...example, path: "/outside" }]] },
};
for (const [name, plan] of Object.entries(invalidPlans)) {
  await test(`native publication rejects ${name} without publishing anything`, async () => {
    await fixture(async (root, env) => {
      await writeFile(join(root, "plan.json"), JSON.stringify(plan));
      const result = invoke(root, env, "publish.ts", ["plan.json"]);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stderr, /invalid|unexpected|duplicate/i);
      assert.deepEqual(await publications(root), []);
    });
  });
}

await test("private or invalid source manifests cannot authorize a planned publication", async () => {
  for (const change of [
    { private: true },
    { version: "1.0.0" },
    { version: "0.1.0-01" },
  ]) {
    await fixture(async (root, env) => {
      const path = join(root, "packages/example/package.json");
      const manifest = record(JSON.parse(await readFile(path, "utf8")));
      await writeFile(path, JSON.stringify({ ...manifest, ...change }));
      await writeFile(
        join(root, "plan.json"),
        JSON.stringify({
          version: 1,
          plan: [
            [
              {
                ...example,
                ...(change.version ? { version: change.version } : {}),
              },
            ],
          ],
        }),
      );
      const result = invoke(root, env, "publish.ts", ["plan.json"]);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.deepEqual(await publications(root), []);
    });
  }
});
