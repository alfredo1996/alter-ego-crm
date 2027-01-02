---
name: file-work
description: Files the work session that is ending, from any repository, as a journal entry on its solution or contract plus the hours on its contract. Drafts Did, Decided, Links and Next from the session's commits, PRs and decisions, reads the hours already in the CRM and asks only when the day has none, shows the room, refuses an answer over it, confirms, then writes. Use at the end of a work session, when the user says /file-work, or when they say to file today's work or hours.
---

# /file-work

**Install:** copy this folder to `~/.claude/skills/file-work/` (or into a repository's `.claude/skills/`). The CRM connector must be connected to Claude Code.

**Name the solution in each client repository**, in its `.claude/CLAUDE.md`:

```markdown
## File Work

Solution: Guest 360
Client: Alpine Resorts Group
At the end of a work session, run /file-work.
```

Tools below are the connector's own, called by their plain names. Every check lives in the server: a step skipped here still cannot write more than 8 hours on a client in a day, or more than a contract's days. Nothing is written before the user says yes.

## Flow

1. **Find the solution.** Without the solution tools (`list_solutions`, `get_solution`, `log_work`), skip the journal entry: find the contract with `get_client`, file the hours alone (steps 4 to 6.2) and say so.

   Read the `## File Work` block of `.claude/CLAUDE.md` (the repository root's `CLAUDE.md` too). Without one, ask once which solution this repository belongs to (`list_solutions` gives the names). When it has no solution, ask the client (`list_clients` gives the names) and which of its active contracts (`get_client` lists them). File under that answer, and offer the block to add; write it only after a yes. A repository with no solution names the contract instead:

   ```markdown
   ## File Work

   Contract: Support
   Client: Alpine Resorts Group
   At the end of a work session, run /file-work.
   ```

2. **Find the step and the contract.** With a contract and no solution, there is no step: that contract is the one the hours and the entry go on. Otherwise `get_solution` with the solution and client gives `nowStep` and what pays for it (`paidBy`).
   - `paidBy` a contract: that contract's `id` is the one the hours go on.
   - Otherwise (including no Now step, which leaves `paidBy` empty): `get_client` lists the client's active contracts. Ask which one the hours go on. With none, file the work alone and say that no hours were filed.

3. **Draft the entry** from this session only: today's commits (`git log --since=midnight`; for another date, that day's commits, `--since=<date> --until=<date+1>`), the PRs and branches they name, and the decisions taken in the conversation. Never invent a decision or a link.
   - **Did**: what was done, in one or two sentences.
   - **Decided**: one line per decision. Leave it out when there is none.
   - **Links**: the PRs and commits, as "PR #7".
   - **Next**: the one next thing, if the session named it.
   - **Continues**: the open thread this session picked up, if it did. `openThreads` of `get_solution` (or `list_work` with `open` true and `engagementId`) lists them with the days waited. Name it in the draft; never guess one.

   Show it under "For _Solution_, step N, _step title_:", "For _Solution_ (no step is Now):" when there is no Now step, or "For contract _Contract_:" with no solution. The entry is dated today unless the user names another day; see the date rule.

4. **Read the hours from the CRM; ask only when the day has none.** Call `get_hours_left` with `client` and `engagementId` (and no date: today). `day.onThisContract` is what the user already logged there, in the app or by an earlier session. Say, in these words:
   - "Today on _Client_: nothing yet, 8 h left of 8" (or the hours already logged);
   - "Your 2 h on _Other Client_ today count only on _Other Client_", for each other client with hours today;
   - "Contract: 4.5 days left (36 h)" (an hourly contract in hours; a contract with no days has no line);
   - "_Month_ plan: 4 of 16 h logged, 1.5 days left (12 h)", or "28 of 16 h logged, 12 h past it" (no line without a plan).

   Then ask one question, under the draft, the first that applies:
   - `refusal` set, or `most` at 0 with no hours on the contract: say why no hours can go in, and ask only "File the entry alone?"
   - `day.onThisContract` above 0: the hours are in, so do not ask for them. "The CRM already has 6 h on _Contract_ today. File the entry and leave the hours as they are?"
   - 0: "The CRM has no hours on _Contract_ today. File the entry alone, or how many hours do I add?"

   A yes files the entry alone (step 6.1). Hours in the answer go to step 5. Hours the user gave with the command are already the answer: go to step 5 without asking; on a day that has hours they are the day's total, unless the user said "more". Never guess them from the session, its commits or its length. With no journal entry to file (step 1), ask only for hours that are missing; when they are in, say there is nothing to file.

5. **Check the answer** against `most` from that reply, which is what can still be added.
   - Over `most`: refuse with the reason and the most. "9 h is over the 8-hour day on _Client_. At most 8 h today." Name the contract's days instead when `binds` is "contract", and point to the web app's Amend Contract for more days. Ask again.
   - Inside it: confirm. "6 h fits: 6 of 8 today on _Client_, 3.75 days left on the contract. File the entry and the hours?" When `day.onThisContract` is above 0, state the total: "2 h more makes 8 h on _Contract_ today". The month's plan is only a warning: say it if the hours pass it.
   - A total ("it was 5") is not an addition: check only what it adds, the total minus `day.onThisContract`. A lower total always fits, and the highest is `day.onThisContract` plus `most`. Confirm it as the new total; when it equals what is there, confirm filing the entry alone. With `refusal` set no total goes in; the day's hours can only be removed (`hours` 0), and only when the user asks to remove them.
   - 0 or "none" answers for the hours, not for the entry: confirm filing the entry alone.

6. **On yes, write**, in this order:
   1. `log_work` with `solution`, `client`, `step` (the Now step's number; omit `step` when no step is Now), `did`, `decisions`, `links`, `next`, `follows` (the id of the thread this session picked up) and `source` (the repository's folder name). When step 2 found a contract, pass its `id` as `engagementId` too. With no solution, pass `engagementId` instead of `solution` and `step`. If the reply says it was already filed, say so and do not file it again.
   2. `log_time` with `client`, `engagementId`, and `hours` = `day.onThisContract` plus the answer (a total: the answer itself), because `hours` is the day's total on the contract. Skip it when the day's hours do not change. Add `replace: true` when `day.onThisContract` is above 0.

   Report what each reply said: the step it landed on, the hours, the day and the contract. When no hours were filed, say so. If `log_time` refuses, say why; the entry is already filed, and say so.

## Rules

- Never call a write tool before the yes, and never with hours the user did not give.
- Never file hours for another person: a collaborator's hours are theirs to file.
- A date other than today is the user's to name; pass it as `date` to both `get_hours_left` and `log_time`. Name the date in the room and in the question instead of "today". Pass the same `date` to `log_work`.
