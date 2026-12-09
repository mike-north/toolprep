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
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath } from "node:url";
import { getPackages } from "@manypkg/get-packages";
import ts from "typescript";
import {
  Extractor,
  ExtractorConfig,
  ExtractorLogLevel,
} from "@microsoft/api-extractor";

/**
 * Read a complete generated directory so extra stale pages fail checks too. Line endings are
 * read as LF: a checkout may convert them (Git's autocrlf), which changes no content.
 */
async function contents(root: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      for (const [name, text] of Object.entries(await contents(path))) {
        result[`${entry.name}/${name}`] = text;
      }
    } else if (entry.isFile()) {
      result[entry.name] = lf(await readFile(path, "utf8"));
    } else {
      throw new Error(`API documentation must contain ordinary files: ${path}`);
    }
  }
  return result;
}

/** Text with CRLF line endings read as LF, so a converting checkout is not a change. */
function lf(text: string): string {
  return text.replaceAll("\r\n", "\n");
}

/** Dictionary checks keep manifest routing untrusted until its shape is known. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Message categories in API Extractor's configuration, each with a default and per-ID entries. */
const messageCategories = [
  "compilerMessageReporting",
  "extractorMessageReporting",
  "tsdocMessageReporting",
] as const;

/**
 * The folder a path names on disk, for comparing folders rather than spellings. Symlinks in
 * the part that exists are resolved; a part that does not exist yet is appended as written,
 * because Extractor and the update step create it there. A dangling symlink is rejected, since
 * the folder it will name depends on a target that is not there to check. The result is
 * lower-cased: macOS and Windows contributors usually have case-insensitive file systems, where
 * two spellings that differ only in case are one folder, so they are treated as one folder
 * everywhere. `setting` names the configuration value in error messages.
 */
