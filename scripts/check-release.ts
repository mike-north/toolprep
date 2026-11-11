/**
 * Package contracts stay in the 0.x series until they are declared stable. These fail-closed
 * checks reserve the 1.x boundary and deliberately expose no bypass mechanism.
 * They do not publish, tag, or change tracked release metadata.
 */
import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { assembleReleasePlan } from "@changesets/assemble-release-plan";
import { readConfig } from "@changesets/config";
import { readPreState } from "@changesets/pre";
import { readChangesets } from "@changesets/read";
import { getPackages } from "@manypkg/get-packages";

/** A shared diagnostic makes policy failures actionable in CI and local runs. */
const policy =
  "This project stays in the 0.x series until the package contracts are declared stable. There is no override flag.";

/** Generated dependencies, caches, and isolated test fixtures are not sources. */
const excluded = new Set([
  ".git",
  "node_modules",
  ".pnpm-store",
  ".cache",
  ".tmp",
]);

/** Enumerate repository source files independently of package workspace globs. */
async function* files(directory: string): AsyncGenerator<string> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (excluded.has(entry.name)) {
      continue;
    }
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      yield* files(path);
    } else if (entry.isFile()) {
      yield path;
    } else if (entry.isSymbolicLink()) {
      // Release inputs must be inspectable here rather than resolve outside the tree.
      throw new Error(`Cannot validate symbolic link: ${path}`);
    }
  }
}

/** G1 accepts ordinary Changesets mapping frontmatter; ambiguous YAML fails closed. */
async function checkChangesets(root: string): Promise<void> {
  const directory = join(root, ".changeset");
  for await (const path of files(directory)) {
    if (!path.endsWith(".md") || relative(directory, path) === "README.md") {
      continue;
    }
    const text = (await readFile(path, "utf8")).replaceAll("\r\n", "\n");
    const frontmatter = /^---\n([\s\S]*?)^---\s*$/m.exec(text);
    if (frontmatter?.index !== 0 || frontmatter[1] === undefined) {
      throw new Error(`Invalid changeset frontmatter: ${path}`);
    }
    for (const line of frontmatter[1].split("\n")) {
      if (/^\s*(?:#.*)?$/.test(line)) {
        continue;
      }
      const declaration =
        /^\s*(?:"[^"\n]+"|'[^'\n]+'|[^\s:'"#][^:\n]*):\s*(?:"(major|minor|patch)"|'(major|minor|patch)'|(major|minor|patch))\s*(?:#.*)?$/.exec(
          line,
        );
      if (!declaration) {
        throw new Error(
          `Unrecognized changeset declaration in ${path}: ${line}`,
        );
      }
      if (declaration.slice(1).includes("major")) {
        throw new Error(`Major changeset is forbidden: ${path}: ${line}`);
      }
    }
  }
}

/** JSON release metadata is validated at runtime rather than trusted via a cast. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reserve all nonzero major versions, including prereleases targeting 1.x. */
function assertZeroVersion(version: unknown, source: string): void {
  if (
    typeof version !== "string" ||
    !/^0\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][\da-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][\da-zA-Z-]*))*)?(?:\+[\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*)?$/.test(
      version,
    )
  ) {
    throw new Error(
      `${source} must have a valid 0.x version; found ${String(version)}`,
    );
  }
}

/**
 * G2 reserves the version boundary for every package, including the private root.
 * Privacy controls publication eligibility; it never exempts a package from the
 * project's stability policy. The Changesets plan independently guards next versions.
 */
async function checkVersions(root: string): Promise<void> {
  for await (const path of files(root)) {
    if (!path.endsWith("/package.json")) {
      continue;
    }
    const manifest: unknown = JSON.parse(await readFile(path, "utf8"));
    if (!isRecord(manifest)) {
      throw new Error(`Invalid package manifest: ${path}`);
    }
    assertZeroVersion(manifest.version, path);
  }

  // Use the same supported planner and inputs as Changesets version/status.
  // Status also enforces changed-package eligibility against Git history, which
  // is unrelated to the version boundary and rejects consumed-changeset states.
  // An empty next plan is valid; config, dependency, and prerelease errors are not.
  const packages = await getPackages(root);
  const result = await readConfig(packages.rootDir, packages);
  if (result.errors !== undefined) {
    throw new Error(`Invalid Changesets config: ${result.errors.join("; ")}`);
  }
  for (const warning of result.warnings) {
    console.warn(warning);
  }
  const [changesets, preState] = await Promise.all([
    readChangesets(packages.rootDir),
    readPreState(packages.rootDir),
  ]);
  const plan = assembleReleasePlan(
    changesets,
    packages,
    result.config,
    preState,
  );
  for (const release of plan.releases) {
    assertZeroVersion(
      release.newVersion,
      `Projected version for ${release.name}`,
    );
  }
}

try {
  const mode = process.argv[2];
  if (process.argv.length !== 3) {
    throw new Error("Expected exactly one gate name: changesets or versions");
  }
  if (mode === "changesets") {
    await checkChangesets(process.cwd());
  } else if (mode === "versions") {
    await checkVersions(process.cwd());
  } else {
    throw new Error("Unknown gate; expected changesets or versions");
  }
  console.log(`Release gate passed: ${mode}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  console.error(policy);
  process.exitCode = 1;
}
