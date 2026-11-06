/**
 * Release infrastructure only: validate the OIDC workflow and enumerate actual
 * publishable packages. No product assessment or readiness state is involved.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { getPackages } from "@manypkg/get-packages";
import { parse } from "yaml";

/** The npm trust identity must agree with the checked workflow and owner setup. @internal */
export const publisher = {
  owner: "mike-north",
  repository: "toolprep",
  workflow: "release.yml",
  environment: "npm",
} as const;

/** Runtime JSON is a dictionary only after its object shape is verified. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reject malformed service responses and workflow structures before using them. @internal */
export function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error("Expected an object in publishing configuration");
  }
  return value;
}

/** Validate the exact trust boundary before owner setup can mutate any service. @internal */
export async function checkWorkflow(root: string): Promise<void> {
  const text = await readFile(
    join(root, ".github/workflows", publisher.workflow),
    "utf8",
  );
  if (/NPM_TOKEN|NODE_AUTH_TOKEN/.test(text)) {
    throw new Error(
      "Release workflow must use OIDC without an npm authentication token",
    );
  }
  const workflow = record(parse(text));
  const triggers = record(workflow.on);
  const push = record(triggers.push);
  if (
    Object.keys(triggers).length !== 1 ||
    !Array.isArray(push.branches) ||
    push.branches.length !== 1 ||
    push.branches[0] !== "main"
  ) {
    throw new Error("Release workflow must run only on pushes to main");
  }
  const jobs = record(workflow.jobs);
  for (const name of ["prepare", "version", "publish"]) {
    const job = record(jobs[name]);
    if (
      typeof job.if !== "string" ||
      !job.if.includes("github.ref == 'refs/heads/main'") ||
      !job.if.includes("github.repository == 'mike-north/toolprep'")
    ) {
      throw new Error(
        `Release job ${name} must restrict the main repository boundary`,
      );
    }
  }
  const publish = record(jobs.publish);
  if (publish.environment !== publisher.environment) {
    throw new Error(`Publishing environment must be ${publisher.environment}`);
  }
  if (record(publish.permissions)["id-token"] !== "write") {
    throw new Error("Publishing requires id-token: write");
  }
}

/**
 * Changesets selects pnpm for this workspace; that client implements the OIDC
 * exchange itself. Require the reviewed packageManager pin, not npm's unrelated
 * CLI floor. Version identity is a preflight, never proof of registry acceptance.
 * @internal
 */
export function checkRuntime(): void {
  if (process.versions.node.split(".")[0] !== "24") {
    throw new Error("Trusted publishing requires Node 24");
  }
  const manifest = record(
    JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")),
  );
  const pin = manifest.packageManager;
  if (
    typeof pin !== "string" ||
    !/^pnpm@(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(pin)
  ) {
    throw new Error("packageManager must select an exact pnpm release");
  }
  const expected = pin.slice("pnpm@".length);
  const result = spawnSync("pnpm", ["--version"], { encoding: "utf8" });
  if (result.error) {
    throw new Error(
      `Cannot identify selected pnpm client: ${result.error.message}`,
    );
  }
  if (result.status !== 0 || result.stdout.trim() !== expected) {
    throw new Error(
      `Trusted publishing requires selected ${pin}; found ${result.stdout.trim() || "unavailable client"}`,
    );
  }
}

/** Privacy determines publishing eligibility, never exemption from version gates. @internal */
export async function publicPackages(root: string) {
  const workspace = await getPackages(root);
  return [
    ...(workspace.rootPackage ? [workspace.rootPackage] : []),
    ...workspace.packages,
  ].filter((pkg) => !pkg.packageJson.private);
}

// Importing the shared trust contract never starts a publish or service request.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const mode = process.argv[2];
    if (
      process.argv.length !== 3 ||
      (mode !== "check" &&
        mode !== "available" &&
        mode !== "publish" &&
        mode !== "runtime")
    ) {
      throw new Error(
        "Expected publishing mode: check, available, publish, or runtime",
      );
    }
    await checkWorkflow(process.cwd());
    if (mode === "runtime") {
      checkRuntime();
    } else if (mode === "check") {
      console.log(
        "Trusted-publishing workflow contract checked; no service calls made.",
      );
    } else {
      const packages = await publicPackages(process.cwd());
      if (mode === "available") {
        console.log(packages.length > 0 ? "true" : "false");
      } else {
        if (packages.length === 0) {
          throw new Error("No publishable packages; no publish was attempted");
        }
        checkRuntime();
        // This explicit entrypoint is invoked only by the authorized main workflow.
        // Changesets owns registry comparison, dependency order, and publish semantics.
        const result = spawnSync(
          process.execPath,
          [
            fileURLToPath(import.meta.resolve("@changesets/cli/bin.js")),
            "publish",
          ],
          { stdio: "inherit" },
        );
        if (result.error) {
          throw result.error;
        }
        if (result.status !== 0) {
          throw new Error("Changesets publishing failed");
        }
      }
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
