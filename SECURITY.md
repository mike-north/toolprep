# Security policy

toolprep assesses executables that a host may run, so reports about it are taken seriously.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub private vulnerability reporting: open the
repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue or
pull request for a suspected vulnerability.

Include the affected version, the Node.js version, a minimal input that reproduces the problem,
and what you observed.

## What counts as a security issue

Examples of problems worth reporting privately:

- An assessment that reports a subject as reaching less than it actually does, in a way a policy
  tool could be tricked by.
- Input that crashes the process, hangs, or exhausts memory instead of producing a documented
  error.
- Tooling in this repository that could be made to execute untrusted input or leak credentials.

Bugs in the shell parser or in command and word analysis usually belong to
[sh-ast](https://github.com/mike-north/sh-ast/security) or
[sh-analysis](https://github.com/mike-north/sh-analysis/security); tell us too if toolprep is
affected.

## Supported versions

The project is in the 0.x series and has no published packages yet. Once there are, fixes land in
the latest 0.x release only.

## What to expect

This is a volunteer-maintained project. We will acknowledge a report, assess it, and keep you
informed of progress. We credit reporters in the release notes unless you prefer otherwise. Please
allow a reasonable period to publish a fix before disclosing details publicly.
