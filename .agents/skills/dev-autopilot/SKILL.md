---
name: dev-autopilot
description: >-
  Universal V2.0 deterministic multi-agent delivery engine (Spec/Mini-Spec ->
  Zero-Token Direct Gemini Dev -> Hard Verify Gate -> Adaptive Fresh-Context
  Adversarial Review <-> Fix -> Auto-Lessons & Delivery) via Antigravity's
  `run_workflow` Python engine. Works on ANY repo (Markdown TODO checklists,
  inline tasks, or BMAD sprint-status), featuring Python zero-token direct
  `ask-gemini-mcp` offloading, DAG dependency waves with isolated `git worktree`
  parallel lanes + Merge Arbiter, adaptive 3-lens review escalation, and a live
  zero-CDN Mission Control dashboard with graceful pause.
---

# Dev Autopilot (V2.2 — Universal Delivery Engine)

You are the **Human-Facing Orchestrator** wrapping [`scripts/autopilot.py`](./scripts/autopilot.py).

## V2.2 Capabilities

1. **Artifact-First 4-Branch Triage + Concurrency-Safe Zero-Token Gemini Bridge (`offload_transport: "direct"`)**:
   - Python directly invokes local `node .../hub/ask-gemini-mcp.mjs --no-nudge`
     (auto-inherited from `~/.gemini/config/plugins/ask-gemini/mcp_config.json`),
     giving `autopilot.py` single-owner control over retries & triage with **0 Antigravity tokens**
     for Spec, Dev, Verify-Fix, and Review-Fix loops.
   - **Verified Send Delivery**: local adapter clears residual input text and
     confirms the prompt left the input box (`generating == true || !sendTok`),
     retrying up to 3 attempts instead of silently leaving text unsent.
   - **4-Branch Deterministic Triage**:
     1. *Branch 1 (Artifact-First)*: `.done.md` is a fast-path hint; if Gemini
        hits its tool-call cap right after writing the Story spec or passing
        Python's `verifyCommand`, advance immediately (`artifact_accepted`).
     2. *Branch 2 (Delivery Failure)*: detects `send_not_confirmed` /
        `idle_never_started` (0 diff) and retries delivery cleanly once without
        opening stray chats or wasting continuation quota.
     3. *Branch 3 (Partial-Work Two-Tier Relay)*: Tier-1 same-chat continuation
        (`same_chat_continuations=2`) with exact verify error tail → Tier-2
        fresh-chat relay (`new_chat_relays=1`), guarded by `git diff` SHA-256
        fingerprints and `last_chat_owner`.
     4. *Branch 4 (Approval & Concurrency Guard)*: immediately alerts on
        `awaitingApproval` popups and strictly refuses concurrent chats while
        `ui.generating == true` or Hub `activeLocks` is held.
   - **Invariant**: Independent Adversarial Reviewers ALWAYS run in fresh Antigravity
     contexts (`model="pro"` or `"inherit"`), never inside Gemini Desktop.
2. **DAG Dependency Waves + Isolated `git worktree` Parallel Lanes (`parallel_lanes: true`)**:
   - Tasks support `depends_on: [...]` and `touch_paths: [...]` (inline JSON or Markdown
     tags `[depends: t-1] [paths: src/a, tests/a]`).
   - Independent tasks with disjoint `touch_paths` run concurrently in isolated git
     worktrees (with automatic `node_modules` linking for instant `pnpm verify`), then
     pass through a **Deterministic Merge & Post-Merge Re-Verify Arbiter**.
3. **Adaptive Review Routing (`adaptive_routing: true`)**:
   - Measures diff size in Python (0 tokens); automatically upgrades large diffs
     (`>= 10 files` or `>= 400 lines`) to 3-lens parallel adversarial review
     (`Blind Hunter`, `Edge Case & Redline Hunter`, `Acceptance Auditor`).
4. **Universal Adapters + Auto-Lessons + Mission Control V2.0**:
   - Task sources: `bmad` (`sprint-status.yaml`) | `markdown` (`TODO.md`/`ROADMAP.md`) | `inline` (`Args.tasks`).
   - Delivery modes: `commit` | `branch-pr` | `working-tree`.
   - Auto-lessons: resolved review blocking patterns distill into `.autopilot-lessons.md` (max 20).
   - Live zero-CDN dashboard (`http://127.0.0.1:4399`) + standalone preview:
     ```bash
     python .agents/skills/dev-autopilot/scripts/dashboard_preview.py 4399
     ```

## Quick Invocation

### 1. Dry-Run Preflight (0 tokens)
```text
run_workflow(
  ScriptPath="<skill-dir>/scripts/autopilot.py",
  Description="Dev Autopilot V2.0 dry-run",
  Args={"stories": "next", "dry_run": true},
  WaitMsBeforeAsync=10000
)
```

### 2. Run Single or DAG-Parallel Batch
```text
run_workflow(
  ScriptPath="<skill-dir>/scripts/autopilot.py",
  Description="Dev Autopilot V2.0: <goal>",
  Args={
    "task_source": "auto",
    "mode": "full",
    "offload_mode": "auto",
    "offload_transport": "direct",
    "parallel_lanes": false,
    "max_parallel": 2,
    "adaptive_routing": true,
    "delivery_mode": "commit",
    "dashboard": true
  }
)
```

### 3. Resume Interrupted Working Tree
Pass `"mode": "review-and-close"` to resume directly from Verify Gate → Independent Review → Closeout & Delivery.
