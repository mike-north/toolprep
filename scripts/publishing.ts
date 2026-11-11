/**
 * Release infrastructure only: validate the OIDC release workflow and enumerate
 * actual publishable packages. No product assessment or readiness state is involved.
 */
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

/**
 * Validate the exact trust boundary before owner setup can mutate any service:
 * the workflow npm trusts runs only for pushes to main, in environment npm,
 * authenticates through OIDC alone, and hands versioning and publication to the
 * Changesets action.
 */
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
  if (JSON.stringify(triggers) !== '{"push":{"branches":["main"]}}') {
    throw new Error("Release workflow must run only on push to main");
  }
  const jobs = record(workflow.jobs);
  if (Object.keys(jobs).length !== 1 || !("release" in jobs)) {
    throw new Error("Release workflow must contain only the release job");
  }
  const job = record(jobs.release);
  if (job.environment !== publisher.environment) {
    throw new Error(`Publishing environment must be ${publisher.environment}`);
  }
  const permissions = record(job.permissions);
  for (const scope of ["contents", "pull-requests", "id-token"]) {
    if (permissions[scope] !== "write") {
      throw new Error(`Release job requires ${scope}: write`);
    }
  }
  if (
    !Array.isArray(job.steps) ||
    !job.steps.some(
      (step: unknown) => record(step).uses === "changesets/action@v1",
    )
  ) {
    throw new Error("Release job must run changesets/action@v1");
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

// Importing the shared trust contract never starts a check or service request.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3 || process.argv[2] !== "check") {
      throw new Error("Expected publishing mode: check");
    }
    await checkWorkflow(process.cwd());
    console.log("Release workflow checked; no service calls made.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
