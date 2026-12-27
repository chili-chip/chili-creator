// Decides whether the agents run on a pull request, before anything costs
// minutes or tokens. Reads GitHub only; runs no code from the pull request.
import { readFileSync } from 'node:fs';
import { changedFiles, github, setOutputs } from './github.mjs';
import { MARKER } from './report.mjs';

const DEPENDABOT = 'dependabot[bot]';

/** What the event is about: a finished CI run, or a /review comment. Undefined when it is neither. */
export function target({ workflow_run: run, issue, comment }) {
  if (run) {
    const [pull] = run.pull_requests;
    return pull && { asked: false, number: pull.number, sha: run.head_sha, buildRun: run.id };
  }
  if (!issue?.pull_request || !/^\s*\/review(\s|$)/.test(comment.body)) return undefined;
  return { asked: true, number: issue.number, by: comment.user.login };
}

const isCreator = (name) =>
  /^(app|citsy|chili-beat|chili-rpg)\//.test(name) && !/\.test\.tsx?$|^app\/src\/test\/|\/fixtures\/|\.md$|\/LICENSE$/.test(name);
const isDependency = (name) => name === 'package-lock.json';

/** `reply` means a person with write access asked, and should hear why nothing ran. */
export function decide({ repo, asked, sha, pull, comments, files, buildRun, permission }) {
  const no = (reason, reply = false) => ({ review: false, qa: false, reply, reason, qaReason: '' });

  if (asked && !['admin', 'write'].includes(permission)) return no('only people with write access can ask for a review');
  if (pull.head.repo?.full_name !== repo) return no('pull requests from forks are not reviewed', asked);
  if (pull.state !== 'open') return no('the pull request is closed', asked);
  if (!asked) {
    if (pull.user.login === DEPENDABOT) return no('Dependabot pull requests are reviewed only on /review');
    if (pull.draft) return no('drafts are reviewed only on /review');
    if (pull.head.sha !== sha) return no('a newer commit was pushed');
    if (comments.some(({ user, body }) => user?.type === 'Bot' && body?.startsWith(MARKER))) return no('already reviewed once, /review runs it again');
  }
  if (!buildRun) return no('CI has not passed on the newest commit yet', asked);

  const qa = files.some(({ filename }) => isCreator(filename) || (asked && isDependency(filename)));
  return { review: true, qa, reply: false, reason: '', qaReason: qa ? '' : 'nothing visible in the creator changed' };
}

async function allComments(repo, number) {
  const comments = [];
  for (let page = 1; ; page++) {
    const batch = await github(`repos/${repo}/issues/${number}/comments?per_page=100&page=${page}`);
    comments.push(...batch);
    if (batch.length < 100) return comments;
  }
}

async function greenBuild(repo, sha) {
  const { workflow_runs: runs } = await github(`repos/${repo}/actions/workflows/ci.yml/runs?event=pull_request&status=success&head_sha=${sha}&per_page=1`);
  return runs[0]?.id;
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  const found = target(JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')));
  if (!found) {
    console.log('No pull request to review.');
    return;
  }
  const { asked, number, by } = found;
  const pull = await github(`repos/${repo}/pulls/${number}`);
  const head = pull.head.sha;
  const permission = asked ? (await github(`repos/${repo}/collaborators/${by}/permission`)).permission : undefined;
  const buildRun = asked ? await greenBuild(repo, head) : found.buildRun;
  const answer = decide({
    ...found,
    repo,
    pull,
    permission,
    comments: asked ? [] : await allComments(repo, number),
    files: await changedFiles(repo, pull.base.sha, head),
    buildRun,
  });
  console.log(answer);
  setOutputs({ ...answer, number, sha: head, base: pull.base.sha, build_run: buildRun ?? '' });
}

if (import.meta.main) await main();
