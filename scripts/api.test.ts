/** Future package APIs must produce reviewed reports and reproducible Markdown. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join, parse, resolve } from "node:path";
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

/** Correspondence fixtures deliberately separate the public API from an unrelated index. */
async function entrypointFixture(
  declared: Readonly<Record<string, unknown>>,
  run: (root: string, pkg: string) => Promise<void>,
): Promise<void> {
  await mkdir(".tmp", { recursive: true });
  const root = await mkdtemp(resolve(".tmp/api-entrypoint-"));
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
    await copyFile(
      "api-extractor-base.json",
      join(root, "api-extractor-base.json"),
    );
    await symlink(resolve("node_modules"), join(root, "node_modules"));
    await writeFile(
      join(pkg, "package.json"),
      JSON.stringify({ name: "example", version: "0.1.0", ...declared }),
    );
    await writeFile(
      join(pkg, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: { strict: true },
        include: ["dist/*.d.ts"],
      }),
    );
    await writeFile(
      join(pkg, "api-extractor.json"),
      JSON.stringify({ extends: "../../api-extractor-base.json" }),
    );
    await writeFile(
      join(pkg, "dist/index.d.ts"),
      "/** An unrelated contract. @public */\nexport declare function unrelated(): string;\n",
    );
    await writeFile(
      join(pkg, "dist/public.d.ts"),
      "/** The public contract. @public */\nexport declare function actual(): string;\n",
    );
    await run(root, pkg);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** Invoke the real checker with a fixture cwd; dependency inputs are read-only here. */
function api(root: string, mode: string) {
  return spawnSync(process.execPath, [resolve("scripts/api.ts"), mode], {
    cwd: root,
    encoding: "utf8",
  });
}

/** Explicit declaration routes supported by the bounded single-entrypoint scaffold. */
const declarationRoutes: Readonly<
  Record<string, Readonly<Record<string, unknown>>>
> = {
  types: { types: "./dist/public.d.ts" },
  typings: { typings: "./dist/public.d.ts" },
  "declaration export": { exports: "./dist/public.d.ts" },
  "root types condition": {
    exports: {
      ".": { types: "./dist/public.d.ts", default: "./dist/public.js" },
      "./package.json": "./package.json",
    },
  },
  "matching conditional routes": {
    types: "./dist/public.d.ts",
    typings: "dist/public.d.ts",
    exports: {
      ".": {
        import: { types: "./dist/public.d.ts", default: "./dist/public.js" },
        require: { types: "./dist/public.d.ts", default: "./dist/public.cjs" },
      },
    },
  },
};

for (const [name, declared] of Object.entries(declarationRoutes)) {
  await test(`API ${name} rejects an unrelated extractor entrypoint and detects actual public drift`, async (context) => {
    await entrypointFixture(declared, async (root, pkg) => {
      const mismatch = api(root, "update");
      context.diagnostic(
        `Unrelated index update: ${String(mismatch.status)}\n${mismatch.stdout}${mismatch.stderr}`,
      );
      assert.notEqual(
        mismatch.status,
        0,
        "an unrelated index cannot stand in for the declared API",
      );
      assert.match(
        mismatch.stdout + mismatch.stderr,
        /declaration entrypoint.*does not match/i,
      );
      const mismatchCheck = api(root, "check");
      assert.notEqual(mismatchCheck.status, 0);
      assert.match(
        mismatchCheck.stdout + mismatchCheck.stderr,
        /declaration entrypoint.*does not match/i,
      );
      await assert.rejects(readFile(join(pkg, "api-report/example.api.md")), {
        code: "ENOENT",
      });
      await writeFile(
        join(pkg, "api-extractor.json"),
        JSON.stringify({
          extends: "../../api-extractor-base.json",
          mainEntryPointFilePath: "<projectFolder>/dist/public.d.ts",
        }),
      );
      const update = api(root, "update");
      assert.equal(update.status, 0, update.stdout + update.stderr);
      const report = await readFile(
        join(pkg, "api-report/example.api.md"),
        "utf8",
      );
      assert.match(report, /actual/);
      assert.doesNotMatch(report, /unrelated/);
      assert.match(
        await readFile(join(pkg, "docs/api/example.actual.md"), "utf8"),
        /actual/,
      );
      const valid = api(root, "check");
      assert.equal(valid.status, 0, valid.stdout + valid.stderr);
      await writeFile(
        join(pkg, "dist/public.d.ts"),
        "/** The public contract. @public */\nexport declare function actual(required: number): boolean;\n",
      );
      const drift = api(root, "check");
      assert.notEqual(
        drift.status,
        0,
        "actual public signature drift must fail",
      );
      assert.match(drift.stdout + drift.stderr, /API report drift/);
    });
  });
}

