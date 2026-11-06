/** Tooling contracts are exercised with invalid programs rather than config snapshots. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Extractor, ExtractorConfig } from "@microsoft/api-extractor";
import { ESLint } from "eslint";
import type { Linter } from "eslint";

/** Tool-owned JSON and ESLint's untyped config result need runtime shape checks. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Assert the semantic policy without trusting ESLint's untyped config return. */
function assertStrictConfig(config: unknown): void {
  assert.ok(isRecord(config) && isRecord(config.rules));
  const explicitAny: unknown =
    config.rules["@typescript-eslint/no-explicit-any"];
  assert.ok(Array.isArray(explicitAny));
  assert.equal(explicitAny[0], 2);
  assert.ok(isRecord(config.languageOptions));
  assert.ok(isRecord(config.languageOptions.parserOptions));
  assert.equal(config.languageOptions.parserOptions.projectService, true);
}

/** Use a configured source path so the real project service supplies type information. */
async function diagnostics(source: string): Promise<Linter.LintMessage[]> {
  const eslint = new ESLint();
  const [result] = await eslint.lintText(source, {
    filePath: "scripts/check-release.ts",
  });
  assert.ok(result, "ESLint must return a result for the supplied source");
  return result.messages;
}

await test("explicit any and unsafe use of untyped JSON fail lint", async () => {
  const messages = await diagnostics(
    'const value: any = JSON.parse("{}");\nconsole.log(value.field);\n',
  );
  for (const rule of [
    "no-explicit-any",
    "no-unsafe-assignment",
    "no-unsafe-member-access",
  ]) {
    assert.ok(
      messages.some(
        (message) => message.ruleId === `@typescript-eslint/${rule}`,
      ),
      rule,
    );
  }
});

await test("unsafe calls, arguments, returns, and narrowing assertions fail lint", async () => {
  const messages = await diagnostics(`
const value: unknown = JSON.parse("{}");
console.log(value as { name: string });
const parsed = JSON.parse("{}");
parsed();
function read() { return JSON.parse("{}"); }
function consume(input: string) { console.log(input); }
consume(parsed);
console.log(read());
`);
  for (const rule of [
    "no-unsafe-call",
    "no-unsafe-argument",
    "no-unsafe-return",
    "no-unsafe-type-assertion",
  ]) {
    assert.ok(
      messages.some(
        (message) => message.ruleId === `@typescript-eslint/${rule}`,
      ),
      rule,
    );
  }
});

await test("future workspace TypeScript extensions receive strict rules", async () => {
  const eslint = new ESLint();
  for (const extension of ["ts", "tsx", "mts", "cts"]) {
    const config: unknown = await eslint.calculateConfigForFile(
      `packages/example/src/index.${extension}`,
    );
    assertStrictConfig(config);
  }
});

await test("disable directives need their own descriptions and must be used", async () => {
  const messages = await diagnostics(
    "// eslint-disable-next-line @typescript-eslint/no-explicit-any\nconst value: any = 1;\nconsole.log(value);\n",
  );
  assert.ok(
    messages.some(
      (message) =>
        message.ruleId ===
        "@eslint-community/eslint-comments/require-description",
    ),
  );
  const unused = await diagnostics(
    "// eslint-disable-next-line @typescript-eslint/no-explicit-any -- A deliberate unused suppression.\nconst value: unknown = 1;\nconsole.log(value);\n",
  );
  assert.ok(
    unused.some(
      (message) =>
        message.severity === 2 &&
        (message.ruleId ===
          "@eslint-community/eslint-comments/no-unused-disable" ||
          message.message.includes("Unused eslint-disable directive")),
    ),
  );
});

await test("unknown narrowed before use passes without suppression", async () => {
  assert.deepEqual(
    await diagnostics(
      'const value: unknown = JSON.parse("1");\nif (typeof value === "number") { console.log(value + 1); }\n',
    ),
    [],
  );
});

