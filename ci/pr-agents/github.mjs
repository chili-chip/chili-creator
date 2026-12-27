import { appendFileSync } from 'node:fs';

/** Calls the GitHub REST API with the token of the current step. */
export async function github(path, { method = 'GET', body } = {}) {
  const response = await fetch(`https://api.github.com/${path}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      'x-github-api-version': '2022-11-28',
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method} ${path}: HTTP ${response.status}`);
  return response.json();
}

/** The files a pull request changes at one commit. GitHub lists 300 at most. */
export async function changedFiles(repo, base, head) {
  return (await github(`repos/${repo}/compare/${base}...${head}`)).files;
}

/** Sets outputs of the current step. JSON has no raw newline, so a value cannot add an output of its own. */
export function setOutputs(outputs) {
  for (const [name, value] of Object.entries(outputs)) {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    if (/[\r\n]/.test(text)) throw new Error(`Output ${name} has a line break`);
    appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${text}\n`);
  }
}
