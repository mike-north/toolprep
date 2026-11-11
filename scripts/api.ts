/**
 * Infrastructure for public programmatic surfaces. Reports are reviewed
 * inputs; Markdown is reproducible output. Neither requires a placeholder API.
 *
 * A workspace package is a programmatic surface when its manifest declares a
 * types route or a runtime entrypoint (main, module, browser, exports). Every
 * surface must resolve to an explicit declaration file; a runtime entrypoint
 * without one fails the run instead of going unreported. Packages that expose
 * only executables (bin) have no surface and are skipped.
 */
import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
} from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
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

/** Dictionary checks keep manifest routing untrusted until its shape is known. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Only explicit package-local .d.ts paths are supported; no JS-to-types inference. */
function declarationPath(value: unknown, root: string, source: string): string {
  if (
    typeof value !== "string" ||
    !value.endsWith(".d.ts") ||
    isAbsolute(value)
  ) {
    throw new Error(`${source} must declare a package-local .d.ts entrypoint`);
  }
  const path = resolve(root, value);
  const local = relative(root, path);
  if (local === ".." || local.startsWith(`..${sep}`)) {
    throw new Error(
      `${source} declaration entrypoint must stay inside its package`,
    );
  }
  return path;
}

/**
 * Collect explicit declaration routes without simulating TypeScript resolution.
 * Every conditional branch must declare types or inherit a covering types route.
 * Fallback arrays and runtime-only paths cannot establish that correspondence.
 */
function exportDeclarations(
  value: unknown,
  root: string,
  covered = false,
): string[] {
  if (typeof value === "string") {
    if (value.endsWith(".d.ts")) {
      if (!value.startsWith("./")) {
        throw new Error("exports declaration entrypoint must start with ./");
      }
      return [declarationPath(value, root, "exports")];
    }
    if (covered && value.startsWith("./")) {
      return [];
    }
    throw new Error(
      "Unsupported exports route: an explicit declaration entrypoint is required",
    );
  }
  if (!isRecord(value) || Object.keys(value).length === 0) {
    throw new Error(
      "Unsupported exports declaration routing; expected explicit types conditions",
    );
  }
  const declarations: string[] = [];
  const hasTypes = "types" in value;
  if (hasTypes) {
    // Conditional exports are ordered. An earlier default/runtime route may
    // shadow types, so it cannot certify correspondence without resolution.
    if (Object.keys(value)[0] !== "types") {
      throw new Error(
        "The types condition must precede other export conditions",
      );
    }
    if (typeof value.types !== "string" || !value.types.startsWith("./")) {
      throw new Error("exports types must declare a ./ declaration entrypoint");
    }
    declarations.push(declarationPath(value.types, root, "exports types"));
  }
  for (const [condition, route] of Object.entries(value)) {
    if (condition === "types") {
      continue;
    }
    if (condition.startsWith(".") || condition.startsWith("types@")) {
      throw new Error(
        "Unsupported exports declaration routing in the single-entrypoint scaffold",
      );
    }
    declarations.push(...exportDeclarations(route, root, covered || hasTypes));
  }
  return declarations;
}

/**
 * One report may cover one explicit declaration file. Legacy aliases and every
 * exports condition must agree; additional surfaces require separate reporting.
 */
async function declaredEntrypoint(
  manifest: Record<string, unknown>,
  root: string,
): Promise<string> {
  const declarations: string[] = [];
  for (const field of ["types", "typings"]) {
    if (field in manifest) {
      declarations.push(declarationPath(manifest[field], root, field));
    }
  }
  if ("typesVersions" in manifest) {
    throw new Error(
      "Unsupported typesVersions declaration routing in the single-entrypoint scaffold",
    );
  }
  if ("exports" in manifest) {
    let route: unknown = manifest.exports;
    if (
      isRecord(route) &&
      Object.keys(route).some((key) => key.startsWith("."))
    ) {
      if (
        Object.keys(route).some(
          (key) => key !== "." && key !== "./package.json",
        )
      ) {
        throw new Error(
          "Multiple API entrypoints need explicit report configuration",
        );
      }
      route = route["."];
    }
    declarations.push(...exportDeclarations(route, root));
  }
  const paths = new Set(
    await Promise.all(declarations.map((path) => realpath(path))),
  );
  if (paths.size !== 1) {
    throw new Error(
      "Conflicting or missing declaration entrypoints in package manifest",
    );
  }
  const [entrypoint] = paths;
  if (entrypoint === undefined) {
    throw new Error("Missing declaration entrypoint");
  }
  return entrypoint;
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
    // A declaration entry, exports map or runtime entrypoint declares a
    // programmatic contract even for private packages. CLI-only packages need
    // no invented exported symbol, but a runtime entrypoint with no declaration
    // route is an unreported surface and must fail rather than be skipped.
    const manifest: unknown = JSON.parse(
      await readFile(join(pkg.dir, "package.json"), "utf8"),
    );
    if (!isRecord(manifest)) {
      throw new Error("Invalid API package manifest");
    }
    const hasDeclarationField = [
      "types",
      "typings",
      "exports",
      "typesVersions",
    ].some((field) => field in manifest);
    if (!hasDeclarationField) {
      const runtime = ["main", "module", "browser"].filter(
        (field) => field in manifest,
      );
      if (runtime.length > 0) {
        throw new Error(
          `${pkg.packageJson.name}: ${runtime.join(", ")} declares a runtime entrypoint but the package needs a declaration entrypoint (types, typings or exports with types)`,
        );
      }
      continue;
    }
    const entrypoint = await declaredEntrypoint(manifest, pkg.dir);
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
    // Prepared config is authoritative for Extractor's actual input, including
    // inherited tokens. Compare real files before either checking or updating.
    if ((await realpath(config.mainEntryPointFilePath)) !== entrypoint) {
      throw new Error(
        `${path}: declaration entrypoint ${entrypoint} does not match prepared API Extractor entrypoint ${config.mainEntryPointFilePath}`,
      );
    }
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
