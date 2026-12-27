# OlivePace instructions for coding agents

This repository is for an installable, account-based productivity app. Keep all work separate from Masareef.

## Start small

1. Read this file, [Progress](PROGRESS.md) and only the current item in [Roadmap](ROADMAP.md).
2. Open the relevant sections below. Avoid loading every document or replaying planning discussions.
3. Inspect the actual files and current changes. Preserve user work. If a scaffolder needs an empty folder, generate in a temporary sibling and merge only new project files. Continue across authorized milestones when independent work remains. Keep unresolved acceptance checks open.

| Question | Source |
| --- | --- |
| What should happen? | [Product requirements](PRD.md) |
| What should it look and feel like? | [Interface guide](DESIGN.md) |
| How does it work? | [Engineering decisions](ARCHITECTURE.md) |
| Who owns data and what must hold true? | [Database blueprint](DATABASE.md) |

## Working rules

- Follow newer owner instructions. Update the affected decision in its source document when a requirement changes.
- Build the smallest complete change. Add dependencies, schema and configuration only as needed. Preserve the agreed stack unless there is a concrete incompatibility.
- Support English, Egyptian Arabic, keyboard access, phones and desktop. Never impose a strict timer, penalize a pause or require AI.
- Keep credentials, auth tokens and real user data out of source, prompts, screenshots and logs. Use placeholders and synthetic fixtures. Do not enable billing.
- Use the repository's npm scripts. Target changed behavior with Vitest, TypeScript and lint. Use only reusable local Python Selenium scripts with headless Chrome or Edge for browser testing. Do not use Playwright in any form. Retain historical tests without running them. If Selenium is unavailable, record pending checks and continue implementation.
- Report concise PASS/FAIL results or unrun checks and relevant errors only. Avoid DOM dumps, verbose logs and screenshots except to diagnose a specific visual issue. Reserve comprehensive regression, accessibility and responsive review for major milestones and release. Do not repeatedly test unchanged behavior.
- Keep sample data isolated in the development-only preview. Never bypass production authentication or deploy publicly without authorization.
- Preserve unresolved blockers. Batch roadmap and progress updates at handoff. Keep history in version control.
- Summarize the change, test evidence and next item. Never claim a deployment or remote change without checking it.
