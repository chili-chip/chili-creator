// npm supply-chain rules of this repository (chili-platform #199).
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('npm supply chain', () => {
  // npm reads the .npmrc next to the package.json, so each one needs its own.
  it.each(['.npmrc', 'ci/npm/.npmrc'])('%s skips releases younger than 7 days', (path) => {
    expect(read(path).split('\n')).toContain('min-release-age=7');
  });

  it('CI fails on a known high or critical advisory', () => {
    expect(read('.github/workflows/ci.yml')).toMatch(/^ +- run: npm audit --audit-level=high$/m);
  });
});
