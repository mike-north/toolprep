/** Future package APIs must produce reviewed reports and reproducible Markdown. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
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

/** Drive the repository entrypoint against isolated packages, never a product placeholder. */
await test("API checks reject missing config, report drift, and stale generated documentation", async () => {
  await mkdir(".tmp", { recursive: true });
  const root = await mkdtemp(resolve(".tmp/api-"));
  const pkg = join(root, "packages/example");
  try {
    await mkdir(join(pkg, "dist"), { recursive: true });
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({ name: "fixture", version: "0.0.0", private: true }),
    );
    await writeFile(
      join(root, "pnpm-workspace.yaml"),
      "packages:\n  - packages/*\n",
    );
    await writeFile(
      join(pkg, "package.json"),
      JSON.stringify({
        name: "example",
        version: "0.1.0",
        types: "./dist/index.d.ts",
      }),
    );
    await writeFile(
      join(pkg, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: { strict: true },
        include: ["dist/*.d.ts"],
      }),
    );
    await symlink(resolve("node_modules"), join(root, "node_modules"));
    await writeFile(
      join(pkg, "dist/index.d.ts"),
      "/** Return a greeting. @public */\nexport declare function greet(): string;\n",
    );
    const invoke = (mode: string) =>
      spawnSync(process.execPath, [resolve("scripts/api.ts"), mode], {
        cwd: root,
        encoding: "utf8",
      });
    assert.notEqual(
      invoke("check").status,
      0,
      "public packages need extractor configuration",
    );
    await copyFile(
      "api-extractor-base.json",
      join(root, "api-extractor-base.json"),
    );
    await writeFile(
      join(pkg, "api-extractor.json"),
      JSON.stringify({ extends: "../../api-extractor-base.json" }),
    );
    assert.notEqual(
      invoke("check").status,
      0,
      "reports require explicit author updates",
    );
    const update = invoke("update");
    assert.equal(update.status, 0, update.stdout + update.stderr);
    assert.match(
      await readFile(join(pkg, "api-report/example.api.md"), "utf8"),
      /greet/,
    );
    assert.match(
      await readFile(join(pkg, "docs/api/example.greet.md"), "utf8"),
      /greet/,
    );
    // An exports subpath is another programmatic surface, not evidence of coverage
    // by the default index report. Fail closed until its reporting is configured.
    const manifestPath = join(pkg, "package.json");
    const single = await readFile(manifestPath, "utf8");
    await writeFile(
      manifestPath,
      JSON.stringify({
        name: "example",
        version: "0.1.0",
        types: "./dist/index.d.ts",
        exports: { ".": "./dist/index.js", "./extra": "./dist/extra.js" },
      }),
    );
    const subpath = invoke("check");
    assert.notEqual(subpath.status, 0);
    assert.match(subpath.stdout + subpath.stderr, /multiple API entrypoints/i);
    await writeFile(manifestPath, single);
    const valid = invoke("check");
    assert.equal(valid.status, 0, valid.stdout + valid.stderr);
    await writeFile(
      join(pkg, "docs/api/example.greet.md"),
      "Stale documentation\n",
    );
    const stale = invoke("check");
    assert.notEqual(stale.status, 0);
    assert.match(stale.stdout + stale.stderr, /documentation.*drift/i);
    assert.equal(invoke("update").status, 0);
    await writeFile(
      join(pkg, "dist/index.d.ts"),
      "/** Return a greeting. @public */\nexport declare function greet(name: string): string;\n",
    );
    assert.notEqual(invoke("check").status, 0, "signature drift must fail CI");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

await test("the private scaffold declares no public API and reports that boundary", () => {
  const result = spawnSync(
    process.execPath,
    [resolve("scripts/api.ts"), "check"],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /no public programmatic surfaces/i);
});
