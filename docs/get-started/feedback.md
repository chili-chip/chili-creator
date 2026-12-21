---
title: Send feedback
description: Report a bug or share an idea from inside the creator. It becomes a GitHub issue.
---

# Send feedback

Found a bug or have an idea? Send it from inside the creator. Each message becomes an issue on [GitHub](https://github.com/chili-chip/chili-creator/issues?q=label%3Afeedback), where we track all work on the creator.

![The Send feedback form over the workspace, with Idea picked, a title and a message](../assets/screenshots/feedback.png){ .shot }

## How to send

1. Click **Feedback** in the footer. Or press ++ctrl+k++ and run **Help: Send feedback**.
2. Pick the kind: **Bug**, **Idea** or **Other**.
3. Write a short **Title** and a **Message**. For a bug, say what you did, what happened and what you expected.
4. Click **Send**.

The form then links to your new issue. Follow it there to see replies.

![After sending: a thank-you line with a link to the GitHub issue](../assets/screenshots/feedback-sent.png){ .shot }

## What is sent

| Part | Sent | Notes |
|---|---|---|
| Kind | Yes | Sets the issue labels (see below) |
| Title | Yes | Up to 120 characters |
| Message | Yes | Up to 5000 characters |
| Editor | Yes | For example `bitsy`, `beat` or `rpg` |
| Creator version | Yes | For example `0.19.0` |
| Browser | Yes | The browser's user agent |
| Your name or e-mail | **No** | The issue does not name you |
| Your game | **No** | Attach a `.bitsy` file on GitHub if it helps |

!!! warning "Feedback is public"
    Issues on GitHub are public. Do not write passwords, e-mail addresses or other private details in feedback.

| Kind | Labels on the issue |
|---|---|
| Bug | `feedback`, `bug` |
| Idea | `feedback`, `enhancement` |
| Other | `feedback` |

## Limits

| Limit | Why |
|---|---|
| Signed in to Chili Platform, with a verified e-mail | Keeps out spam |
| 5 messages an hour | Keeps out spam |
| `@name` does not notify anyone | So feedback cannot ping people |

## Not signed in?

The form asks you to sign in. You can also [open an issue on GitHub](https://github.com/chili-chip/chili-creator/issues/new) yourself, with a GitHub account.

## How it works

```mermaid
sequenceDiagram
    participant C as Creator (browser)
    participant P as Chili Platform
    participant G as GitHub
    C->>P: POST /api/feedback/ (kind, title, message, editor, version)
    P->>P: Check sign-in, limits, lengths
    P->>G: Create issue in chili-chip/chili-creator
    G-->>P: Issue number and link
    P-->>C: Issue number and link
```

The GitHub token stays on the platform, never in the browser. The platform side is described in the chili-platform README, under "Creator feedback" ([chili-platform#241](https://github.com/chili-chip/chili-platform/issues/241)).
