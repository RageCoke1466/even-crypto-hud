# Contributing to Crypto HUD

Run `pnpm test`, `pnpm run typecheck` and `pnpm run build` before opening a pull request. Keep API keys, personal information and internal documents out of commits, screenshots and comments.

## Sign for your contributions

1. Open a pull request. List all authors and identify any third-party material, its source and license. If you represent an organization, name it and confirm that you can bind it. Obtain any necessary employer or client permissions first.
2. Read the [Crypto HUD Contributor License Agreement v1.0](CLA.md). You keep ownership. The agreement permits the project owner to license your work commercially, including in closed-source products and services.
3. Each external contributor posts the exact sentence in the [acceptance section](CLA.md#6-acceptance) as a new comment on the PR. Sign once per PR, including subsequent revisions. Do not paste personal documents or email addresses into a public thread.
4. Check the **Crypto HUD CLA** status. For an edited comment, post a fresh one. If a commit is unlinked, [connect the commit email to your GitHub account](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/adding-an-email-address-to-your-github-account) or ask a maintainer for help.

Reporting an issue or suggesting a feature does not require a signature.

## Before merging

- Require **Crypto HUD CLA** on the latest commit. The check compares the submitter and GitHub-linked authors and co-authors against the PR's signing comments. Only the project owner and the official Dependabot account are exempt for their own work. Split requests with more than 100 commits or 100 authors on one commit.
- Verify the actual contributors, any unlinked or omitted authors, organizational authority and third-party terms. An automated match cannot establish ownership. Do not merge unresolved contributions or use them commercially. Obtain separate written permission for earlier contributions if needed.
- Keep a private record of the accepted CLA text and version, signature comments with account IDs and timestamps, PR URL, final commit and any separate permissions. Do not rely on editable comments as the only record.
- Preserve published versions of the agreement. Use a new version and matching acceptance statement for changed terms. Test the checker with `node --test .github/scripts/test-cla.mjs`.
