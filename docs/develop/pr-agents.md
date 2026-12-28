---
title: Pull request agents
description: The AI reviewer and tester that comment on pull requests, what they can and cannot do, and how to set them up.
---

# Pull request agents

When CI passes on a pull request, two AI agents look at it and a GitHub App posts one comment:

- **Review** reads the code, tests and docs.
- **QA** uses the built creator in a browser. It runs only when something visible in the creator changed.

They give advice. They cannot approve, merge or push, and a person makes the decision.

## When they run

| Pull request | Runs |
|---|---|
| New, or a draft marked ready | Once by itself, after the first green CI |
| Later commits | When someone with write access comments `/review` |
| CI is red | Not at all, so nothing is spent on it |
| Dependabot | Only on `/review`, for example for a major version |
| From a fork | Never |

`/review` needs a green CI on the newest commit. The built creator is kept for 7 days; after that, run CI again first.

## Limits

The text and code of a pull request can try to give an agent orders, so no job has more than it needs. The workflow is `.github/workflows/pr-agents.yml`. It always runs from `main`, so a pull request cannot change it.

| Job | Can | Cannot |
|---|---|---|
| `gate` | Read the pull request and the CI result | See any secret |
| `review` | Read the files of the pull request | Run commands, use the network, comment. It has the Claude token but not the App's key |
| `qa` | Use a browser that reaches only the creator on `localhost` | Read files, run commands, open other sites, comment. Same token as `review` |
| `comment` | Write on pull requests, as the App | Run an agent or anything from the pull request |

Agent text loses its links, mentions and formatting before it is posted. A report with something that looks like a secret is not posted.

These limits do not make the agents right. They can miss a bug, or be talked into a kind verdict by the pull request.

## Set up

1. Register a GitHub App in the organisation with one permission, **Pull requests: read and write**, and no webhook. Generate its private key, because GitHub asks for one before the App can be installed. Then install it on this repository only.
2. Create two environments, and allow only the branch `main` to use them:

    | Environment | Holds |
    |---|---|
    | `pr-agents-claude` | Secret `CLAUDE_CODE_OAUTH_TOKEN`, from `claude setup-token`. It is valid for a year and uses that person's Claude plan |
    | `pr-agents-comment` | Secret `PR_AGENTS_APP_KEY` (the App's private key) and variable `PR_AGENTS_APP_CLIENT_ID` |

3. Set the repository variable `PR_AGENTS_ENABLED` to `true`. Any other value turns the agents off.

## Change them

The code is in `ci/pr-agents/`: the prompts in `prompts/`, the tools and limits of each agent in `agent.mjs`, who gets a review in `gate.mjs`, the comment in `report.mjs`. Run its tests with `npm run test:pr-agents`. A change works only once it is on `main`.
