# `.autopilot.json` Optional Project Configuration (V3.0 / Schema v3)

Place `.autopilot.json` in any repository root to customize `dev-autopilot`.
If omitted, `scripts/autopilot.py` auto-detects project layout, task source
(BMAD / Markdown checklist / Inline), guidance files, and verify commands.

## V3.0 `Args` & Config Reference

| Key (`Args` / `.autopilot.json`) | Default | Description |
| :--- | :--- | :--- |
| `offload_mode` / `offloadMode` | `"auto"` | `"auto"` = `flash` Supervisor delegates heavy chunks via `ask_gemini` MCP with seamless native fallback; `"always"` = escalate if Gemini bridge offline; `"never"` = pure Antigravity native |
| `models` | `creator/dev/clerk: "flash"`, `reviewer: "pro"` | Per-role Antigravity model routing (`flash` for low-cost supervision & closeout, `pro` for fresh-context adversarial review) |
| `parallel_lanes` / `parallelLanes` | `false` | Enable DAG wave scheduling + isolated `git worktree` parallel lanes + post-merge integration verify |
| `max_parallel` / `maxParallel` | `2` | Max concurrent worktree lanes per wave (only items with disjoint `touch_paths` run together) |
| `adaptive_routing` / `adaptiveRouting` | `true` | Auto-upgrade review to 3-lens parallel `pro` review when diff exceeds file/line thresholds |
| `adaptive_strict_files` / `adaptiveStrictFiles` | `10` | Changed-file threshold to trigger automatic 3-lens review |
| `adaptive_strict_lines` / `adaptiveStrictLines` | `400` | Changed-line threshold to trigger automatic 3-lens review |
| `strict_review` / `strictReview` | `false` | Force 3-lens parallel `pro` review regardless of diff size |
| `task_source` / `taskSource` | `"auto"` | `"auto"`, `"bmad"`, `"markdown"`, `"inline"` |
| `spec_style` / `specStyle` | `"auto"` | `"auto"`, `"bmad"`, `"mini"` (20-line Mini-Spec) |
| `delivery_mode` / `deliveryMode` | `"commit"` | `"commit"`, `"branch-pr"`, `"working-tree"` |
| `max_verify_retries` / `maxVerifyRetries` | `2` | Max fix retries when Python hard verify gate fails |
| `max_fix_rounds` / `maxFixRounds` | `2` | Max independent review → fix rounds before escalating |
| `lessons_enabled` / `lessonsEnabled` | `true` | Read & auto-distill resolved blocking findings into `.autopilot-lessons.md` (max 20) |
| `dashboard` | `true` | Start embedded zero-CDN Chinese Mission Control HTTP server during workflow runs |
| `dashboard_port` / `dashboardPort` | `4399` | Preferred localhost port (falls back to free port if busy) |

## Inline & Markdown DAG Annotation Syntax

In `Args.tasks`:
```json
[
  {"id": "feat-a", "title": "Build parser", "touch_paths": ["src/parser", "tests/parser"]},
  {"id": "feat-b", "title": "Build theme", "touch_paths": ["src/theme", "tests/theme"]},
  {"id": "wire-up", "title": "Integrate", "depends_on": ["feat-a", "feat-b"], "touch_paths": ["src/app"]}
]
```

In `TODO.md` / `ROADMAP.md`:
```markdown
- [ ] **feat-a**: Build parser [paths: src/parser, tests/parser]
- [ ] **feat-b**: Build theme [paths: src/theme, tests/theme]
- [ ] **wire-up**: Integrate parser and theme [depends: feat-a, feat-b] [paths: src/app]
```