/** No runtime-file inference, fallback arrays, or divergent declarations are claimed as coverage. */
const invalidDeclarationRoutes: Readonly<
  Record<string, Readonly<Record<string, unknown>>>
> = {
  "conflicting aliases": {
    types: "./dist/index.d.ts",
    typings: "./dist/public.d.ts",
  },
  "conflicting export and types": {
    types: "./dist/index.d.ts",
    exports: { types: "./dist/public.d.ts" },
  },
  "conflicting conditions": {
    exports: {
      import: { types: "./dist/index.d.ts" },
      require: { types: "./dist/public.d.ts" },
    },
  },
  "missing declaration": { types: "./dist/missing.d.ts" },
  "runtime-only exports": { exports: "./dist/index.js" },
  "runtime export despite legacy types": {
    types: "./dist/index.d.ts",
    exports: "./dist/index.js",
  },
  "untyped conditional branch": {
    exports: {
      import: { types: "./dist/index.d.ts" },
      require: "./dist/index.cjs",
    },
  },
  "fallback arrays": { exports: [{ types: "./dist/index.d.ts" }] },
  "empty types": { types: "" },
  "non-string typings": { typings: false },
};

for (const [name, declared] of Object.entries(invalidDeclarationRoutes)) {
  await test(`API rejects ${name} before generating an unrelated report`, async () => {
    await entrypointFixture(declared, async (root, pkg) => {
      const result = api(root, "update");
      assert.notEqual(result.status, 0, result.stdout + result.stderr);
      await assert.rejects(readFile(join(pkg, "api-report/example.api.md")), {
        code: "ENOENT",
      });
    });
  });
}

await test("API rejects types conditions shadowed by an earlier runtime default", async () => {
  await entrypointFixture(
    { exports: { default: "./dist/index.js", types: "./dist/public.d.ts" } },
    async (root, pkg) => {
      await writeFile(
        join(pkg, "api-extractor.json"),
        JSON.stringify({
          extends: "../../api-extractor-base.json",
          mainEntryPointFilePath: "<projectFolder>/dist/public.d.ts",
        }),
      );
      const result = api(root, "update");
      assert.notEqual(
        result.status,
        0,
        "types after default cannot establish the public declaration entrypoint",
      );
      assert.match(
        result.stdout + result.stderr,
        /types condition must precede/i,
      );
    },
  );
});

await test("API rejects unsupported typesVersions instead of inferring an entrypoint", async () => {
  for (const declared of [
    { typesVersions: { "*": { "*": ["dist/public.d.ts"] } } },
    {
      types: "./dist/index.d.ts",
      typesVersions: { "*": { "*": ["dist/public.d.ts"] } },
    },
  ]) {
    await entrypointFixture(declared, async (root, pkg) => {
      const result = api(root, "update");
      assert.notEqual(result.status, 0);
      assert.match(result.stdout + result.stderr, /unsupported typesVersions/i);
      await assert.rejects(readFile(join(pkg, "api-report/example.api.md")), {
        code: "ENOENT",
      });
    });
  }
});

/**
 * A runtime entrypoint (main, module, browser) is a programmatic surface. Without a
 * declaration route it cannot be reported, so the check fails and names the package
 * rather than skipping it. Runtime-only `exports` is covered by the invalid
 * declaration routes above ("runtime-only exports").
 */
for (const field of ["main", "module", "browser"]) {
  await test(`API rejects a ${field}-only package that has no declaration entrypoint`, async () => {
    await entrypointFixture(
      { [field]: "./dist/index.js" },
      async (root, pkg) => {
        for (const mode of ["check", "update"]) {
          const result = api(root, mode);
          const output = result.stdout + result.stderr;
          assert.notEqual(result.status, 0, `${mode}: ${output}`);
          assert.match(
            output,
            new RegExp(`example: ${field} declares`),
            "the error names the package and the offending field",
          );
          assert.match(
            output,
            /declaration entrypoint/i,
            "the error says a declaration entrypoint is needed",
          );
        }
        await assert.rejects(readFile(join(pkg, "api-report/example.api.md")), {
          code: "ENOENT",
        });
      },
    );
  });
}

