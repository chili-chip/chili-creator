// Runs one agent (review or qa) with Claude Code and passes its answer on.
// This step holds the Claude token, so it gives the agent as little as it can:
// see docs/develop/pr-agents.md. Flags: https://code.claude.com/docs/en/cli-reference
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setOutputs } from './github.mjs';

const here = import.meta.dirname;
// The answer travels in an environment variable, and Linux caps one at 128 KiB.
const ANSWER_LIMIT = 100_000;
const text = { type: 'string' };
const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const list = (properties) => ({ type: 'array', items: object(properties) });
const oneOf = (...values) => ({ enum: values });

const browserTools = [
  'navigate', 'navigate_back', 'snapshot', 'take_screenshot', 'console_messages', 'wait_for', 'resize',
  'click', 'hover', 'drag', 'type', 'fill_form', 'press_key', 'select_option', 'handle_dialog',
  'find', 'mouse_click_xy', 'mouse_drag_xy', 'mouse_move_xy',
].map((name) => `mcp__browser__browser_${name}`);

const agents = {
  review: {
    model: 'opus',
    turns: 60,
    minutes: 12,
    tools: 'Read,Grep,Glob',
    allowed: ['Read', 'Grep', 'Glob'],
    answer: {
      verdict: oneOf('ready', 'fix first'),
      summary: text,
      findings: list({ severity: oneOf('blocker', 'should fix'), path: text, line: { type: 'integer' }, problem: text }),
      notChecked: text,
    },
  },
  qa: {
    model: 'sonnet',
    turns: 100,
    minutes: 15,
    tools: '',
    allowed: browserTools,
    answer: {
      verdict: oneOf('pass', 'fail'),
      summary: text,
      checks: list({ result: oneOf('pass', 'fail'), step: text, happened: text }),
      triedToBreak: text,
      notTested: text,
    },
  },
};

/** Started by an earlier step of the job, without the Claude token (browser.json: it reaches localhost only). */
const browser = { type: 'http', url: 'http://localhost:8931/mcp' };

export function agentArgs(kind) {
  const { model, turns, tools, allowed, answer } = agents[kind];
  const args = [
    '--print',
    '--restricted',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--no-session-persistence',
    '--permission-mode', 'dontAsk',
    '--model', model,
    '--max-turns', String(turns),
    '--tools', tools,
    '--allowedTools', allowed.join(','),
    '--system-prompt-file', join(here, 'prompts', `${kind}.md`),
    '--output-format', 'json',
    '--json-schema', JSON.stringify(object(answer)),
  ];
  if (kind === 'qa') args.push('--mcp-config', JSON.stringify({ mcpServers: { browser } }));
  return args;
}

/** Only what Claude Code needs. The job's other variables, GitHub's tokens among them, stay out. */
export function agentEnv({ PATH, HOME, CLAUDE_CODE_OAUTH_TOKEN }) {
  return {
    PATH,
    HOME,
    CLAUDE_CODE_OAUTH_TOKEN,
    CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  };
}

function fits(schema, value) {
  if (schema.enum) return schema.enum.includes(value);
  if (schema.type === 'array') return Array.isArray(value) && value.every((item) => fits(schema.items, item));
  if (schema.type === 'integer') return Number.isInteger(value);
  if (schema.type === 'string') return typeof value === 'string';
  const isObject = typeof value === 'object' && value !== null;
  return isObject && Object.keys(value).every((key) => key in schema.properties) && schema.required.every((key) => fits(schema.properties[key], value[key]));
}

/** The agent's answer from Claude Code's JSON output. Throws unless it is complete and has the agreed shape. */
export function readAnswer(kind, output) {
  const { is_error: failed, subtype, structured_output: answer } = JSON.parse(output);
  if (failed) throw new Error(`Claude Code stopped: ${subtype}`);
  if (!fits(object(agents[kind].answer), answer)) throw new Error('The answer does not have the agreed shape');
  if (JSON.stringify(answer).length > ANSWER_LIMIT) throw new Error('The answer is too long');
  return answer;
}

function main(kind) {
  const work = process.env.WORK;
  const claude = join(here, 'node_modules/@anthropic-ai/claude-code-linux-x64/claude');
  const { stdout, stderr, error } = spawnSync(claude, agentArgs(kind), {
    cwd: work,
    env: agentEnv(process.env),
    input: readFileSync(join(work, 'prompt.txt')),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: agents[kind].minutes * 60_000,
    killSignal: 'SIGKILL',
  });
  try {
    if (error) throw error;
    const { num_turns: turns, duration_ms: ms, total_cost_usd: cost } = JSON.parse(stdout);
    console.log(`Turns: ${turns}, seconds: ${Math.round(ms / 1000)}, API price: $${cost} (a subscription is not billed this)`);
    setOutputs({ answer: readAnswer(kind, stdout) });
  } catch (problem) {
    console.error(problem.message, stderr.slice(-2000), stdout.slice(-2000));
    process.exitCode = 1;
  }
}

if (import.meta.main) main(process.argv[2]);
