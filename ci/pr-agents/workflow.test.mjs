// The limits in docs/develop/pr-agents.md, read from the workflow like a lint.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const text = readFileSync(new URL('../../.github/workflows/pr-agents.yml', import.meta.url), 'utf8').replace(/^\s*#.*\n/gm, '');
const [head, ...rest] = text.split(/^ {2}(?=[a-z]+:\n {4})/m);
const jobs = Object.fromEntries(rest.map((job) => [job.slice(0, job.indexOf(':')), job]));
const secretsOf = (job) => [...job.matchAll(/secrets\.(\w+)/g)].map(([, name]) => name);

test('the workflow has the jobs these rules are about', () => {
  assert.deepEqual(Object.keys(jobs), ['gate', 'review', 'qa', 'comment']);
});

test('it only starts from events that run the file from main', () => {
  assert.match(head, /^on:\n {2}workflow_run:/m);
  assert.doesNotMatch(text, /pull_request_target|^ {2}pull_request:/m);
});

test('no job can write with the workflow token', () => {
  assert.doesNotMatch(text.replace('permission-pull-requests: write', ''), /:\s*write/);
});

test('each secret is in the one place that needs it', () => {
  assert.deepEqual(secretsOf(jobs.gate), []);
  assert.deepEqual(secretsOf(jobs.review), ['CLAUDE_CODE_OAUTH_TOKEN']);
  assert.deepEqual(secretsOf(jobs.qa), ['CLAUDE_CODE_OAUTH_TOKEN']);
  assert.deepEqual(secretsOf(jobs.comment), ['PR_AGENTS_APP_KEY']);
  for (const job of [jobs.review, jobs.qa]) assert.match(job, /name: pr-agents-claude\n/);
  assert.match(jobs.comment, /name: pr-agents-comment\n/);
});

test('files of a pull request never enter the workspace, and only the reviewer gets them', () => {
  assert.doesNotMatch(text, /\bref:/);
  for (const [name, job] of Object.entries(jobs)) assert.equal(job.includes('/tarball/'), name === 'review', name);
  assert.match(jobs.review, /tar [^\n]*-C "\$WORK\/pr"/);
  assert.equal(text.match(/actions\/checkout@/g).length, text.match(/persist-credentials: false/g).length);
});

test('no text from a pull request or comment is pasted into a script', () => {
  for (const [, script] of text.matchAll(/(?<=^ *(?:- )?)run: (\|\n(?: {10}.*\n)+|.*\n)/gm)) assert.doesNotMatch(script, /\$\{\{/);
});
