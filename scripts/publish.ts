/**
 * Consume only the installed Changesets publish plan for this source workspace.
 * Validate the entire plan before native npm publishes any entry, preserving
 * dependency chunk order. Publication is an owner-dispatched main operation.
 */
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { readConfig } from "@changesets/config";
import { readPreState } from "@changesets/pre";
import { getPackages } from "@manypkg/get-packages";
import { assertOwnerDispatch, checkRuntime, record } from "./publishing.ts";

/** Source identity fixes publication cwd; a plan can never supply arbitrary paths. */
interface Publication {
  readonly dir: string;
  readonly name: string;
  readonly access: "public" | "restricted";
  readonly tag: string;
}

/** Full 0.x SemVer protects this boundary even when invoked outside package scripts. */
function zeroVersion(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^0\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][\da-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][\da-zA-Z-]*))*)?(?:\+[\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*)?$/.test(
      value,
    )
  );
}

try {
  assertOwnerDispatch();
  const path = process.argv[2];
  if (!path || process.argv.length !== 3) {
    throw new Error("Expected the Changesets publish plan path");
  }
  const value = record(JSON.parse(await readFile(path, "utf8")));
  if (value.version !== 1 || !Array.isArray(value.plan)) {
    throw new Error("Invalid Changesets publish plan schema");
  }
  const workspace = await getPackages(process.cwd());
  const config = await readConfig(workspace.rootDir, workspace);
  if (config.errors !== undefined) {
    throw new Error(`Invalid Changesets config: ${config.errors.join("; ")}`);
  }
  const pre = await readPreState(workspace.rootDir);
  const permittedTags = new Set(["latest"]);
  if (pre !== undefined) {
    if (!/^[A-Za-z][\w.-]*$/.test(pre.tag)) {
      throw new Error("Invalid prerelease tag");
    }
    permittedTags.add(pre.tag);
  }
  const packages = new Map(
    workspace.packages
      .filter((pkg) => !pkg.packageJson.private)
      .map((pkg) => [pkg.packageJson.name, pkg]),
  );
  const releases: Publication[] = [];
  const seen = new Set<string>();
  const chunks: readonly unknown[] = value.plan;
  for (const chunk of chunks) {
    if (!Array.isArray(chunk)) {
      throw new Error("Invalid Changesets publish plan chunk");
    }
    const entries: readonly unknown[] = chunk;
    for (const entry of entries) {
      const release = record(entry);
      if (
        Object.keys(release).some(
          (key) => !["kind", "name", "version", "access", "tag"].includes(key),
        ) ||
        release.kind !== "publish" ||
        typeof release.name !== "string" ||
        !zeroVersion(release.version) ||
        typeof release.tag !== "string" ||
        !permittedTags.has(release.tag)
      ) {
        throw new Error("Invalid or unexpected publication target");
      }
      if (seen.has(release.name)) {
        throw new Error(`Duplicate publication target: ${release.name}`);
      }
      seen.add(release.name);
      const pkg = packages.get(release.name);
      if (pkg?.packageJson.version !== release.version) {
        throw new Error(`Unexpected source package/version: ${release.name}`);
      }
      const manifest = record(
        JSON.parse(await readFile(join(pkg.dir, "package.json"), "utf8")),
      );
      const publishConfig =
        manifest.publishConfig === undefined
          ? {}
          : record(manifest.publishConfig);
      const access: unknown = publishConfig.access ?? config.config.access;
      if (
        (access !== "public" && access !== "restricted") ||
        release.access !== access
      ) {
        throw new Error(`Unexpected publication access: ${release.name}`);
      }
      releases.push({
        dir: pkg.dir,
        name: release.name,
        access,
        tag: release.tag,
      });
    }
  }
  if (releases.length === 0) {
    console.log(
      packages.size === 0
        ? "No publishable packages; nothing to do"
        : "All package versions are already published; nothing to do",
    );
  } else {
    checkRuntime();
    for (const release of releases) {
      // This private repository cannot produce npm provenance attestations.
      // Native OIDC authentication is separate and needs no provenance flag.
      const result = spawnSync(
        "npm",
        ["publish", "--access", release.access, "--tag", release.tag],
        { cwd: release.dir, stdio: "inherit" },
      );
      if (result.error) {
        throw result.error;
      }
      if (result.status !== 0) {
        throw new Error(`npm publication failed: ${release.name}`);
      }
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
