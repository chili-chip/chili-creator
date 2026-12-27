// Supply-chain rules for the CI workflows and Dependabot (chili-platform #198, #199).
// They read the files in .github/, like a lint: nothing here runs a workflow.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '../../..');
const workflowsDir = join(root, '.github/workflows');
const workflows = readdirSync(workflowsDir)
  .filter((name) => /\.ya?ml$/.test(name))
  .map((name) => ({ name, text: readFileSync(join(workflowsDir, name), 'utf8') }));
const dependabot = readFileSync(join(root, '.github/dependabot.yml'), 'utf8');

function usesLines(text: string): string[] {
  return text
    .split('\n')
    .filter((line) => /^\s*(-\s*)?uses:\s*/.test(line))
    .filter((line) => !/uses:\s*\.\//.test(line));
}

describe('CI supply chain', () => {
  it.each(workflows)('$name pins every action to a commit SHA with its version', ({ text }) => {
    // A tag such as @v4 can be moved to other code; a 40-character SHA cannot.
    for (const line of usesLines(text)) {
      expect(line).toMatch(/@[0-9a-f]{40} # v?\d+(\.\d+)*$/);
    }
  });

  it.each(workflows)('$name gives its token read access by default', ({ text }) => {
    expect(text).toMatch(/^permissions:\n {2}contents: read$/m);
  });

  it.each(workflows)('$name never installs a package outside the lockfile', ({ text }) => {
    const code = text.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
    expect(code).not.toMatch(/\bnpx\s+(--yes|-y)\b/);
  });

  it('wrangler-action uses an exact wrangler version', () => {
    for (const { text } of workflows.filter((w) => w.text.includes('wrangler-action'))) {
      expect(text).toMatch(/wranglerVersion: "\d+\.\d+\.\d+"/);
    }
  });

  it('checks npm registry signatures after installing', () => {
    const ci = workflows.find((w) => w.name === 'ci.yml')!.text;
    expect(ci).toContain('npm audit signatures');
  });

  it('Dependabot updates npm and actions on main, 7 days after a release', () => {
    expect(dependabot).toMatch(/package-ecosystem: "npm"/);
    expect(dependabot).toMatch(/package-ecosystem: "github-actions"/);
    // Work lands on main; the old dev branch has not moved since 2026-10-11.
    expect(dependabot).not.toMatch(/target-branch:/);
    const blocks = dependabot.split(/\n(?= {2}- package-ecosystem:)/).slice(1);
    for (const block of blocks) {
      expect(block).toMatch(/cooldown:\n {6}default-days: 7/);
    }
  });

  it.each(workflows.filter((w) => w.text.includes('actions/setup-node@')))(
    '$name runs npm 12 from the ci/npm lockfile in every Node job',
    ({ text }) => {
      // Dependabot cannot see a version in a workflow variable; it updates a lockfile.
      expect(text).not.toContain('NPM_VERSION');
      const nodes = (text.match(/uses: actions\/setup-node@/g) ?? []).length;
      expect((text.match(/npm ci --prefix ci\/npm --ignore-scripts/g) ?? []).length).toBe(nodes);
      expect((text.match(/\/ci\/npm\/node_modules\/\.bin" >> "\$GITHUB_PATH"/g) ?? []).length).toBe(nodes);
    },
  );

  it('locks an exact npm 12 with its hash, and Dependabot updates it', () => {
    const folder = join(root, 'ci/npm');
    const pkg = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    const version: string = pkg.dependencies.npm;
    expect(version).toMatch(/^12\.\d+\.\d+$/);
    const lock = JSON.parse(readFileSync(join(folder, 'package-lock.json'), 'utf8'));
    expect(lock.packages['node_modules/npm'].version).toBe(version);
    expect(lock.packages['node_modules/npm'].integrity).toMatch(/^sha512-/);
    expect(dependabot).toMatch(/package-ecosystem: "npm"\n {4}directory: "\/ci\/npm"/);
  });

  it('points no Dependabot entry but github-actions under .github/', () => {
    // Dependabot gets the scope for changes under .github/ only for Actions; for npm
    // its pull request fails with 400 "invalid or unauthorized changes"
    // (dependabot-core #15237), as the npm 12.2.3 bump did on 2026-11-29.
    for (const block of dependabot.split(/\n\s*- package-ecosystem: /).slice(1)) {
      if (block.startsWith('"github-actions"')) continue;
      expect(block).not.toMatch(/"\/\.github(\/|")/);
    }
  });
});

describe('CI lint advice (chili-platform #101)', () => {
  const ci = workflows.find((w) => w.name === 'ci.yml')!.text;
  const step = ci.slice(ci.indexOf('- name: Lint the changed files')).split(/\n {6}- /)[0]!;

  it('runs oxlint on the files a pull request changes and never blocks', () => {
    expect(step).toContain("if: github.event_name == 'pull_request'");
    expect(step).toContain('continue-on-error: true');
    expect(step).toContain('git diff --name-only -z --diff-filter=d HEAD^1 HEAD');
    expect(step).toContain('npx oxlint --format=github');
  });

  it('has the commit to compare with', () => {
    const check = ci.slice(ci.indexOf('\n  check:'), ci.indexOf('\n  coverage:'));
    expect(check).toContain('fetch-depth: 2');
    expect(check).toContain(step);
  });

  it('only warns: no rule in .oxlintrc.json is an error', () => {
    const config = JSON.parse(readFileSync(join(root, '.oxlintrc.json'), 'utf8'));
    const levels = [...Object.values(config.categories), ...Object.values(config.rules)];
    expect(new Set(levels)).toEqual(new Set(['warn', 'off']));
  });
});
