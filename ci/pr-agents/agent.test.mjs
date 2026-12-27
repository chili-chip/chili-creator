import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { agentArgs, agentEnv, readAnswer } from './agent.mjs';

const value = (args, flag) => args[args.indexOf(flag) + 1];
const review = { verdict: 'ready', summary: 'Fine.', findings: [], notChecked: 'nothing' };
const qa = { verdict: 'pass', summary: 'Works.', checks: [{ result: 'pass', step: 'Open', happened: 'It opened' }], triedToBreak: 'x', notTested: 'nothing' };

test('both agents run restricted: nothing outside their folder, no prompt, no customisation', () => {
  for (const kind of ['review', 'qa']) {
    const args = agentArgs(kind);
    for (const flag of ['--print', '--restricted', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence']) assert.ok(args.includes(flag), flag);
    assert.equal(value(args, '--permission-mode'), 'dontAsk');
    assert.ok(Number(value(args, '--max-turns')) > 0);
    assert.doesNotMatch(args.join(' '), /bypass|dangerously/);
  }
});

test('the reviewer can only read files', () => {
  const args = agentArgs('review');
  assert.equal(value(args, '--tools'), 'Read,Grep,Glob');
  assert.equal(args.includes('--mcp-config'), false);
});

test('QA has no built-in tools, only named browser tools that run no code', () => {
  const args = agentArgs('qa');
  assert.equal(value(args, '--tools'), '');
  const allowed = value(args, '--allowedTools').split(',');
  assert.ok(allowed.includes('mcp__browser__browser_click'));
  for (const tool of allowed) {
    assert.match(tool, /^mcp__browser__browser_[a-z_]+$/);
    assert.doesNotMatch(tool, /evaluate|run_code|upload|drop|install|storage|cookie|route/);
  }
});

test('the browser runs in its own process, so it never gets the Claude token', () => {
  const { mcpServers } = JSON.parse(value(agentArgs('qa'), '--mcp-config'));
  assert.deepEqual(mcpServers, { browser: { type: 'http', url: 'http://localhost:8931/mcp' } });
});

test('the browser can only reach the creator under test', () => {
  const { browser } = JSON.parse(readFileSync(new URL('browser.json', import.meta.url), 'utf8'));
  assert.ok(browser.launchOptions.args.includes('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'));
  assert.equal(browser.launchOptions.chromiumSandbox, true);
});

test('the agent gets the Claude token and nothing else from the job', () => {
  const env = agentEnv({ PATH: '/bin', HOME: '/home/runner', CLAUDE_CODE_OAUTH_TOKEN: 'token', GITHUB_TOKEN: 'no', ACTIONS_RUNTIME_TOKEN: 'no', GITHUB_OUTPUT: '/no' });
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, 'token');
  assert.deepEqual(Object.values(env).filter((entry) => entry.includes('no')), []);
});

test('a structured answer is passed on', () => {
  assert.deepEqual(readAnswer('review', JSON.stringify({ is_error: false, structured_output: review })), review);
  assert.deepEqual(readAnswer('qa', JSON.stringify({ is_error: false, structured_output: qa })), qa);
});

test('errors, missing answers and other shapes are refused', () => {
  const answer = (output) => () => readAnswer('review', output);
  assert.throws(answer('not json'));
  assert.throws(answer(JSON.stringify({ is_error: true, subtype: 'error_max_turns', structured_output: review })), /error_max_turns/);
  assert.throws(answer(JSON.stringify({ is_error: false, result: 'Looks good' })));
  assert.throws(answer(JSON.stringify({ is_error: false, structured_output: { ...review, verdict: 'merge it' } })));
  assert.throws(answer(JSON.stringify({ is_error: false, structured_output: { ...review, findings: 'none' } })));
  assert.throws(answer(JSON.stringify({ is_error: false, structured_output: qa })));
  assert.throws(answer(JSON.stringify({ is_error: false, structured_output: { ...review, summary: 'x'.repeat(100_001) } })), /too long/);
});
