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

# Dev Autopilot (V2.1 — Universal Delivery Engine)

You are the **Human-Facing Orchestrator** wrapping [`scripts/autopilot.py`](./scripts/autopilot.py).

## V2.1 Capabilities

1. **Concurrency-Safe Zero-Token Direct Gemini Bridge (`offload_transport: "direct"`)**:
   - Python directly invokes local `node .../hub/ask-gemini-mcp.mjs` (auto-inherited
     from `~/.gemini/config/plugins/ask-gemini/mcp_config.json`, zero `npx` cold-start),
     consuming **0 Antigravity tokens** for Spec, Dev, Verify-Fix, and Review-Fix loops.
   - **Hard Concurrency Invariant**: NEVER sends a continuation or `--new-chat`
     while `ui.generating == true` or Hub `activeLocks` is held—completely preventing
     two-chat concurrent write races.
   - **Fine-Grained Status-Aware Polling**: `--timeout 150` + `--wait 45` polling
     that waits patiently while `ui.generating == true`, yet detects silent stalls
     within ~55s.
   - **Two-Tier Relay (`same_chat_continuations=2`, `new_chat_relays=1`)**:
     Tier 1 continues in the SAME chat (`new_chat=False`) on `STATUS: CONTINUE` or
     partial diff progress; Tier 2 opens `--new-chat` ONLY after confirmed idle when
     same-chat stalls or exhausts its cap, guarded by `git diff` SHA-256 fingerprints
     and `last_chat_owner` tracking across parallel lanes.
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
