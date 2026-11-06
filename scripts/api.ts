/**
 * Infrastructure for future public programmatic surfaces. Reports are reviewed
 * inputs; Markdown is reproducible output. Neither requires a placeholder API.
 */
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { getPackages } from "@manypkg/get-packages";
import { Extractor, ExtractorConfig } from "@microsoft/api-extractor";

/** Read a complete generated directory so extra stale pages fail checks too. */
async function contents(root: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      for (const [name, text] of Object.entries(await contents(path))) {
        result[`${entry.name}/${name}`] = text;
      }
    } else if (entry.isFile()) {
      result[entry.name] = await readFile(path, "utf8");
    } else {
      throw new Error(`API documentation must contain ordinary files: ${path}`);
    }
  }
  return result;
}

try {
  const mode = process.argv[2];
  if (process.argv.length !== 3 || (mode !== "check" && mode !== "update")) {
    throw new Error("Expected exactly one API mode: check or update");
  }
  const workspace = await getPackages(process.cwd());
  let surfaces = 0;
  for (const pkg of [
    ...(workspace.rootPackage ? [workspace.rootPackage] : []),
    ...workspace.packages,
  ]) {
    // A declaration entry or exports map declares a programmatic contract even
    // for private packages. CLI-only packages need no invented exported symbol.
    const manifest: unknown = JSON.parse(
      await readFile(join(pkg.dir, "package.json"), "utf8"),
    );
    if (typeof manifest !== "object" || manifest === null) {
      throw new Error("Invalid API package manifest");
    }
    if (
      !("types" in manifest) &&
      !("typings" in manifest) &&
      !("exports" in manifest)
    ) {
      continue;
    }
    // This scaffold reports one declaration entrypoint per package. Refuse an
    // additional exported surface instead of silently claiming the index covers it.
    if (
      "exports" in manifest &&
      typeof manifest.exports === "object" &&
      manifest.exports !== null &&
      Object.keys(manifest.exports).some(
        (key) => key.startsWith(".") && key !== "." && key !== "./package.json",
      )
    ) {
      throw new Error(
        `Multiple API entrypoints need explicit report configuration: ${pkg.packageJson.name}`,
      );
    }
    surfaces++;
    const path = join(pkg.dir, "api-extractor.json");
    const raw: unknown = JSON.parse(await readFile(path, "utf8"));
    if (
      typeof raw !== "object" ||
      raw === null ||
      !("extends" in raw) ||
      typeof raw.extends !== "string" ||
      !raw.extends.endsWith("api-extractor-base.json")
    ) {
      throw new Error(
        `${path} must extend the shared API Extractor configuration`,
      );
    }
    const config = ExtractorConfig.loadFileAndPrepare(path);
    if (!config.apiReportEnabled || !config.docModelGenerationOptions) {
      throw new Error(
        `${path} must enable API reports and the documentation model`,
      );
    }
    if (mode === "update") {
      await mkdir(config.reportFolder, { recursive: true });
    }
    const result = Extractor.invoke(config, { localBuild: mode === "update" });
    if (!result.succeeded) {
      throw new Error(
        `API report drift or extraction failure: ${pkg.packageJson.name}`,
      );
    }
    await mkdir(join(pkg.dir, "temp"), { recursive: true });
    const generated = await mkdtemp(join(pkg.dir, "temp/docs-"));
    const output = join(pkg.dir, "docs/api");
    try {
      const documenter = fileURLToPath(
        new URL(
          "./bin/api-documenter",
          import.meta.resolve("@microsoft/api-documenter/package.json"),
        ),
      );
      const run = spawnSync(
        process.execPath,
        [documenter, "markdown", "-i", join(pkg.dir, "temp"), "-o", generated],
        { encoding: "utf8" },
      );
      if (run.status !== 0) {
        throw new Error(run.stdout + run.stderr);
      }
      if (mode === "update") {
        const { cp } = await import("node:fs/promises");
        await rm(output, { recursive: true, force: true });
        await cp(generated, output, { recursive: true });
      } else {
        const actual = await contents(output);
        const expected = await contents(generated);
        const names = new Set([
          ...Object.keys(actual),
          ...Object.keys(expected),
        ]);
        if ([...names].some((name) => actual[name] !== expected[name])) {
          throw new Error(
            `API documentation drift: ${pkg.packageJson.name}; run pnpm build:docs and review the changes`,
          );
        }
      }
    } finally {
      await rm(generated, { recursive: true, force: true });
    }
  }
  console.log(
    surfaces === 0
      ? "No public programmatic surfaces; API tooling scaffold checked by fixtures."
      : `Checked ${String(surfaces)} API surfaces.`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