async function onDisk(path: string, setting: string): Promise<string> {
  const missing: string[] = [];
  let existing = resolve(path);
  for (;;) {
    try {
      const real = await realpath(existing);
      return join(real, ...missing).toLowerCase();
    } catch (error) {
      const code =
        error instanceof Error && "code" in error ? error.code : undefined;
      const parent = dirname(existing);
      if (code !== "ENOENT" || parent === existing) {
        throw new Error(
          `${setting} (${path}) cannot be resolved: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      const link = await lstat(existing).catch((failure: unknown) => {
        if (
          failure instanceof Error &&
          "code" in failure &&
          failure.code === "ENOENT"
        ) {
          return null;
        }
        throw new Error(
          `${setting} (${path}) cannot be resolved: ${failure instanceof Error ? failure.message : String(failure)}`,
        );
      });
      if (link?.isSymbolicLink() === true) {
        throw new Error(
          `${setting} (${path}) passes through a dangling symlink: ${existing}`,
        );
      }
      missing.unshift(basename(existing));
      existing = parent;
    }
  }
}

/** Whether `child` is a folder strictly inside `parent`, including when parent is a root. */
function inside(child: string, parent: string): boolean {
  return child.startsWith(parent.endsWith(sep) ? parent : `${parent}${sep}`);
}

/** Whether two on-disk folders are the same folder or one contains the other. */
function overlaps(a: string, b: string): boolean {
  return a === b || inside(a, b) || inside(b, a);
}

/**
 * The repository's strict API contract as it must survive in every prepared package config:
 * every message is an error that is never absorbed into the report, and forgotten exports are
 * never listed in the report. A package may extend the base but cannot weaken it.
 */
async function strictContractViolations(
  config: ExtractorConfig,
  packageFolder: string,
): Promise<string[]> {
  const violations: string[] = [];
  if (!config.reportConfigs.some((report) => report.variant === "complete")) {
    violations.push(
      "apiReport.reportVariants must include complete, so alpha, beta and internal changes are reported",
    );
  }
  // Reports are generated into the temp folder and promoted only after every check passes;
  // a temp folder overlapping the reviewed one would let rejected output reach it directly
  // and would make drift checks compare a report with itself. Generated documentation is
  // replaced wholesale on update and compared file by file on check, so neither report
  // folder may sit inside or around it either.
  const reviewed = await onDisk(config.reportFolder, "apiReport.reportFolder");
  const generated = await onDisk(
    config.reportTempFolder,
    "apiReport.reportTempFolder",
  );
  const documentation = await onDisk(
    join(packageFolder, "docs/api"),
    "the generated docs/api folder",
  );
  if (overlaps(reviewed, generated)) {
    violations.push(
      "apiReport.reportTempFolder must be separate from apiReport.reportFolder",
    );
  }
  if (overlaps(reviewed, documentation)) {
    violations.push(
      "apiReport.reportFolder must be separate from the generated docs/api folder",
    );
  }
  if (overlaps(generated, documentation)) {
    violations.push(
      "apiReport.reportTempFolder must be separate from the generated docs/api folder",
    );
  }
  if (config.apiReportIncludeForgottenExports) {
    violations.push("apiReport.includeForgottenExports must be false");
  }
  for (const category of messageCategories) {
    const reporting = config.messages[category];
    if (reporting === undefined) {
      violations.push(`messages.${category} must be configured`);
      continue;
    }
    if (reporting.default === undefined) {
      violations.push(`messages.${category}.default must be configured`);
    }
    for (const [id, rule] of Object.entries(reporting)) {
      if (rule.logLevel !== ExtractorLogLevel.Error) {
        violations.push(`messages.${category}.${id} must log at error`);
      }
      if (rule.addToApiReportFile === true) {
        violations.push(
          `messages.${category}.${id} must not be added to the report`,
        );
      }
    }
  }
  return violations;
}

/** The TSDoc release tags, which mark an API item's stage. */
const releaseTags = new Set(["public", "beta", "alpha", "internal"]);

/** A declaration's own release tag, if its doc comment states one. */
function ownReleaseTag(declaration: ts.Declaration): string | undefined {
  return ts
    .getJSDocTags(declaration)
    .map((tag) => tag.tagName.text)
    .find((name) => releaseTags.has(name));
}

/**
 * API Extractor lets overloads of one function or method carry different release tags unless
 * one of them is internal, and its doc model drops alpha and internal methods, so neither can
 * show the mix. Mixing release stages is forbidden here, so this reads the declaration
 * entrypoint with the TypeScript checker and compares the effective stage of every overload of
 * each exported function and of each method (static or instance), constructor, call or construct signature on an
 * exported class, interface or namespace. A member without its own tag takes its container's.
 */
function mixedOverloadStages(entrypoint: string): string[] {
  const program = ts.createProgram([entrypoint], {
    strict: true,
    noEmit: true,
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entrypoint);
  const module = source && checker.getSymbolAtLocation(source);
  if (module === undefined) {
    throw new Error(`Cannot read the declaration entrypoint ${entrypoint}`);
  }
  if (module.exports?.has(ts.InternalSymbolName.ExportEquals)) {
    throw new Error(
      `${entrypoint} uses export =, which API Extractor cannot report; use named exports`,
    );
  }
  const problems: string[] = [];
  const seen = new Set<ts.Symbol>();
  const compare = (
    name: string,
    declarations: readonly ts.Declaration[],
    inherited: string | undefined,
  ) => {
    const overloads = declarations.filter(
      (declaration) =>
        ts.isFunctionDeclaration(declaration) ||
        ts.isMethodDeclaration(declaration) ||
        ts.isMethodSignature(declaration) ||
        ts.isConstructorDeclaration(declaration) ||
        ts.isCallSignatureDeclaration(declaration) ||
        ts.isConstructSignatureDeclaration(declaration),
    );
    const stages = new Set(
      overloads.map(
        (declaration) => ownReleaseTag(declaration) ?? inherited ?? "untagged",
      ),
    );
    if (overloads.length > 1 && stages.size > 1) {
      problems.push(
        `${name} has overloads at different release stages: ${[...stages].map((stage) => `@${stage}`).join(", ")}`,
      );
    }
  };
  const visit = (symbol: ts.Symbol, name: string, inherited?: string) => {
    const target =
      symbol.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol;
    if (seen.has(target)) {
      return;
    }
    seen.add(target);
    const declarations = target.declarations ?? [];
    const stage =
      declarations.map(ownReleaseTag).find((tag) => tag !== undefined) ??
      inherited;
    compare(name, declarations, inherited);
    for (const member of target.members?.values() ?? []) {
      const memberName =
        member.escapedName === ts.InternalSymbolName.Constructor
          ? "constructor"
          : member.escapedName === ts.InternalSymbolName.Call
            ? "(call)"
            : member.escapedName === ts.InternalSymbolName.New
              ? "(new)"
              : member.name;
      compare(`${name}.${memberName}`, member.declarations ?? [], stage);
    }
    if (
      target.flags & ts.SymbolFlags.Class &&
      !(target.flags & ts.SymbolFlags.Namespace)
    ) {
      // A class keeps its static members with its exports, apart from instance members. When
      // a namespace merges into the class, the checker lists those static members among the
      // namespace's exports, so the namespace pass below visits them once instead.
      for (const member of target.exports?.values() ?? []) {
        if (member.name !== "prototype") {
          compare(`${name}.${member.name}`, member.declarations ?? [], stage);
        }
      }
    }
    if (target.flags & ts.SymbolFlags.Namespace) {
      for (const exported of checker.getExportsOfModule(target)) {
        visit(exported, `${name}.${exported.name}`, stage);
      }
    }
  };
  for (const exported of checker.getExportsOfModule(module)) {
    visit(exported, exported.name);
  }
  return problems;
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
    const weakened = await strictContractViolations(config, pkg.dir);
    if (weakened.length > 0) {
      throw new Error(
        `${path} weakens the strict API contract:\n  ${weakened.join("\n  ")}`,
      );
    }
    const mixed = mixedOverloadStages(entrypoint);
    if (mixed.length > 0) {
      throw new Error(
        `${pkg.packageJson.name} mixes release stages:\n  ${mixed.join("\n  ")}`,
      );
    }
    // Extractor always runs as a non-local build, so it writes reports only to the temp
    // folder and never touches the reviewed reports. In update mode a changed or missing
    // report is expected rather than a failure; the new reports are copied into place only
    // after every other check for the package has passed, so a rejected surface leaves none
    // behind. In check mode Extractor's own advice names a local build, which this
    // repository never runs, so the message is replaced with the command that updates.
    const result = Extractor.invoke(config, {
      localBuild: false,
      messageCallback: (message) => {
        if (message.messageId !== "console-api-report-not-copied") {
          return;
        }
        message.handled = true;
        if (mode === "update") {
          message.logLevel = ExtractorLogLevel.None;
        } else {
          console.error(
            `${pkg.packageJson.name}: the API report is missing or out of date; run pnpm build:docs and review the changes`,
          );
        }
      },
    });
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
        await rm(output, { recursive: true, force: true });
        await cp(generated, output, { recursive: true });
        await mkdir(config.reportFolder, { recursive: true });
        for (const report of config.reportConfigs) {
          const reviewed = join(config.reportFolder, report.fileName);
          const fresh = await readFile(
            join(config.reportTempFolder, report.fileName),
            "utf8",
          );
          const current = await readFile(reviewed, "utf8").catch(() => null);
          // Line endings alone are not a change; a checkout may normalize them.
          if (current === null || lf(current) !== lf(fresh)) {
            await writeFile(reviewed, fresh);
            console.log(`Updated ${reviewed}; review and commit it.`);
          }
        }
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
