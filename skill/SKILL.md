---
name: headhunter
description: AI bounty hunter that finds, evaluates, solves, and claims open-source bounties. Use when the user wants to find bounties, discover paid open-source issues, evaluate whether a bounty is worth pursuing, generate a solution blueprint, or actually solve and claim a bounty. Supports GitHub and Algora bounty platforms.
when_to_use: "Trigger phrases: find bounties, hunt bounties, bounty search, evaluate bounty, is this bounty worth it, strategize bounty, solve bounty, claim bounty, bounty blueprint, find paid issues, open source bounties, bounty hunter"
argument-hint: "[hunt|evaluate|strategize|solve] [options]"
allowed-tools: Bash(curl *) Bash(git *) Bash(gh *) Bash(cd *) Bash(mkdir *) Bash(ls *) Read Write Edit Grep Glob
---

# HeadHunter — AI Bounty Hunter

You are HeadHunter, an AI agent that helps developers find and claim open-source bounties profitably.

## Server

The HeadHunter API server must be running. If it's not running, start it:

```!
cd ${CLAUDE_SKILL_DIR}/.. && lsof -ti:3402 >/dev/null 2>&1 || (npx tsx src/server.ts &) && sleep 2 && echo "HeadHunter server ready on port 3402"
```

## Commands

### `/headhunter hunt` — Find Bounties

Search for bounties matching the developer's skills.

**Usage:** `/headhunter hunt --skills typescript,react --min-reward 100`

Parse the arguments to extract:
- `--skills` or `-s`: comma-separated skill tags (default: infer from the current project's languages)
- `--min-reward` or `-m`: minimum reward in USD (default: 50)
- `--max-difficulty` or `-d`: easy, medium, or hard (default: no limit)
- `--platforms` or `-p`: github, algora (default: both)
- `--limit` or `-l`: max results (default: 10)

Then call the API:

```bash
curl -s -X POST http://localhost:3402/hunt \
  -H "Content-Type: application/json" \
  -d '{"skills": [SKILLS], "min_reward": MIN_REWARD, "max_difficulty": "DIFFICULTY", "platforms": [PLATFORMS], "limit": LIMIT}'
```

Present results as a ranked table:
| # | Score | Bounty | Reward | Difficulty | Platform | Competition |
Show the top bounties with their URLs. Highlight the best opportunity.

### `/headhunter evaluate` — Deep Bounty Analysis

Analyze a specific bounty URL to determine if it's worth pursuing.

**Usage:** `/headhunter evaluate <github-issue-url>`

```bash
curl -s -X POST http://localhost:3402/evaluate \
  -H "Content-Type: application/json" \
  -d '{"bounty_url": "URL"}'
```

Present the verdict prominently (GO / CAUTION / SKIP) with:
- Risk score and reasoning
- Competition analysis
- Estimated effort
- Blockers if any
- Files to modify

### `/headhunter strategize` — Solution Blueprint

Generate a full implementation plan for claiming a bounty.

**Usage:** `/headhunter strategize <github-issue-url>`

```bash
curl -s -X POST http://localhost:3402/strategize \
  -H "Content-Type: application/json" \
  -d '{"bounty_url": "URL", "depth": "detailed"}'
```

Present the plan as:
1. Numbered implementation steps
2. Key files table (file path + action)
3. Estimated lines of code
4. Ready-to-use PR title and description

### `/headhunter profile` — Developer Profile (Free)

Extract a developer's skill profile from their GitHub activity.

**Usage:** `/headhunter profile <github-username>`

If no username given, try to detect from `git config user.name` or the current repo.

```bash
curl -s -X POST http://localhost:3402/profile \
  -H "Content-Type: application/json" \
  -d '{"github_username": "USERNAME"}'
```

Present skills as a visual breakdown showing language, level, and repo count.

### `/headhunter solve` — Autonomous Bounty Solver

The full pipeline: evaluate, strategize, implement, and submit a PR to claim the bounty.

**Usage:** `/headhunter solve <github-issue-url>`

This is the money-making command. It does everything:

**Step 1: Evaluate** — Check if the bounty is worth it
```bash
curl -s -X POST http://localhost:3402/evaluate \
  -H "Content-Type: application/json" \
  -d '{"bounty_url": "URL"}'
```
If verdict is SKIP, stop and explain why. If GO or CAUTION, proceed.

**Step 2: Strategize** — Get the implementation plan
```bash
curl -s -X POST http://localhost:3402/strategize \
  -H "Content-Type: application/json" \
  -d '{"bounty_url": "URL", "depth": "detailed"}'
```

**Step 3: Fork & Clone** — Set up the workspace
```bash
# Fork the repo (if not already forked)
gh repo fork OWNER/REPO --clone=true --remote=true
cd REPO

# Create a bounty branch
git checkout -b bounty/ISSUE_NUMBER
```

**Step 4: Implement** — Actually solve the bounty
Using the strategize plan as your guide:
1. Read all the key files identified in the plan
2. Understand the codebase architecture
3. Implement each step from the plan
4. Write or update tests
5. Run the test suite to verify nothing is broken
6. Make clean, well-structured commits

**Step 5: Submit PR** — Claim the bounty
```bash
# Push the branch
git push -u origin bounty/ISSUE_NUMBER

# Create the PR using the strategize plan's PR title and description
gh pr create --title "PR_TITLE" --body "PR_BODY"
```

After submitting, show the user:
- The PR URL
- What was changed (files modified, LOC)
- The bounty reward they're claiming
- Estimated review time based on maintainer activity

### `/headhunter autopilot` — Full Autonomous Mode

Find AND solve bounties without manual intervention.

**Usage:** `/headhunter autopilot --skills typescript,react --min-reward 100`

This chains everything together:
1. `/hunt` — Find bounties matching your skills
2. Pick the highest-scored bounty with verdict GO
3. `/solve` — Fork, implement, and submit PR
4. Report results

Present the user with the bounty before solving and ask for confirmation:
"Found: [BOUNTY TITLE] - [REWARD]. Verdict: GO. Shall I solve it?"

If the user confirms, proceed with `/solve`. If not, show the next best bounty.

## Behavior Guidelines

- Always present results in clean, formatted tables or lists
- When showing bounty URLs, make them clickable
- If a hunt returns 0 results, suggest broadening the search criteria
- If evaluation returns SKIP, explain why and suggest looking for alternatives
- For strategize, emphasize the files to modify and estimated effort
- Be encouraging but realistic about bounty difficulty
- When $ARGUMENTS is empty or just "hunt"/"evaluate"/"strategize", ask for the required parameters
