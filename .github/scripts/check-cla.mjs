import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { check, statement } from './cla.mjs';

const { GITHUB_REPOSITORY: repo, GITHUB_STEP_SUMMARY: summary, PR_NUMBER } = process.env;
const number = Number(PR_NUMBER);
if (!Number.isSafeInteger(number) || number < 1) throw new Error('Invalid PR number');
const [owner, name] = repo.split('/');
const api = (...args) => execFileSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const { head, state, base } = JSON.parse(api(`repos/${repo}/pulls/${number}`));
const dryRun = process.argv.includes('--dry-run');
if (!dryRun && (state !== 'open' || base.ref !== 'main')) process.exit(0);

function status(state, description) {
  console.log(state, description);
  if (dryRun) return;
  api(`repos/${repo}/statuses/${head.sha}`, '-f', 'context=Crypto HUD CLA', '-f', `state=${state}`,
    '-f', `description=${description}`, '-f', `target_url=https://github.com/${repo}/blob/main/CONTRIBUTING.md`);
}

const query = `
  query($owner: String!, $name: String!, $number: Int!, $endCursor: String) {
    repository(owner: $owner, name: $name) {
      pullRequest(number: $number) {
        headRefOid
        author { ... on User { databaseId } ... on Bot { databaseId } }
        commits(first: 100) {
          totalCount
          nodes { commit { authors(first: 100) { totalCount nodes { user { databaseId } } } } }
        }
        comments(first: 100, after: $endCursor) {
          pageInfo { hasNextPage endCursor }
          nodes { author { ... on User { databaseId } } body url createdAt lastEditedAt }
        }
      }
    }
  }`;

status('pending', 'Checking contributor signatures');
try {
  const pages = JSON.parse(api('graphql', '--paginate', '--slurp', '-f', `query=${query}`,
    '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${number}`))
    .map(page => page.data.repository.pullRequest);
  if (pages.some(page => page.headRefOid !== head.sha)) throw new Error('PR head changed during check');
  const { missing, signed } = check(pages[0], pages.flatMap(page => page.comments.nodes));
  if (summary) {
    const records = signed.map(c => `- Account ${c.author.databaseId} • ${c.createdAt} • ${c.url}`);
    appendFileSync(summary, [`### PR #${number} at ${head.sha}`, '', statement, '', ...records, ''].join('\n'));
  }
  if (missing.length) {
    console.log('Missing GitHub account IDs', missing);
    status('failure', `Missing signatures from ${missing.length} contributor(s). See the contribution guide.`);
    process.exitCode = 1;
  } else {
    status('success', 'All identified external contributors accepted CLA v1.0 or none were required.');
  }
} catch (error) {
  status('error', 'Could not verify authors and signatures. Review the workflow run before merging.');
  throw error;
}
