import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARKER, plain, report } from './report.mjs';

const SHA = 'abcdef1234567890abcdef1234567890abcdef12';
const base = { repo: 'chili-chip/chili-creator', sha: SHA, runUrl: 'https://github.com/chili-chip/chili-creator/actions/runs/1', reason: '', qaReason: '' };
const review = { verdict: 'fix first', summary: 'Copies overwrite.', findings: [{ severity: 'blocker', path: 'app/src/a b.ts', line: 12, problem: 'The second copy replaces the first.' }], notChecked: 'nothing' };
const qa = { verdict: 'fail', summary: 'Copy is lost.', checks: [{ result: 'fail', step: 'Copy twice', happened: 'One copy' }, { result: 'pass', step: 'Open', happened: 'Opened' }], triedToBreak: 'Reload', notTested: 'nothing' };
const both = (over = {}) => report({ ...base, review, qa, ...over });

test('the report starts with the marker the gate looks for, and leads with both verdicts', () => {
  const text = both();
  assert.ok(text.startsWith(MARKER));
  assert.match(text, /Review: fix first/);
  assert.match(text, /QA: fail/);
  assert.match(text, /abcdef1/);
  assert.match(text, /\/review/);
});

test('findings link to the line in the commit that was reviewed', () => {
  assert.match(both(), new RegExp(`https://github.com/chili-chip/chili-creator/blob/${SHA}/app/src/a%20b.ts#L12`));
});

test('a path that is not a plain path is shown, not linked', () => {
  for (const path of ['../../x', 'a](https://evil.example)', '/etc/passwd', 'a\nb']) {
    const text = both({ review: { ...review, findings: [{ ...review.findings[0], path }] } });
    assert.doesNotMatch(text, /blob\//);
    assert.doesNotMatch(text, /https:\/\/evil/);
  }
});

test('failed checks come before passed ones', () => {
  const text = both();
  assert.ok(text.indexOf('Copy twice') < text.indexOf('Opened'));
});

test('text from an agent cannot mention people, link, embed or add markup', () => {
  const out = plain('@kacper fixes #12 ![x](https://evil.example/?q=1) <img src=x> www.evil.example `a` **b**\n# Title | <!-- x -->');
  assert.doesNotMatch(out, /@kacper|#12|https:\/\/|<|www\.|\n|!\[|(?<!\\)`|(?<!\\)\*|(?<!\\)\|/);
  assert.match(out, /kacper/);
});

test('anything that looks like a secret stops the whole report', () => {
  for (const secret of ['sk-ant-oat01-abcdefghijklmnop', 'ghs_abcdefghijklmnopqrstuvwxyz0123456789', 'github_pat_11ABCDEFG0abcdefghijkl', '-----BEGIN RSA PRIVATE KEY-----']) {
    const text = both({ review: { ...review, summary: `Look: ${secret}` } });
    assert.doesNotMatch(text, new RegExp(secret.slice(0, 12)));
    assert.match(text, /withheld/);
    assert.ok(text.startsWith(MARKER));
  }
});

test('an agent that did not finish is said plainly, never as a pass', () => {
  const text = both({ review: undefined });
  assert.match(text, /Review: did not finish/);
  assert.match(text, /actions\/runs\/1/);
});

test('QA that was not needed says why', () => {
  assert.match(both({ qa: undefined, qaReason: 'nothing visible changed' }), /QA: not needed.*nothing visible changed/s);
});

test('a refused /review gets one line with the reason and no marker', () => {
  const text = report({ ...base, reason: 'CI has not passed on the newest commit yet' });
  assert.match(text, /CI has not passed/);
  assert.ok(!text.includes(MARKER));
});

test('a very long report still fits in a GitHub comment', () => {
  const findings = Array.from({ length: 500 }, () => ({ ...review.findings[0], problem: 'x'.repeat(2000) }));
  assert.ok(both({ review: { ...review, findings } }).length < 65_536);
});
