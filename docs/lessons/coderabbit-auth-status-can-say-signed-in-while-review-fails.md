---
title: '`coderabbit auth status` can say signed in while `coderabbit review` fails with an authentication error; the owner runs `coderabbit auth login`'
areas: ['process']
topics: ['coderabbit', 'cli', 'authentication']
---

# `coderabbit auth status` can say signed in while `coderabbit review` fails with an authentication error; the owner runs `coderabbit auth login`

**In short**: `coderabbit auth status` and `coderabbit doctor` read a local credential cache. With CLI `0.7.6` both reported a signed-in account (and `doctor` passed 9 of 9) while `coderabbit review --committed --base origin/main --agent` ended in "Your CodeRabbit session or Git provider access could not be authenticated".

**Context**: 2026-12-04, writing spec section 9 of the software factory. `coderabbit usage` also failed.

**Problem**: An agent that trusts `auth status` starts a review, gets a non-recoverable error after about two seconds and may be tempted to log in itself or pass a token.

**Rule**:

- Before a local review, run `coderabbit usage`: it reaches the service, so it fails when the session is dead.
- On an authentication error, skip the step and tell the owner to run `coderabbit auth login` in a terminal. An agent never logs in for the owner and never passes a token on a command line or writes one to a file.
- The local review stays optional (ADR-55); `gato-code-review` is the required one.

**Applies to**: `.agents/skills/gato-code-review/SKILL.md`, `.agents/skills/gato-ship/SKILL.md`.