/** Temporary workspaces exercise the same compiler and CLIs that CI invokes. */
async function fixture(run: (root: string) => Promise<void>): Promise<void> {
  await mkdir(".tmp", { recursive: true });
  const root = await mkdtemp(resolve(".tmp/tooling-"));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

await test("implicit any fails type checking", async () => {
  await fixture(async (root) => {
    await writeFile(
      join(root, "tsconfig.json"),
      JSON.stringify({
        extends: resolve("tsconfig.json"),
        include: ["index.ts"],
      }),
    );
    await writeFile(
      join(root, "index.ts"),
      "export function identity(value) { return value; }\n",
    );
    const result = spawnSync(
      resolve("node_modules/.bin/tsc"),
      ["--project", root, "--noEmit"],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 2, result.stdout + result.stderr);
    assert.match(result.stdout, /implicitly has an 'any' type/);
  });
});

await test("syncpack catches workspace version drift without changing range style", async () => {
  await fixture(async (root) => {
    await mkdir(join(root, "packages/example"), { recursive: true });
    await copyFile(".syncpackrc.json", join(root, ".syncpackrc.json"));
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({
        private: true,
        devDependencies: { typescript: "~6.0.3" },
      }),
    );
    const manifest = join(root, "packages/example/package.json");
    const lint = () =>
      spawnSync(resolve("node_modules/.bin/syncpack"), ["lint"], {
        cwd: root,
        encoding: "utf8",
      });
    await writeFile(
      manifest,
      JSON.stringify({ dependencies: { typescript: "~6.0.2" } }),
    );
    assert.equal(lint().status, 1);
    await writeFile(
      manifest,
      JSON.stringify({ dependencies: { typescript: "~6.0.3" } }),
    );
    const result = lint();
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
});

await test("the extractor base detects API drift and produces documenter input", async () => {
  await fixture(async (root) => {
    await mkdir(join(root, "dist"));
    await mkdir(join(root, "api-report"));
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({ name: "example", version: "0.1.0" }),
    );
    await writeFile(
      join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: { strict: true, noImplicitAny: true },
        include: ["dist/*.d.ts"],
      }),
    );
    const configPath = join(root, "api-extractor.json");
    await writeFile(
      configPath,
      JSON.stringify({ extends: resolve("api-extractor-base.json") }),
    );
    const declaration = join(root, "dist/index.d.ts");
    await writeFile(
      declaration,
      "/** The public greeting. @public */\nexport declare function greet(): string;\n",
    );
    const config = ExtractorConfig.loadFileAndPrepare(configPath);
    const invoke = (localBuild: boolean) =>
      Extractor.invoke(config, {
        localBuild,
        messageCallback: (message) => {
          message.handled = true;
        },
      });
    assert.equal(
      invoke(false).succeeded,
      false,
      "a missing committed report must fail",
    );
    assert.equal(invoke(true).succeeded, true);
    assert.equal(invoke(false).succeeded, true);
    const result = spawnSync(
      fileURLToPath(
        new URL(
          "./bin/api-documenter",
          import.meta.resolve("@microsoft/api-documenter/package.json"),
        ),
      ),
      ["markdown", "-i", join(root, "temp"), "-o", join(root, "docs/api")],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(
      await readFile(join(root, "docs/api/example.greet.md"), "utf8"),
      /greet/,
    );
    await writeFile(
      declaration,
      "/** The public greeting. @public */\nexport declare function greet(name: string): string;\n",
    );
    assert.equal(
      invoke(false).succeeded,
      false,
      "a changed signature must fail without updating the report",
    );
  });
});

await test("ESLint loads the strict TypeScript configuration directly", async () => {
  const eslint = new ESLint({
    overrideConfigFile: resolve("eslint.config.ts"),
  });
  const config: unknown = await eslint.calculateConfigForFile(
    "scripts/check-release.ts",
  );
  assertStrictConfig(config);
});

