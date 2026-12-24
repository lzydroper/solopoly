---
name: dev-autopilot
description: >-
  Universal V3.0 high-resilience multi-agent delivery engine (Python Hard
  Skeleton + Cheap Flash Supervisor with Task-Chunked `ask_gemini` MCP & Native
  Fallback -> Hard Verify Gate -> Adaptive Fresh-Context Pro Adversarial Review
  <-> Fix -> Auto-Lessons & Delivery) via Antigravity's `run_workflow` engine.
  Works on ANY repo (Markdown TODO checklists, inline tasks, or BMAD
  sprint-status), with DAG worktree parallel lanes, adaptive 3-lens review, and
  a live zero-CDN Chinese Mission Control dashboard.
---

# Dev Autopilot (V3.0 — High-Resilience Hybrid Delivery Engine)

You are the **Human-Facing Orchestrator** wrapping [`scripts/autopilot.py`](./scripts/autopilot.py).

## V3.0 Core Architecture ("Right Brain, Right Job")

1. **Deterministic Python Hard Skeleton (0 LLM tokens)**:
   - **Task Source Adapters**: BMAD (`sprint-status.yaml`), Markdown (`TODO.md`/`ROADMAP.md`), or Inline (`Args.tasks`).
   - **DAG Wave Scheduler + Isolated `git worktree` Parallel Lanes**: Independent tasks with disjoint `touch_paths` run concurrently in sibling `.autopilot-worktrees/` (with automatic `node_modules` linking), followed by deterministic `git merge --no-ff` + post-merge integration re-verify.
   - **Objective Hard Verify Gate + Zero-Diff Guard**: Python runs `verifyCommand` (`pnpm verify`, `pytest`, `cargo test`, etc.) and refuses to pass 0-diff or failing builds.
   - **Budget Circuit Breaker & Live Mission Control**: `with_budget` guardrails + zero-CDN Chinese dashboard (`http://127.0.0.1:4399`) with graceful pause.
2. **Cheap `flash` Supervisor Agent (`creator`, `dev`, `clerk` default to `"flash"`)**:
   - **Task-Chunked `ask_gemini` MCP Offload**: Splits large multi-task stories into small self-contained chunks (1–2 tasks / 3–6 file edits) before calling `ask_gemini` MCP, avoiding Gemini Desktop's per-turn tool-call exhaustion.
   - **Semantic Diff Verification & Seamless Native Takeover**: Inspects actual `git diff` and Story acceptance criteria after each `ask_gemini` call—accepting completed work even if `.done.md` was missed, and smoothly finishing minor gaps or falling back natively on any GUI hiccup.
   - **Smart Fix Routing**: Applies small surgical verify/review fixes directly with `flash` (fast, deterministic), reserving `ask_gemini` for heavy multi-file work.
3. **Fresh-Context Independent Adversarial Reviewer (`reviewer` defaults to `"pro"`)**:
   - Strictly isolated in fresh Antigravity `pro` context(s); NEVER delegates review to Gemini Desktop.
   - **Adaptive Routing (`adaptive_routing: true`)**: Single `pro` audit for small diffs; automatic upgrade to 3-lens parallel `pro` (`Blind Hunter`, `Edge Case & Redline Hunter`, `Acceptance Auditor`) when diff reaches `>= 10 files` or `>= 400 lines`.
4. **Auto-Lessons & Flexible Delivery**:
   - Distills resolved blocking review findings into `.autopilot-lessons.md` (max 20 bullets) and injects them into future runs.
   - Supports `delivery_mode`: `commit` | `branch-pr` | `working-tree`.
   - Standalone dashboard viewer anytime:
     ```bash
     python .agents/skills/dev-autopilot/scripts/dashboard_preview.py 4399
     ```

## Quick Invocation

### 1. Dry-Run Preflight (0 tokens)
```text
run_workflow(
  ScriptPath="<skill-dir>/scripts/autopilot.py",
  Description="Dev Autopilot V3.0 dry-run",
  Args={"stories": "next", "dry_run": true},
  WaitMsBeforeAsync=10000
)
```

### 2. Run Single or DAG-Parallel Batch
```text
run_workflow(
  ScriptPath="<skill-dir>/scripts/autopilot.py",
  Description="Dev Autopilot V3.0: <goal>",
  Args={
    "task_source": "auto",
    "mode": "full",
    "offload_mode": "auto",
    "parallel_lanes": false,
    "max_parallel": 2,
    "adaptive_routing": true,
    "delivery_mode": "commit",
    "dashboard": true
  }
)
```

### 3. Resume Interrupted Working Tree
Pass `"mode": "review-and-close"` to resume directly from Verify Gate → Independent Pro Review → Closeout & Delivery.