await test("API rejects a package that has both bin and an untyped main", async () => {
  await entrypointFixture(
    { bin: { example: "./dist/cli.js" }, main: "./dist/index.js" },
    (root) => {
      const result = api(root, "check");
      const output = result.stdout + result.stderr;
      assert.notEqual(result.status, 0, output);
      assert.match(output, /example: main declares/);
      assert.match(output, /declaration entrypoint/i);
      return Promise.resolve();
    },
  );
});

await test("API skips a bin-only package, which exposes no programmatic surface", async () => {
  await entrypointFixture({ bin: { example: "./dist/cli.js" } }, (root) => {
    const result = api(root, "check");
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /no public programmatic surfaces/i);
    return Promise.resolve();
  });
});

await test("API still checks a package that pairs main with a types entrypoint", async () => {
  await entrypointFixture(
    { main: "./dist/public.js", types: "./dist/public.d.ts" },
    async (root, pkg) => {
      await writeFile(
        join(pkg, "api-extractor.json"),
        JSON.stringify({
          extends: "../../api-extractor-base.json",
          mainEntryPointFilePath: "<projectFolder>/dist/public.d.ts",
        }),
      );
      const update = api(root, "update");
      assert.equal(update.status, 0, update.stdout + update.stderr);
      const check = api(root, "check");
      assert.equal(check.status, 0, check.stdout + check.stderr);
      assert.match(check.stdout, /Checked 1 API surfaces/);
    },
  );
});

/**
 * A package added under packages/ must be discovered and held to the report contract by the
 * root check alone: nothing outside the new package directory may need to change, and a
 * public package without configuration or a committed report must fail rather than be skipped.
 */