await test("the tooling test entrypoint is TypeScript and runs through the package script", async () => {
  const source = await readFile("scripts/tooling.test.ts", "utf8");
  assert.match(
    source,
    /ESLint loads the strict TypeScript configuration directly/,
  );
  const manifest: unknown = JSON.parse(await readFile("package.json", "utf8"));
  assert.ok(isRecord(manifest) && isRecord(manifest.scripts));
  assert.equal(
    manifest.scripts["test:tooling"],
    "node --test scripts/tooling.test.ts",
  );
  for (const legacy of ["eslint.config.js", "scripts/tooling.test.mjs"]) {
    await assert.rejects(readFile(legacy), { code: "ENOENT" });
  }
});

await test("pnpm check rejects an implicit any in its maintained test helper", async (context) => {
  await fixture(async (root) => {
    const tracked = spawnSync("git", ["ls-files", "-z"], { encoding: "utf8" });
    assert.equal(tracked.status, 0, tracked.stderr);
    // Copy maintained inputs, including pending test edits, without sharing mutable files.
    for (const path of tracked.stdout.split("\0").filter(Boolean)) {
      const target = join(root, path);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(path, target);
    }
    await cp("node_modules", join(root, "node_modules"), { recursive: true });
    const path = join(root, "scripts/tooling.test.ts");
    const source = await readFile(path, "utf8");
    const typed =
      "async function fixture(run: (root: string) => Promise<void>): Promise<void>";
    assert.ok(source.includes(typed));
    await writeFile(
      path,
      source.replace(typed, "async function fixture(run): Promise<void>"),
    );
    const invoke = () =>
      spawnSync("pnpm", ["check"], { cwd: root, encoding: "utf8" });
    const invalid = invoke();
    assert.ifError(invalid.error);
    assert.notEqual(invalid.status, 0);
    assert.match(
      invalid.stdout + invalid.stderr,
      /scripts\/tooling\.test\.ts\(\d+,\d+\): error TS7006: Parameter 'run' implicitly has an 'any' type/,
    );
    context.diagnostic(
      (invalid.stdout + invalid.stderr)
        .split("\n")
        .filter((line) => line.includes("TS7006"))
        .join("\n"),
    );
    await writeFile(path, source);
    const valid = invoke();
    assert.ifError(valid.error);
    assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  });
});

await test("the ecosystem map remains byte-for-byte intact including the rename", async () => {
  const instructions = await readFile("AGENTS.md", "utf8");
  const begin = "<!-- BEGIN ECOSYSTEM RESPONSIBILITY MAP -->\n";
  const end = "<!-- END ECOSYSTEM RESPONSIBILITY MAP -->";
  assert.equal(
    instructions.split(begin).length,
    2,
    "one begin marker is required",
  );
  assert.equal(instructions.split(end).length, 2, "one end marker is required");
  const start = instructions.indexOf(begin);
  const stop = instructions.indexOf(end);
  assert.ok(start >= 0 && stop > start);
  const map = instructions.slice(start + begin.length, stop);
  assert.ok(
    map.endsWith("\n"),
    "the source terminal newline belongs to the payload",
  );
  assert.equal(instructions.slice(stop + end.length), "\n");
  // A map replacement must preserve every adjacent standing instruction byte.
  assert.equal(
    createHash("sha256").update(instructions.slice(0, start)).digest("hex"),
    "98d5b1121f2803966bdbae8a87160f8aba8c8423620816581f720fb975092d70",
  );
  assert.equal(
    createHash("sha256").update(map).digest("hex"),
    "9c7d35c09477834386df1ba1e78858829fa40ccc00c7d806b2b27849f4555008",
  );
  assert.match(instructions, /Consumer verdicts never enter readiness state/);
  assert.match(instructions, /Copilot reviews|GitHub Copilot reviews/);
  assert.match(instructions, /remote-control/);
});

await test("maintained JavaScript is rejected rather than omitted from strict policy", async () => {
  const eslint = new ESLint();
  for (const extension of ["js", "mjs", "cjs"]) {
    const [result] = await eslint.lintText("console.log('untyped logic');\n", {
      filePath: `scripts/probe.${extension}`,
    });
    assert.ok(result);
    assert.ok(
      result.messages.some(
        (message) =>
          message.ruleId === "no-restricted-syntax" &&
          message.message.includes("TypeScript"),
      ),
    );
  }
});
