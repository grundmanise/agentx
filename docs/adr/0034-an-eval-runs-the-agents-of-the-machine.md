---
status: accepted
date: 2027-01-02
---

# An eval runs the agents of the machine

Whether a skill makes an agent's answers better is a guess until the same prompt is answered with and without it.

## Decision

- An **eval** starts the command line tools of the agents on the machine, with the accounts they are signed in to. agentx holds no API key and calls no model itself. Claude Code and Codex come first.
- Both sides get the same prompt, model, effort and copy of a folder. The skill is the one difference, and the agent decides itself whether to use it.
- The same agent grades the answers on **checks** that pass or fail, blind to the side each answer is from. The user writes the checks, or the agent does, from the prompt alone.
- The result is numbers: a score for each side, the difference and a confidence. No word stands for a verdict.
- Evals are kept on the machine, one file each, and are published nowhere.

## Why

The agents are there, signed in and paid for, and they are what the skill is for. A model called over an API is another harness, which finds and loads skills in another way.

Checks that pass or fail can be read and argued with one by one, which a mark out of ten cannot. Checks written with the skill in view would favour the side that has it.

With few runs a difference is easily luck, so the confidence counts a run as one trial, whatever the number of its checks.

## Considered and rejected

The open source eval tools: each needs Python or Node on the machine, and agentx is one binary.

`claude plugin eval`: it runs Claude Code alone.

A worktree of the user's repository for each run: a commit or a branch of a run would land in that repository.

## Consequences

An eval spends the user's own limits: two runs and one grading for every run a side. An agent grades its own work, which the checks and the evidence of each grade make visible. The flags that leave the user's setup out are each agent's own, and may change with its versions.