await test("a newly added public workspace package is checked with no change outside its directory", async () => {
  await mkdir(".tmp", { recursive: true });
  const root = await mkdtemp(resolve(".tmp/api-discovery-"));
  try {
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({ name: "fixture", version: "0.0.0", private: true }),
    );
    await writeFile(
      join(root, "pnpm-workspace.yaml"),
      "packages:\n  - packages/*\n",
    );
    await copyFile(
      "api-extractor-base.json",
      join(root, "api-extractor-base.json"),
    );
    await symlink(resolve("node_modules"), join(root, "node_modules"));
    // The root-level files above are the only workspace setup; everything below is one package.
    const baseline = api(root, "check");
    assert.equal(baseline.status, 0, baseline.stdout + baseline.stderr);
    assert.match(baseline.stdout, /no public programmatic surfaces/i);

    const pkg = join(root, "packages/newcomer");
    await mkdir(join(pkg, "dist"), { recursive: true });
    await writeFile(
      join(pkg, "package.json"),
      JSON.stringify({
        name: "newcomer",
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
    await writeFile(
      join(pkg, "dist/index.d.ts"),
      "/** Return a greeting. @public */\nexport declare function greet(): string;\n",
    );

    const unconfigured = api(root, "check");
    assert.notEqual(
      unconfigured.status,
      0,
      "an unconfigured package is not skipped",
    );
    assert.match(
      unconfigured.stdout + unconfigured.stderr,
      /api-extractor\.json/,
    );

    await writeFile(
      join(pkg, "api-extractor.json"),
      JSON.stringify({ extends: "../../api-extractor-base.json" }),
    );
    const unreported = api(root, "check");
    assert.notEqual(
      unreported.status,
      0,
      "a package with no committed report fails",
    );
    assert.match(unreported.stdout + unreported.stderr, /api report drift/i);

    assert.equal(api(root, "update").status, 0);
    const covered = api(root, "check");
    assert.equal(covered.status, 0, covered.stdout + covered.stderr);
    assert.match(covered.stdout, /Checked 1 API surfaces/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

/**
 * Build a one-package workspace whose package extends the shared base, optionally with
 * package-level overrides, and hand it to the scenario before removing it.
 */
async function strictWorkspace(
  declaration: string,
  overrides: Readonly<Record<string, unknown>>,
  run: (root: string) => void,
): Promise<void> {
  await mkdir(".tmp", { recursive: true });
  const root = await mkdtemp(resolve(".tmp/api-strict-"));
  try {
    const pkg = join(root, "packages/example");
    await mkdir(join(pkg, "dist"), { recursive: true });
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({ name: "fixture", version: "0.0.0", private: true }),
    );
    await writeFile(
      join(root, "pnpm-workspace.yaml"),
      "packages:\n  - packages/*\n",
    );
    await copyFile(
      "api-extractor-base.json",
      join(root, "api-extractor-base.json"),
    );
    await symlink(resolve("node_modules"), join(root, "node_modules"));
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
    await writeFile(
      join(pkg, "api-extractor.json"),
      JSON.stringify({
        extends: "../../api-extractor-base.json",
        ...overrides,
      }),
    );
    await writeFile(join(pkg, "dist/index.d.ts"), declaration);
    run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const greeting =
  "/** Return a greeting. @public */\nexport declare function greet(): string;\n";

/**
 * API Extractor reports mixed tags on merged declarations but deliberately lets function and
 * method overloads carry different release tags unless one is internal. Mixing release stages
 * is forbidden here, so overloads of one item must share a stage too.
 */
await test("API rejects overloads of one function that mix release stages", async () => {
  await strictWorkspace(
    "/** Parse text. @public */\nexport declare function parse(text: string): string;\n/** Parse bytes. @beta */\nexport declare function parse(bytes: Uint8Array): string;\n",
    {},
    (root) => {
      const update = api(root, "update");
      assert.notEqual(update.status, 0);
      assert.match(update.stdout + update.stderr, /parse.*@public.*@beta/s);
    },
  );
  await strictWorkspace(
    "/** A parser. @public */\nexport declare class Parser {\n  /** Parse text. */\n  parse(text: string): string;\n  /** Parse bytes. @alpha */\n  parse(bytes: Uint8Array): string;\n}\n",
    {},
    (root) => {
      const update = api(root, "update");
      assert.notEqual(update.status, 0);
      assert.match(update.stdout + update.stderr, /Parser\.parse/);
    },
  );
  await strictWorkspace(
    "/** A parser. @public */\nexport declare class Parser {\n  /** Parse text. */\n  static parse(text: string): string;\n  /** Parse bytes. @beta */\n  static parse(bytes: Uint8Array): string;\n}\n",
    {},
    (root) => {
      const update = api(root, "update");
      assert.notEqual(update.status, 0, "static overloads count too");
      assert.match(update.stdout + update.stderr, /Parser\.parse/);
    },
  );
  await strictWorkspace(
    "/** A parser. @public */\nexport declare class Parser {}\n/** Parser helpers. @public */\nexport declare namespace Parser {\n  /** Parse text. */\n  function parse(text: string): string;\n  /** Parse bytes. @beta */\n  function parse(bytes: Uint8Array): string;\n}\n",
    {},
    (root) => {
      const update = api(root, "update");
      assert.notEqual(update.status, 0);
      const output = update.stdout + update.stderr;
      assert.equal(
        output.match(/Parser\.parse has overloads/g)?.length,
        1,
        `a class merged with a namespace reports each overload set once:\n${output}`,
      );
    },
  );
  await strictWorkspace(
    "/** A parser. @public */\nexport declare class Parser {\n  /** Parse text. */\n  static parse(text: string): string;\n  /** Parse bytes. @beta */\n  static parse(bytes: Uint8Array): string;\n}\n/** Parser helpers. @public */\nexport declare namespace Parser {\n  /** The parser version. */\n  const version: string;\n}\n",
    {},
    (root) => {
      const update = api(root, "update");
      assert.notEqual(update.status, 0);
      const output = update.stdout + update.stderr;
      assert.equal(
        output.match(/Parser\.parse has overloads/g)?.length,
        1,
        `static overloads on a class merged with a namespace are reported once:\n${output}`,
      );
    },
  );
  await strictWorkspace(
    "/** Parse text. @public */\nexport declare function parse(text: string): string;\n/** Parse bytes. @public */\nexport declare function parse(bytes: Uint8Array): string;\n",
    {},
    (root) => {
      const update = api(root, "update");
      assert.equal(update.status, 0, update.stdout + update.stderr);
    },
  );
});

/**
 * A package config extends the base, but extension alone would let it lower any message.
 * The strict contract belongs to the repository, so a package cannot weaken it locally.
 */
const weakenings: Readonly<Record<string, Readonly<Record<string, unknown>>>> =
  {
    "a silenced extractor message": {
      messages: {
        extractorMessageReporting: {
          "ae-missing-release-tag": { logLevel: "none" },
        },
      },
    },
    "a warning-level default": {
      messages: {
        tsdocMessageReporting: { default: { logLevel: "warning" } },
      },
    },
    "a message absorbed into the report": {
      messages: {
        extractorMessageReporting: {
          "ae-forgotten-export": {
            logLevel: "error",
            addToApiReportFile: true,
          },
        },
      },
    },
    "a report without the complete variant": {
      apiReport: {
        enabled: true,
        reportFolder: "<projectFolder>/api-report",
        reportTempFolder: "<projectFolder>/temp",
        reportVariants: ["public"],
      },
    },
    "a report temp folder that is the reviewed report folder": {
      apiReport: {
        enabled: true,
        reportFolder: "<projectFolder>/api-report",
        reportTempFolder: "<projectFolder>/api-report",
      },
    },
    "a report temp folder inside the reviewed report folder": {
      apiReport: {
        enabled: true,
        reportFolder: "<projectFolder>/api-report",
        reportTempFolder: "<projectFolder>/api-report/temp",
      },
    },
    "a report temp folder that differs from the reviewed one only in letter case":
      {
        apiReport: {
          enabled: true,
          reportFolder: "<projectFolder>/api-report",
          reportTempFolder: "<projectFolder>/API-Report",
        },
      },
    "a report temp folder inside the generated documentation": {
      apiReport: {
        enabled: true,
        reportFolder: "<projectFolder>/api-report",
        reportTempFolder: "<projectFolder>/docs/api/temp",
      },
    },
    "a reviewed report folder inside the generated documentation": {
      apiReport: {
        enabled: true,
        reportFolder: "<projectFolder>/docs/api/reports",
        reportTempFolder: "<projectFolder>/temp",
      },
    },
    "forgotten exports in the report": {
      apiReport: {
        enabled: true,
        reportFolder: "<projectFolder>/api-report",
        reportTempFolder: "<projectFolder>/temp",
        includeForgottenExports: true,
      },
    },
  };

for (const [name, overrides] of Object.entries(weakenings)) {
  await test(`API rejects a package config with ${name}`, async () => {
    await strictWorkspace(greeting, overrides, (root) => {
      const update = api(root, "update");
      assert.notEqual(update.status, 0);
      assert.match(update.stdout + update.stderr, /strict API contract/);
    });
  });
}

/**
 * The separation of reviewed and generated folders holds for the folders on disk, not for
 * their spelling: a symlink that leads the temp folder into the reviewed one would let
 * rejected output reach reviewed reports just as a nested path would.
 */
await test("API rejects a report temp folder that is a symlink to the reviewed report folder", async () => {
  await strictWorkspace(
    greeting,
    {
      apiReport: {
        enabled: true,
        reportFolder: "<projectFolder>/api-report",
        reportTempFolder: "<projectFolder>/report-temp",
      },
    },
    (root) => {
      const pkg = join(root, "packages/example");
      mkdirSync(join(pkg, "api-report"));
      symlinkSync(join(pkg, "api-report"), join(pkg, "report-temp"));
      const update = api(root, "update");
      assert.notEqual(update.status, 0);
      assert.match(
        update.stdout + update.stderr,
        /reportTempFolder must be separate from apiReport\.reportFolder/,
      );
    },
  );
});

/**
 * A symlink whose target does not exist yet names no folder that can be compared; the
 * folder it ends up naming depends on what is created later, so it is rejected outright.
 */
await test("API rejects a report temp folder behind a dangling symlink", async () => {
  for (const reportTempFolder of [
    "<projectFolder>/report-temp",
    "<projectFolder>/report-temp/nested",
  ]) {
    await strictWorkspace(
      greeting,
      {
        apiReport: {
          enabled: true,
          reportFolder: "<projectFolder>/api-report",
          reportTempFolder,
        },
      },
      (root) => {
        const pkg = join(root, "packages/example");
        symlinkSync(join(pkg, "api-report"), join(pkg, "report-temp"));
        const update = api(root, "update");
        assert.notEqual(update.status, 0);
        assert.match(
          update.stdout + update.stderr,
          /reportTempFolder .*dangling symlink/,
        );
      },
    );
  }
});

/** A file system root contains every folder, so it overlaps the reviewed one too. */
await test("API rejects a report temp folder at the file system root", async () => {
  await strictWorkspace(
    greeting,
    {
      apiReport: {
        enabled: true,
        reportFolder: "<projectFolder>/api-report",
        reportTempFolder: parse(resolve(".")).root,
        // A second violation keeps Extractor from ever writing to the root, even if the
        // folder check this test covers regressed; violations are reported together.
        includeForgottenExports: true,
      },
    },
    (root) => {
      const update = api(root, "update");
      assert.notEqual(update.status, 0);
      assert.match(
        update.stdout + update.stderr,
        /reportTempFolder must be separate from apiReport\.reportFolder/,
      );
    },
  );
});

/**
 * A checkout may convert line endings (Git's autocrlf or text normalization), which changes no
 * content. API Documenter writes CRLF, so a checkout that normalizes to LF is the usual case;
 * neither direction may read as drift in reviewed reports or generated documentation.
 */
await test("API checks treat line-ending conversions of reports and documentation as unchanged", async () => {
  for (const ending of ["\n", "\r\n"]) {
    await strictWorkspace(greeting, {}, (root) => {
      const pkg = join(root, "packages/example");
      const update = api(root, "update");
      assert.equal(update.status, 0, update.stdout + update.stderr);
      const files = [
        join(pkg, "api-report/example.api.md"),
        ...readdirSync(join(pkg, "docs/api")).map((name) =>
          join(pkg, "docs/api", name),
        ),
      ];
      for (const file of files) {
        writeFileSync(
          file,
          readFileSync(file, "utf8").replaceAll(/\r?\n/g, ending),
        );
      }
      const check = api(root, "check");
      assert.equal(
        check.status,
        0,
        `${JSON.stringify(ending)}: ${check.stdout}${check.stderr}`,
      );
    });
  }
});

/**
 * An `export =` entrypoint gives API Extractor no named exports to report, so the whole
 * surface would escape the report and every rule above. It is rejected outright.
 */
await test("API rejects an export= entrypoint, whose surface would go unreported", async () => {
  await strictWorkspace(
    "/** Parse text. @public */\ndeclare function parse(text: string): string;\nexport = parse;\n",
    {},
    (root) => {
      const update = api(root, "update");
      assert.notEqual(update.status, 0);
      assert.match(update.stdout + update.stderr, /export =/);
    },
  );
});

/**
 * `update` writes the reviewed report only once every check for the package has passed. A
 * failed update must leave no new report behind and must not overwrite the existing one, or
 * the author could commit a report for a surface the checks rejected.
 */
await test("a failed API update leaves the reviewed report untouched", async () => {
  const mixed =
    "/** Parse text. @public */\nexport declare function parse(text: string): string;\n/** Parse bytes. @beta */\nexport declare function parse(bytes: Uint8Array): string;\n";
  const untagged =
    "/** Return a greeting. */\nexport declare function greet(): string;\n";
  for (const declaration of [mixed, untagged]) {
    await strictWorkspace(declaration, {}, (root) => {
      const update = api(root, "update");
      assert.notEqual(update.status, 0);
      assert.equal(
        existsSync(join(root, "packages/example/api-report/example.api.md")),
        false,
        "no report is created for a rejected surface",
      );
    });
  }
  await strictWorkspace(greeting, {}, (root) => {
    const pkg = join(root, "packages/example");
    const first = api(root, "update");
    assert.equal(first.status, 0, first.stdout + first.stderr);
    const reportPath = join(pkg, "api-report/example.api.md");
    const reviewed = readFileSync(reportPath, "utf8");
    const pagePath = join(pkg, "docs/api/example.greet.md");
    const page = readFileSync(pagePath, "utf8");
    for (const declaration of [mixed, untagged]) {
      writeFileSync(join(pkg, "dist/index.d.ts"), declaration);
      const update = api(root, "update");
      assert.notEqual(update.status, 0);
      assert.equal(
        readFileSync(reportPath, "utf8"),
        reviewed,
        "the reviewed report keeps its last accepted content",
      );
      assert.equal(
        readFileSync(pagePath, "utf8"),
        page,
        "the generated documentation keeps its last accepted content",
      );
    }
  });
});
