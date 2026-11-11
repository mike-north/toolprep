/**
 * Owner-operated bootstrap for npm trusted publishing. Existing registry packages
 * and the exact release workflow are prerequisites. This does not publish or
 * claim OIDC works; only a later real publish can verify the external trust link.
 */
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import {
  checkWorkflow,
  publicPackages,
  publisher,
  record,
} from "./publishing.ts";

/** Run literal service arguments without a shell; never expose inherited auth tokens. */
function command(
  binary: string,
  args: readonly string[],
  input?: string,
): string {
  const env = { ...process.env };
  delete env.GITHUB_TOKEN;
  delete env.GH_TOKEN;
  const result = spawnSync(binary, args, {
    encoding: "utf8",
    env,
    ...(input === undefined ? {} : { input }),
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `${binary} ${args[0] ?? ""} failed: ${result.stderr.trim()}`,
    );
  }
  return result.stdout.trim();
}

try {
  const root = process.cwd();
  await checkWorkflow(root);
  const packages = await publicPackages(root);
  if (packages.length === 0) {
    throw new Error("No publishable packages; setup is not ready");
  }
  const account = record(JSON.parse(command("gh", ["api", "user"])));
  if (account.login !== publisher.owner) {
    throw new Error("gh must be signed in to the repository owner's account");
  }
  const repo = record(
    JSON.parse(command("gh", ["repo", "view", "--json", "nameWithOwner"])),
  );
  if (repo.nameWithOwner !== `${publisher.owner}/${publisher.repository}`) {
    throw new Error("Checkout must be mike-north/toolprep");
  }
  if (!command("npm", ["whoami"])) {
    throw new Error("Owner must log into npm before setup");
  }
  for (const pkg of packages) {
    // npm does not attach a trusted publisher to a package that does not yet exist.
    command("npm", [
      "view",
      pkg.packageJson.name,
      "version",
      "--json",
      "--registry=https://registry.npmjs.org",
    ]);
  }
  const endpoint = `repos/${publisher.owner}/${publisher.repository}/environments/${publisher.environment}`;
  command(
    "gh",
    ["api", "-X", "PUT", endpoint, "--input", "-"],
    JSON.stringify({
      deployment_branch_policy: {
        protected_branches: false,
        custom_branch_policies: true,
      },
    }),
  );
  const policies = record(
    JSON.parse(
      command("gh", ["api", `${endpoint}/deployment-branch-policies`]),
    ),
  );
  if (!Array.isArray(policies.branch_policies)) {
    throw new Error("Cannot inspect deployment branch policies");
  }
  const rules: readonly unknown[] = policies.branch_policies;
  if (
    rules.some(
      (rule) => record(rule).name !== "main" || record(rule).type !== "branch",
    )
  ) {
    throw new Error(
      "Environment has extra deployment policies; owner must remove them before publishing",
    );
  }
  if (rules.length === 0) {
    command("gh", [
      "api",
      "-X",
      "POST",
      `${endpoint}/deployment-branch-policies`,
      "-f",
      "name=main",
      "-f",
      "type=branch",
    ]);
  }
  console.log(
    `Publisher: GitHub Actions\nOrganization or user: ${publisher.owner}\nRepository: ${publisher.repository}\nWorkflow filename: ${publisher.workflow}\nEnvironment name: ${publisher.environment}`,
  );
  for (const pkg of packages) {
    console.log(
      `Configure ${pkg.packageJson.name}: https://www.npmjs.com/package/${pkg.packageJson.name}/access`,
    );
  }
  console.log(
    "In npm settings, allow direct npm publish for this publisher and require two-factor authentication and disallow tokens. Configure each package above manually.",
  );
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    await prompt.question(
      "Press Enter once all trusted publishers are saved... ",
    );
  } finally {
    prompt.close();
  }
  console.log(
    "Pushes to main open or update the Version Packages pull request; merging it publishes any unpublished public package.",
  );
  console.log(
    "Setup prepared; OIDC is not verified until a real publish from the release workflow on main. New npm trust configurations must first publish within npm's documented expiry window.",
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
