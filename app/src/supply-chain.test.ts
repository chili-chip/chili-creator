// npm supply-chain rules of this repository (chili-platform #199).
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('npm supply chain', () => {
  // npm reads the .npmrc next to the package.json, so each one needs its own.
  it.each(['.npmrc', 'ci/npm/.npmrc', 'ci/pr-agents/.npmrc'])('%s skips releases younger than 7 days', (path) => {
    expect(read(path).split('\n')).toContain('min-release-age=7');
  });

  // Every folder with dependencies, each with the 7-day wait. Security updates ignore it.
  it.each(['github-actions /', 'npm /', 'npm /ci/npm', 'npm /ci/pr-agents', 'pip /docs'])('Dependabot waits 7 days: %s', (entry) => {
    const [ecosystem, directory] = entry.split(' ');
    const blocks = read('.github/dependabot.yml').split('- package-ecosystem: ').slice(1);
    const block = blocks.find((b) => b.startsWith(`"${ecosystem}"\n    directory: "${directory}"\n`));
    expect(block).toMatch(/cooldown:\n +default-days: 7\n/);
  });

  it('CI fails on a known high or critical advisory', () => {
    expect(read('.github/workflows/ci.yml')).toMatch(/^ +- run: npm audit --audit-level=high$/m);
  });
});
