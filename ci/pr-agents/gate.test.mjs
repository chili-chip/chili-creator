import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide, target } from './gate.mjs';
import { MARKER } from './report.mjs';

const REPO = 'chili-chip/chili-creator';
const SHA = 'a'.repeat(40);

const pull = (over = {}) => ({
  number: 7,
  state: 'open',
  draft: false,
  user: { login: 'pablolambo' },
  head: { sha: SHA, repo: { full_name: REPO } },
  ...over,
});
const onCi = (over = {}) => ({
  repo: REPO,
  asked: false,
  sha: SHA,
  pull: pull(),
  comments: [],
  files: [{ filename: 'app/src/shell/Shell.tsx' }],
  buildRun: 11,
  ...over,
});
const onAsk = (over = {}) => onCi({ asked: true, sha: undefined, permission: 'write', ...over });
const earlier = (over = {}) => ({ user: { type: 'Bot' }, body: `${MARKER}\nold report`, ...over });

test('a finished CI run points at its pull request, commit and build', () => {
  const event = { workflow_run: { id: 11, head_sha: SHA, pull_requests: [{ number: 7 }] } };
  assert.deepEqual(target(event), { asked: false, number: 7, sha: SHA, buildRun: 11 });
});

test('a CI run without a pull request (a fork, or a plain push) points at nothing', () => {
  assert.equal(target({ workflow_run: { id: 11, head_sha: SHA, pull_requests: [] } }), undefined);
});

test('/review on a pull request points at it and says who asked', () => {
  const event = { issue: { number: 7, pull_request: {} }, comment: { body: ' /review \r\nplease', user: { login: 'pablolambo' } } };
  assert.deepEqual(target(event), { asked: true, number: 7, by: 'pablolambo' });
});

test('other comments, and /review on an issue, point at nothing', () => {
  const user = { login: 'pablolambo' };
  assert.equal(target({ issue: { number: 7, pull_request: {} }, comment: { body: '/reviewer', user } }), undefined);
  assert.equal(target({ issue: { number: 7, pull_request: {} }, comment: { body: 'see /review', user } }), undefined);
  assert.equal(target({ issue: { number: 7 }, comment: { body: '/review', user } }), undefined);
});

test('the first green CI of a pull request gets a review, and QA when the creator changed', () => {
  assert.deepEqual(decide(onCi()), { review: true, qa: true, reply: false, reason: '', qaReason: '' });
});

test('only the first green CI does: a later push waits for /review', () => {
  assert.equal(decide(onCi({ comments: [earlier()] })).review, false);
  assert.equal(decide(onAsk({ comments: [earlier()] })).review, true);
});

test('a person quoting the report does not count as a report', () => {
  assert.equal(decide(onCi({ comments: [earlier({ user: { type: 'User' } })] })).review, true);
});

for (const [name, over] of [
  ['a draft', { pull: pull({ draft: true }) }],
  ['a closed pull request', { pull: pull({ state: 'closed' }) }],
  ['a Dependabot pull request', { pull: pull({ user: { login: 'dependabot[bot]' } }) }],
  ['a commit that is no longer the newest', { sha: 'b'.repeat(40) }],
]) {
  test(`${name} is not reviewed by itself`, () => {
    const answer = decide(onCi(over));
    assert.equal(answer.review, false);
    assert.equal(answer.qa, false);
    assert.equal(answer.reply, false);
    assert.notEqual(answer.reason, '');
  });
}

test('/review also works on drafts and on Dependabot, where dependencies get QA too', () => {
  assert.equal(decide(onAsk({ pull: pull({ draft: true }) })).review, true);
  const files = [{ filename: 'package-lock.json' }];
  const answer = decide(onAsk({ pull: pull({ user: { login: 'dependabot[bot]' } }), files }));
  assert.equal(answer.review, true);
  assert.equal(answer.qa, true);
  assert.equal(decide(onCi({ files })).qa, false);
});

test('a fork is never reviewed, whoever asks', () => {
  const fork = { pull: pull({ head: { sha: SHA, repo: { full_name: 'someone/chili-creator' } } }) };
  assert.equal(decide(onCi(fork)).review, false);
  assert.equal(decide(onAsk(fork)).review, false);
  assert.equal(decide(onAsk({ pull: pull({ head: { sha: SHA, repo: null } }) })).review, false);
});

test('/review from someone without write access does nothing and gets no answer', () => {
  for (const permission of ['read', 'none', undefined]) {
    const answer = decide(onAsk({ permission }));
    assert.equal(answer.review, false);
    assert.equal(answer.reply, false);
  }
});

test('/review before CI is green is answered, not run', () => {
  const answer = decide(onAsk({ buildRun: undefined }));
  assert.equal(answer.review, false);
  assert.equal(answer.reply, true);
  assert.match(answer.reason, /CI/);
});

for (const [filename, expected] of [
  ['app/src/tools/Paint.tsx', true],
  ['app/index.html', true],
  ['citsy/citsy.wasm', true],
  ['chili-rpg/chili-rpg.js', true],
  ['app/src/tools/Paint.test.tsx', false],
  ['app/src/test/setup.ts', false],
  ['app/src/bitsy/fixtures/a.bitsy', false],
  ['docs/index.md', false],
  ['e2e/rpg.spec.ts', false],
  ['.github/workflows/ci.yml', false],
]) {
  test(`${filename} ${expected ? 'needs' : 'does not need'} QA`, () => {
    const answer = decide(onCi({ files: [{ filename }] }));
    assert.equal(answer.review, true);
    assert.equal(answer.qa, expected);
    assert.equal(answer.qaReason === '', expected);
  });
}
