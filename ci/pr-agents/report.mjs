// Turns the agents' answers into one pull request comment and posts it.
// The answers are untrusted: a pull request can try to talk an agent into anything.
import { github } from './github.mjs';

/** First line of every report. The gate looks for it to review a pull request only once by itself. */
export const MARKER = '<!-- pr-agents -->';

const COMMENT_LIMIT = 60_000;
const TEXT_LIMIT = 1200;
const LIST_LIMIT = 30;
const SECRET = /sk-ant-|gh[a-z]_[A-Za-z0-9]{20}|github_pat_|-----BEGIN/;

/** Agent text as plain words: no mentions, issue references, links, images, HTML or Markdown. */
export function plain(value) {
  const oneLine = String(value).replace(/\s+/g, ' ').trim().slice(0, TEXT_LIMIT);
  return oneLine
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\`*_[\]()|~!]/g, '\\$&')
    .replace(/@|#|:(?=\/\/)|www(?=\.)|gh(?=-\d)/gi, '$&\u200b');
}

function location({ path, line }, { repo, sha }) {
  const label = `${plain(path)}${line > 0 ? `:${line}` : ''}`;
  const isPlainPath = /^[\w.@+-][\w.@+ /-]*$/.test(path) && !path.split('/').includes('..');
  if (!isPlainPath) return label;
  return `[${label}](https://github.com/${repo}/blob/${sha}/${encodeURI(path)}${line > 0 ? `#L${line}` : ''})`;
}

const rows = (items, row) => [
  ...items.slice(0, LIST_LIMIT).map(row),
  ...(items.length > LIST_LIMIT ? [`- and ${items.length - LIST_LIMIT} more`] : []),
];

function reviewPart({ review, runUrl, ...where }) {
  if (!review) return [`### ⚠️ Review: did not finish`, '', `Nothing was checked. [Run log](${runUrl})`];
  return [
    `### ${review.verdict === 'ready' ? '✅' : '❌'} Review: ${review.verdict}`,
    '',
    plain(review.summary),
    '',
    ...rows(review.findings, (finding) => `- **${finding.severity}** ${location(finding, where)}: ${plain(finding.problem)}`),
    '',
    `Not checked: ${plain(review.notChecked)}`,
  ];
}

function qaPart({ qa, qaReason, runUrl }) {
  if (qaReason) return [`### ➖ QA: not needed`, '', `Because ${qaReason}.`];
  if (!qa) return [`### ⚠️ QA: did not finish`, '', `Nothing was tested. [Run log](${runUrl})`];
  const checks = [...qa.checks].sort((a, b) => a.result.localeCompare(b.result));
  return [
    `### ${qa.verdict === 'pass' ? '✅' : '❌'} QA: ${qa.verdict}`,
    '',
    plain(qa.summary),
    '',
    ...rows(checks, ({ result, step, happened }) => `- **${result}** ${plain(step)}: ${plain(happened)}`),
    '',
    `Tried to break: ${plain(qa.triedToBreak)}`,
    '',
    `Not tested: ${plain(qa.notTested)}`,
  ];
}

export function report(input) {
  const { reason, runUrl, sha, review, qa } = input;
  if (reason) return `Nothing was reviewed: ${reason}.`;
  // The raw answers, before plain() changes a character of them.
  if (SECRET.test(JSON.stringify([review, qa]))) return `${MARKER}\n### ⚠️ Report withheld\n\nIt had text that looks like a secret. Check the [run log](${runUrl}) and this pull request before you merge.`;
  const footer = [
    '',
    '---',
    `Commit ${sha.slice(0, 7)}. Written by AI agents that cannot approve, merge or push; a person decides. Later commits are not reviewed until someone with write access comments \`/review\`.`,
  ];
  const text = [MARKER, ...reviewPart(input), '', ...qaPart(input), ...footer].join('\n');
  return text.length > COMMENT_LIMIT ? `${text.slice(0, COMMENT_LIMIT)}\n\n[cut here: too long]` : text;
}

const parsed = (json) => (json ? JSON.parse(json) : undefined);

async function main() {
  const { GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: run, PR_NUMBER: number, HEAD_SHA: sha, REASON: reason, QA_REASON: qaReason, REVIEW, QA } = process.env;
  const body = report({ repo, sha, reason, qaReason, review: parsed(REVIEW), qa: parsed(QA), runUrl: `https://github.com/${repo}/actions/runs/${run}` });
  const { html_url: url } = await github(`repos/${repo}/issues/${number}/comments`, { method: 'POST', body: { body } });
  console.log(url);
}

if (import.meta.main) await main();
