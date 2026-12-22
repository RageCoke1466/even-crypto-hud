export const statement = 'I agree to the Crypto HUD CLA v1.0 for my contributions to this pull request, including revisions.';

// Stable GitHub account IDs for the project owner and Dependabot.
const exempt = new Set([12090689, 49699333]);

export function check(pull, comments) {
  const { nodes, totalCount } = pull.commits;
  if (!nodes.length || nodes.length !== totalCount) throw new Error('Incomplete commit list');
  const authors = new Set([pull.author?.databaseId]);
  for (const { commit } of nodes) {
    const list = commit.authors;
    if (!list.nodes.length || list.nodes.length !== list.totalCount) throw new Error('Incomplete author list');
    for (const { user } of list.nodes) authors.add(user?.databaseId);
  }

  const missing = [];
  const signed = [];
  for (const id of authors) {
    if (!Number.isSafeInteger(id)) throw new Error('Unlinked author identity');
    if (exempt.has(id)) continue;
    const signature = comments.find(comment => comment.author?.databaseId === id
      && !comment.lastEditedAt && comment.body.trim() === statement);
    if (signature) signed.push(signature);
    else missing.push(id);
  }
  return { missing, signed };
}
