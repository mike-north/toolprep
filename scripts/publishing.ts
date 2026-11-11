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

/** The sub-actions of changesets/action that the release workflow composes, in job order. */
const releaseSteps = [
  { job: "select-mode", action: "select-mode" },
  { job: "version", action: "version" },
  { job: "publish", action: "publish" },
] as const;

/** A pin is a full commit SHA; a tag or branch can move after review. */
const commitPin = /^[0-9a-f]{40}$/;

/** Steps of one workflow job, validated as objects. */
function stepsOf(job: Record<string, unknown>): Record<string, unknown>[] {
  if (!Array.isArray(job.steps)) {
    throw new Error("Release job must have steps");
  }
  return job.steps.map((step: unknown) => record(step));
}

/** Compare a job's permissions to exactly the grants it needs; extra grants are drift. */
function requirePermissions(
  job: Record<string, unknown>,
  name: string,
  grants: Readonly<Record<string, string>>,
): void {
  const actual = record(job.permissions);
  for (const [scope, level] of Object.entries(grants)) {
    if (actual[scope] !== level) {
      throw new Error(`The ${name} job requires ${scope}: ${level}`);
    }
  }
  if (JSON.stringify(actual) !== JSON.stringify(grants)) {
    throw new Error(
      `The ${name} job permissions must be exactly ${JSON.stringify(grants)}`,
    );
  }
}

/**
 * Validate the exact trust boundary before owner setup can mutate any service:
 * the workflow npm trusts runs only for pushes to main, grants no authority by
 * default, gives only the publish job environment npm and the OIDC token, and
 * hands selection, versioning and publication (with git tags and GitHub
 * Releases) to the Changesets action's sub-actions at one pinned commit.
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
  if (JSON.stringify(workflow.permissions) !== "{}") {
    throw new Error(
      "Release workflow must grant no permissions by default (permissions: {})",
    );
  }
  const jobs = record(workflow.jobs);
  if (
    JSON.stringify(Object.keys(jobs)) !==
    JSON.stringify(releaseSteps.map((step) => step.job))
  ) {
    throw new Error(
      "Release workflow must contain only the select-mode, version and publish jobs",
    );
  }

  const selectMode = record(jobs["select-mode"]);
  const version = record(jobs.version);
  const publish = record(jobs.publish);
  if (
    selectMode.environment !== undefined ||
    version.environment !== undefined
  ) {
    throw new Error("Only the publish job may use an environment");
  }
  if (publish.environment !== publisher.environment) {
    throw new Error(`Publishing environment must be ${publisher.environment}`);
  }
  requirePermissions(selectMode, "select-mode", { contents: "read" });
  requirePermissions(version, "version", {
    contents: "write",
    "pull-requests": "write",
  });
  requirePermissions(publish, "publish", {
    contents: "write",
    "id-token": "write",
  });

  let pinned: string | undefined;
  for (const { job, action } of releaseSteps) {
    const matches = stepsOf(record(jobs[job])).filter(
      (step) =>
        typeof step.uses === "string" &&
        step.uses.startsWith("changesets/action"),
    );
    const step = matches[0];
    const [name = "", ref = ""] =
      typeof step?.uses === "string" ? step.uses.split("@") : [];
    if (matches.length !== 1 || name !== `changesets/action/${action}`) {
      throw new Error(
        `The ${job} job must run changesets/action/${action} (not changesets/action@...)`,
      );
    }
    if (!commitPin.test(ref)) {
      throw new Error(`changesets/action/${action} must use a full commit SHA`);
    }
    if (pinned !== undefined && pinned !== ref) {
      throw new Error(
        "The changesets/action sub-actions must share one commit",
      );
    }
    pinned = ref;
  }

  const publishStep = stepsOf(publish).find(
    (step) =>
      typeof step.uses === "string" &&
      step.uses.startsWith("changesets/action/publish@"),
  );
  const inputs = record(publishStep?.with);
  if (inputs["create-github-releases"] !== true) {
    throw new Error("Publishing must create GitHub Releases");
  }
  if (inputs["push-git-tags"] !== true) {
    throw new Error("Publishing must push git tags");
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
