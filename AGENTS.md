# chili-creator: agent instructions

The Bitsy-based web creator used by chili-chip/chili-platform-frontend. See [README.md](README.md).

These rules apply to AI coding agents (Claude Code, Codex, Copilot and others) and to people.

## Test-driven development (required)

Write the tests before the code they test. This applies to every change in behaviour: new features, bug fixes, and refactors (there the tests prove nothing changed).

1. **Red.** Write the tests first: unit tests for the logic, integration tests where the change crosses a boundary (HTTP API, database, payment provider, file format, engine/host interface), and an end-to-end test for a user-visible flow when this repo has an E2E harness. Run them and watch them fail for the reason you expect.
2. **Green.** Write the smallest change that makes them pass.
3. **Refactor.** Clean up with everything green, then run the whole suite before you push.

- A bug fix starts with a test that reproduces the bug.
- When a kind of test is not possible here yet (no harness for that layer, or behaviour that only shows on the console), say so in the PR description and list the manual steps you ran instead.
- Never skip, disable or weaken an existing test to get to green.
- Name the tests you wrote first in the PR description.
- **Code coverage: we aim for 80% of lines.** It is a target, not a gate: a pull request below 80% is not refused. Do not lower coverage without a reason in the PR.
- Coverage is reported on every pull request by the `coverage` job in CI (Vitest with v8; summary page and a notice on the checks). It never blocks the PR. Locally: `npm run test:coverage`.

## Tests in this repo

- **Unit and component:** Vitest with Testing Library, in a `*.test.ts(x)` file next to the code in `app/src`. Run `npm test`.
- **Integration with the platform:** the API client (`app/src/chili-api`) is tested against `app/src/chili-api/fake-platform.ts`, an in-memory copy of the games API (pagination, the 30 game limit, 1.5 MB, 403 and 409 answers) that follows chili-platform's `docs/openapi.yaml` and `src/games/`. Change it when the platform changes. The platform page contract (`app/src/embed`) has unit tests and an end-to-end test.
- **File format and engine:** `.bitsy` fixtures in `app/src/bitsy/fixtures/` (citsy's `tests/data` and the Bitsy editor's built-in games) must round-trip byte for byte; `app/src/player/citsy.test.ts` runs the real `citsy.wasm` in Node.
- **End to end:** Playwright in `e2e/`, against the production build, on desktop and phone sizes. `e2e/fake-platform.ts` stands in for the platform's `/creator` page. Run `npm run test:e2e`. For changes that need the real platform, also test on platform-dev.chilichip.eu and list the steps in the PR.
- **Docs:** a change people can see updates its page in `docs/` (MkDocs, [creator.chilichip.eu](https://creator.chilichip.eu/)) and the screenshots with `npm run docs:screenshots`. Check with `mkdocs build --strict`; see `docs/develop/docs.md`.
- Run `npm run typecheck`, `npm test` and `npm run test:e2e` before you push, and `npm run test:pr-agents` when you change `ci/pr-agents/`; CI runs them all.

## Pull requests

- Fill in the pull request template. The QA agent tests its acceptance criteria.
- After CI passes, a bot comments with an AI review and, for visible changes, an AI test ([how it works](docs/develop/pr-agents.md)). Fix each blocker, or answer why it is wrong, then ask for a new report with a `/review` comment.
- The report is advice. A person approves and merges; an agent never does.
