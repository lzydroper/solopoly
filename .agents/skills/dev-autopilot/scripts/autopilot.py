"""Universal Multi-Agent Delivery Autopilot (V2.2) for Antigravity `run_workflow`.

Workspace-agnostic & framework-agnostic delivery engine:
- V2.2 Artifact-First 4-Branch Triage State Machine:
  * Single-owner retry control: invokes `ask-gemini-mcp --no-nudge` and reads
    structured diagnostics (`delivered`, `sawGenerating`, `stillGenerating`,
    `awaitingApproval`, `stage`).
  * Branch 1 (Artifact-First Acceptance): `.done.md` is a fast-path hint, NOT
    the sole source of truth—if Gemini hits tool-call cap right after writing
    the target Story spec or passing Python's hard verify gate, advance immediately.
  * Branch 2 (Delivery Failure Recovery): detects `send_not_confirmed` or
    `idle_never_started` (0 diff) and retries delivery cleanly once without
    burning continuation quota or spawning stray chats.
  * Branch 3 (Partial-Work Two-Tier Relay): confirmed-idle Tier-1 same-chat
    continuation (with exact verify error tail) -> Tier-2 fresh-chat relay,
    guarded by `git diff` SHA-256 fingerprints and `last_chat_owner`.
  * Branch 4 (Approval / Busy Safety Guard): immediately surfaces `awaitingApproval`
    prompts and strictly refuses concurrent chats while `ui.generating` or Hub
    `activeLocks` is active.
- V2.0 Direct Zero-Token Gemini Bridge + DAG Worktree Parallel Lanes + Merge Arbiter
  + Adaptive 3-Lens Review Routing + Chinese Zero-CDN Mission Control Dashboard.
"""

import asyncio
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import urllib.request
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread


# ---------------------------------------------------------------------------
# Helpers: Shell, Slug, Config & Multi-Language Auto-Detection (0 LLM tokens)
# ---------------------------------------------------------------------------

def run_shell(cmd, cwd, timeout=600, env=None):
    """Run a shell command cleanly with UTF-8 safe decoding on Windows/Unix."""
    started = time.time()
    try:
        proc = subprocess.run(
            cmd,
            cwd=str(cwd),
            shell=True,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            env=env,
        )
        return {
            "returncode": proc.returncode,
            "stdout": proc.stdout or "",
            "stderr": proc.stderr or "",
            "elapsed_sec": round(time.time() - started, 2),
            "timed_out": False,
        }
    except subprocess.TimeoutExpired as exc:
        return {
            "returncode": -1,
            "stdout": (exc.stdout or "") if isinstance(exc.stdout, str) else "",
            "stderr": f"Command timed out after {timeout}s",
            "elapsed_sec": round(time.time() - started, 2),
            "timed_out": True,
        }


def run_argv(argv, cwd, timeout=200, env=None):
    """Run an argv list without shell quoting issues."""
    started = time.time()
    try:
        proc = subprocess.run(
            argv,
            cwd=str(cwd),
            shell=False,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            env=env,
        )
        return {
            "returncode": proc.returncode,
            "stdout": proc.stdout or "",
            "stderr": proc.stderr or "",
            "elapsed_sec": round(time.time() - started, 2),
            "timed_out": False,
        }
    except subprocess.TimeoutExpired as exc:
        return {
            "returncode": -1,
            "stdout": (exc.stdout or "") if isinstance(exc.stdout, str) else "",
            "stderr": f"Command timed out after {timeout}s",
            "elapsed_sec": round(time.time() - started, 2),
            "timed_out": True,
        }


def tail_text(text, max_chars=4500):
    if not text:
        return ""
    if len(text) <= max_chars:
        return text
    return "...(truncated)...\n" + text[-max_chars:]


def slugify(text):
    s = re.sub(r"[^a-zA-Z0-9._-]+", "-", str(text or "project")).strip("-").lower()
    return s[:48] or "project"


def extract_json_payload(raw_text):
    if not raw_text:
        return None
    start = raw_text.find("{")
    end = raw_text.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return None
    try:
        return json.loads(raw_text[start : end + 1])
    except Exception:
        return None


def parse_receipt_signal(receipt_text):
    """Parse STATUS: COMPLETE | CONTINUE | ESCALATE: <reason> from receipt header."""
    if not receipt_text:
        return ("NONE", "")
    lines = [ln.strip() for ln in str(receipt_text).splitlines() if ln.strip()][:8]
    for ln in lines:
        cleaned = re.sub(r"^[#>*`\-\s]+", "", ln).strip()
        m = re.match(r"^STATUS\s*[:：]\s*(COMPLETE|CONTINUE|ESCALATE)(?:\s*[:：\-—]\s*(.*))?$", cleaned, flags=re.I)
        if m:
            return (m.group(1).upper(), (m.group(2) or "").strip())
        em = re.match(r"^ESCALATE\s*[:：]\s*(.+)$", cleaned, flags=re.I)
        if em:
            return ("ESCALATE", em.group(1).strip())
    return ("NONE", "")


def compute_worktree_fingerprint(work_dir, baseline_commit):
    """Zero-token SHA-256 fingerprint of tracked diff + untracked files to detect progress."""
    h = hashlib.sha256()
    st = run_shell("git status --porcelain", work_dir, timeout=20)["stdout"]
    h.update(st.encode("utf-8", errors="replace"))
    diff_cmd = f"git diff {baseline_commit}" if baseline_commit else "git diff"
    df = run_shell(diff_cmd, work_dir, timeout=30)["stdout"]
    h.update(df.encode("utf-8", errors="replace"))
    untracked = run_shell("git ls-files --others --exclude-standard", work_dir, timeout=20)["stdout"]
    for rel in sorted(u.strip() for u in untracked.splitlines() if u.strip()):
        p = Path(work_dir) / rel
        if p.exists() and p.is_file():
            try:
                stat = p.stat()
                h.update(f"{rel}:{stat.st_size}:{int(stat.st_mtime_ns)}\n".encode("utf-8"))
            except Exception:
                h.update(rel.encode("utf-8"))
    return h.hexdigest()


def detect_verify_command(root):
    pkg = root / "package.json"
    if pkg.exists():
        try:
            data = json.loads(pkg.read_text(encoding="utf-8"))
            scripts = data.get("scripts", {}) or {}
            pm = "pnpm" if (root / "pnpm-lock.yaml").exists() else (
                "yarn" if (root / "yarn.lock").exists() else "npm"
            )
            run_prefix = f"{pm} run " if pm == "npm" else f"{pm} "
            if "verify" in scripts:
                return f"{run_prefix}verify"
            parts = []
            if "typecheck" in scripts:
                parts.append(f"{run_prefix}typecheck")
            if "test" in scripts:
                parts.append(f"{run_prefix}test")
            if "build" in scripts:
                parts.append(f"{run_prefix}build")
            if parts:
                return " && ".join(parts)
        except Exception:
            pass
    if (root / "pyproject.toml").exists() or (root / "pytest.ini").exists():
        return "pytest"
    if (root / "Cargo.toml").exists():
        return "cargo test"
    if (root / "go.mod").exists():
        return "go test ./..."
    return ""


def detect_workflow_type(root):
    if (root / "_bmad" / "gds").exists():
        return "bmad-gds"
    if (root / "_bmad").exists() or (root / "_bmad-output").exists():
        return "bmad-core"
    return "generic"


def discover_context_files(root, cfg):
    candidates = [
        cfg["paths"].get("projectContext"),
        "AGENTS.md",
        "CLAUDE.md",
        "GEMINI.md",
        "CONTRIBUTING.md",
        "README.md",
    ]
    found, seen = [], set()
    for rel in candidates:
        if not rel:
            continue
        p = root / rel
        if p.exists() and p.is_file():
            norm = str(p.relative_to(root)).replace("\\", "/")
            if norm not in seen:
                seen.add(norm)
                found.append(norm)
    return found


def load_lessons(root, cfg):
    rel = cfg["paths"].get("lessonsFile") or ".autopilot-lessons.md"
    p = root / rel
    if not p.exists() or not p.is_file():
        return []
    lines = []
    for raw in p.read_text(encoding="utf-8", errors="replace").splitlines():
        s = raw.strip()
        if s.startswith(("- ", "* ")):
            lines.append(s)
    return lines[-20:]


def deep_merge(base, override):
    out = dict(base)
    for k, v in (override or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = deep_merge(out[k], v)
        elif v is not None:
            out[k] = v
    return out


def load_config(root, runtime_args):
    wf_type = detect_workflow_type(root)
    base = {
        "schemaVersion": 2,
        "projectName": root.name,
        "workflowType": wf_type,
        "verifyCommand": detect_verify_command(root),
        "paths": {
            "sprintStatus": "_bmad-output/implementation-artifacts/sprint-status.yaml",
            "storiesDir": "_bmad-output/implementation-artifacts",
            "deferredWork": "_bmad-output/implementation-artifacts/deferred-work.md",
            "projectContext": "_bmad-output/project-context.md",
            "planningDir": "_bmad-output/planning-artifacts",
            "markdownTasks": "",
            "lessonsFile": ".autopilot-lessons.md",
        },
        "defaults": {
            "mode": "full",
            "taskSource": "auto",
            "specStyle": "auto",
            "deliveryMode": "commit",
            "offloadMode": "auto",
            "offloadTransport": "direct",
            "sameChatContinuations": 2,
            "newChatRelays": 1,
            "geminiTimeoutSec": 150,
            "geminiPollWaitSec": 45,
            "geminiMaxPolls": 10,
            "strictReview": False,
            "adaptiveRouting": True,
            "adaptiveStrictFiles": 10,
            "adaptiveStrictLines": 400,
            "parallelLanes": False,
            "maxParallel": 2,
            "maxFixRounds": 2,
            "maxVerifyRetries": 2,
            "autoCommit": True,
            "lessonsEnabled": True,
            "dashboard": True,
            "dashboardPort": 4399,
            "models": {
                "creator": "inherit",
                "dev": "inherit",
                "reviewer": "pro",
                "clerk": "flash",
            },
            "budget": {
                "maxSeconds": 2700,
                "maxAgents": 16,
                "maxTokens": None,
            },
        },
        "escalationRules": [
            "Modifying core product/GDD rules or dropping acceptance criteria",
            "Adding a new third-party runtime dependency",
            "Major subjective UI/visual trade-offs not decided in design docs",
            "Same blocking review finding failing after maxFixRounds",
        ],
    }

    cfg_path = root / ".autopilot.json"
    if cfg_path.exists():
        file_cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
        base = deep_merge(base, file_cfg)

    d = base["defaults"]
    arg_map = {
        "mode": "mode",
        "task_source": "taskSource",
        "spec_style": "specStyle",
        "delivery_mode": "deliveryMode",
        "offload_mode": "offloadMode",
        "offload_transport": "offloadTransport",
        "same_chat_continuations": "sameChatContinuations",
        "new_chat_relays": "newChatRelays",
        "gemini_timeout_sec": "geminiTimeoutSec",
        "gemini_poll_wait_sec": "geminiPollWaitSec",
        "gemini_max_polls": "geminiMaxPolls",
        "strict_review": "strictReview",
        "adaptive_routing": "adaptiveRouting",
        "adaptive_strict_files": "adaptiveStrictFiles",
        "adaptive_strict_lines": "adaptiveStrictLines",
        "parallel_lanes": "parallelLanes",
        "max_parallel": "maxParallel",
        "max_fix_rounds": "maxFixRounds",
        "max_verify_retries": "maxVerifyRetries",
        "lessons_enabled": "lessonsEnabled",
        "dashboard": "dashboard",
        "dashboard_port": "dashboardPort",
    }
    for ak, dk in arg_map.items():
        if ak in runtime_args:
            d[dk] = runtime_args[ak]

    if "auto_commit" in runtime_args:
        d["autoCommit"] = bool(runtime_args["auto_commit"])
        if not d["autoCommit"] and "delivery_mode" not in runtime_args:
            d["deliveryMode"] = "working-tree"
    if "markdown_file" in runtime_args:
        base["paths"]["markdownTasks"] = str(runtime_args["markdown_file"])
    if "verify_command" in runtime_args:
        base["verifyCommand"] = runtime_args["verify_command"]
    if isinstance(runtime_args.get("verify_commands"), list):
        cmds = [str(c).strip() for c in runtime_args["verify_commands"] if str(c).strip()]
        base["verifyCommand"] = " && ".join(cmds)
    if isinstance(runtime_args.get("models"), dict):
        d["models"] = deep_merge(d["models"], runtime_args["models"])
    if "max_seconds" in runtime_args:
        d["budget"]["maxSeconds"] = runtime_args["max_seconds"]
    if "max_agents" in runtime_args:
        d["budget"]["maxAgents"] = runtime_args["max_agents"]
    if "max_tokens" in runtime_args:
        d["budget"]["maxTokens"] = runtime_args["max_tokens"]

    return base


# ---------------------------------------------------------------------------
# V2.1 Concurrency-Safe Zero-Token Direct Gemini Bridge (Two-Tier Relay)
# ---------------------------------------------------------------------------

class DirectGeminiBridge:
    """Invokes `ask-gemini-mcp` CLI directly from Python (0 Antigravity tokens).

    V2.1 Safety & Speed Upgrades:
    - Inherits zero-cold-start `node .../hub/ask-gemini-mcp.mjs` and env from
      `~/.gemini/config/plugins/ask-gemini/mcp_config.json`.
    - Enforces hard concurrency invariant: NEVER sends a same-chat continuation
      or `--new-chat` while `ui.generating == true` or `hub.activeLocks` is held.
    - Uses fine-grained `--wait 45` status-aware polling (waits patiently while
      generating; breaks out in ~55s if Gemini silently stops without receipt).
    - Tracks `last_chat_owner` so parallel lanes never collide on same-chat turns.
    """

    def __init__(self, root, cfg):
        self.root = root
        self.cfg = cfg
        self.lock = asyncio.Lock()
        self.last_chat_owner = None
        self.base_cmd, self.env = self._discover_cli()
        self.hub_url = self.env.get("GEMINI_HUB_URL", "http://127.0.0.1:28790").rstrip("/")

    def _discover_cli(self):
        env = dict(os.environ)
        env.setdefault("GEMINI_HUB_URL", "http://127.0.0.1:28790")
        cmd = "npx"
        args = ["-y", "--package=gemini-local-master-hub@^2.11.2", "ask-gemini-mcp"]

        cfg_path = Path.home() / ".gemini" / "config" / "plugins" / "ask-gemini" / "mcp_config.json"
        if cfg_path.exists():
            try:
                data = json.loads(cfg_path.read_text(encoding="utf-8"))
                srv = (data.get("mcpServers") or {}).get("bridge") or {}
                if srv.get("command"):
                    cmd = srv["command"]
                if isinstance(srv.get("args"), list) and srv["args"]:
                    args = list(srv["args"])
                for k, v in (srv.get("env") or {}).items():
                    env[str(k)] = str(v)
            except Exception:
                pass

        resolved = shutil.which(cmd) or (shutil.which(cmd + ".cmd") if os.name == "nt" else None) or cmd
        return [resolved] + args, env

    def _fetch_hub_health_sync(self):
        try:
            with urllib.request.urlopen(f"{self.hub_url}/health", timeout=4) as resp:
                return json.loads(resp.read().decode("utf-8", errors="replace"))
        except Exception as exc:
            return {"ok": False, "error": str(exc), "activeLocks": {}}

    async def status(self):
        res = await asyncio.to_thread(
            run_argv,
            self.base_cmd + ["--status"],
            self.root,
            45,
            self.env,
        )
        parsed = extract_json_payload(res["stdout"]) or extract_json_payload(res["stderr"]) or {}
        if not parsed:
            return {"ok": False, "error": tail_text(res["stdout"] + "\n" + res["stderr"], 600)}
        return parsed

    async def check_idle_safe(self):
        """Return (is_idle, details) checking BOTH ui.generating and Hub activeLocks."""
        st, health = await asyncio.gather(self.status(), asyncio.to_thread(self._fetch_hub_health_sync))
        ui = st.get("ui") or {}
        generating = bool(ui.get("generating"))
        active_locks = health.get("activeLocks") or {}
        has_locks = isinstance(active_locks, dict) and len(active_locks) > 0
        is_idle = (not generating) and (not has_locks)
        return is_idle, {
            "generating": generating,
            "activeLocks": active_locks,
            "bridge_ok": bool(st.get("ok")),
            "ui": ui,
        }

    async def _single_ask_unlocked(
        self,
        task_prompt,
        mode,
        workspace,
        new_chat,
        timeout_sec,
        poll_wait_sec,
        max_polls,
        log_fn=None,
    ):
        ws = str(workspace or self.root).replace("\\", "/")
        tasks_dir = Path(self.env.get("ASK_GEMINI_TASKS_DIR") or (Path.home() / ".gemini-local-master-hub" / "receipts"))
        tasks_dir.mkdir(parents=True, exist_ok=True)
        brief_id = f"autopilot_brief_{int(time.time() * 1000)}_{os.getpid()}"
        brief_path = tasks_dir / f"{brief_id}.md"
        brief_path.write_text(task_prompt, encoding="utf-8")
        brief_str = str(brief_path).replace("\\", "/")
        single_line_task = (
            f"Read and execute ALL instructions in {brief_str} inside workspace {ws} "
            f"(mode={mode}), verify changes as instructed, and write the compact receipt."
        )

        argv = self.base_cmd + [
            "--ask",
            single_line_task,
            "--mode",
            mode,
            "--workspace",
            ws,
            "--timeout",
            str(min(max(int(timeout_sec), 30), 600)),
            "--no-nudge",
        ]
        if new_chat:
            argv.append("--new-chat")

        try:
            res = await asyncio.to_thread(run_argv, argv, ws, int(timeout_sec) + 45, self.env)
            parsed = extract_json_payload(res["stdout"]) or extract_json_payload(res["stderr"]) or {}
            if not parsed:
                return {
                    "ok": False,
                    "stage": "cli_no_json",
                    "delivered": False,
                    "saw_generating": False,
                    "still_busy": False,
                    "awaiting_approval": False,
                    "idle_confirmed": False,
                    "polls": 0,
                    "receipt": "",
                    "signal": "NONE",
                    "signal_detail": "",
                    "error": f"No JSON returned from ask-gemini-mcp (rc={res['returncode']}): "
                    + tail_text(res["stdout"] + "\n" + res["stderr"], 800),
                }

            task_id = parsed.get("taskId") or parsed.get("task_id")
            stage = str(parsed.get("stage") or "").lower()
            status_val = str(parsed.get("status") or "").lower()
            delivered = bool(parsed.get("delivered", stage != "send_not_confirmed"))
            saw_generating = bool(parsed.get("sawGenerating", False))
            awaiting_approval = bool(parsed.get("awaitingApproval", stage == "awaiting_approval"))
            still_generating = bool(parsed.get("stillGenerating", False))

            # Early deterministic stops from `--no-nudge` skip redundant --result polling!
            early_terminal = stage in ("send_not_confirmed", "awaiting_approval", "idle_no_receipt", "idle_never_started")
            is_pending = (
                (not early_terminal)
                and bool(task_id)
                and (
                    still_generating
                    or parsed.get("timedOut")
                    or parsed.get("pending")
                    or stage == "wait_receipt_timeout"
                    or status_val in ("pending", "running", "timeout", "in_progress", "waiting", "pending_or_missing")
                    or (not parsed.get("ok") and not parsed.get("receipt") and not parsed.get("receiptContent") and not parsed.get("result"))
                )
            )

            polls = 0
            idle_streak = 0
            still_busy = still_generating
            idle_confirmed = stage in ("idle_no_receipt", "idle_never_started", "send_not_confirmed")

            while is_pending and polls < max_polls:
                polls += 1
                poll_res = await asyncio.to_thread(
                    run_argv,
                    self.base_cmd + ["--result", str(task_id), "--wait", str(poll_wait_sec), "--workspace", ws],
                    ws,
                    int(poll_wait_sec) + 30,
                    self.env,
                )
                polled = extract_json_payload(poll_res["stdout"]) or extract_json_payload(poll_res["stderr"]) or {}
                if polled:
                    parsed = polled
                    status_val = str(parsed.get("status") or "").lower()
                    is_pending = (
                        parsed.get("timedOut")
                        or parsed.get("pending")
                        or status_val in ("pending", "running", "timeout", "in_progress", "waiting", "pending_or_missing")
                    )
                    if parsed.get("ok") or parsed.get("receipt") or parsed.get("receiptContent") or parsed.get("result") or parsed.get("done"):
                        is_pending = False
                        still_busy = False
                        break

                if is_pending:
                    is_idle, info = await self.check_idle_safe()
                    if info.get("ui", {}).get("awaitingApproval"):
                        awaiting_approval = True
                        still_busy = False
                        stage = "awaiting_approval"
                        break
                    if is_idle:
                        idle_streak += 1
                        if log_fn:
                            log_fn(f"[gemini-poll] poll {polls}/{max_polls}: no receipt yet & Gemini idle ({idle_streak}/2)")
                        if idle_streak >= 2:
                            idle_confirmed = True
                            still_busy = False
                            break
                        await asyncio.sleep(10)
                    else:
                        saw_generating = True
                        idle_streak = 0
                        still_busy = True
                        if log_fn:
                            log_fn(
                                f"[gemini-poll] poll {polls}/{max_polls}: still active "
                                f"(generating={info['generating']}, locks={len(info['activeLocks'])}); waiting patiently..."
                            )

            if is_pending and not idle_confirmed and not awaiting_approval:
                is_idle, info = await self.check_idle_safe()
                still_busy = not is_idle
                idle_confirmed = is_idle
                if info.get("ui", {}).get("awaitingApproval"):
                    awaiting_approval = True

            receipt_text = (
                parsed.get("receiptContent")
                or parsed.get("receipt")
                or parsed.get("summary")
                or parsed.get("result")
                or ""
            )
            if not receipt_text and parsed.get("receiptPath") and Path(parsed["receiptPath"]).exists():
                receipt_text = Path(parsed["receiptPath"]).read_text(encoding="utf-8", errors="replace")

            ok = bool(parsed.get("ok") or parsed.get("done") or (receipt_text and not is_pending))
            signal, signal_detail = parse_receipt_signal(receipt_text)
            return {
                "ok": ok,
                "stage": stage or ("completed" if ok else "unfinished"),
                "delivered": delivered,
                "saw_generating": saw_generating,
                "still_busy": still_busy,
                "awaiting_approval": awaiting_approval,
                "idle_confirmed": idle_confirmed,
                "task_id": task_id or "",
                "polls": polls,
                "receipt": str(receipt_text),
                "signal": signal,
                "signal_detail": signal_detail,
                "error": "" if ok else str(parsed.get("error") or f"Direct Gemini unfinished (stage={stage or status_val})"),
            }
        finally:
            try:
                if brief_path.exists():
                    brief_path.unlink()
            except Exception:
                pass

    async def ask_with_relay(
        self,
        owner_id,
        task_prompt,
        mode="hub_readwrite",
        workspace=None,
        baseline_commit="",
        initial_new_chat=True,
        allow_relay=True,
        artifact_check_fn=None,
        log_fn=None,
    ):
        """V2.2 Artifact-First 4-Branch Triage + Concurrency-Safe Two-Tier Relay."""
        d = self.cfg["defaults"]
        timeout_sec = int(d.get("geminiTimeoutSec", 150))
        poll_wait_sec = int(d.get("geminiPollWaitSec", 45))
        max_polls = int(d.get("geminiMaxPolls", 10))
        max_same_chat = int(d.get("sameChatContinuations", 2)) if allow_relay else 0
        max_new_chat = int(d.get("newChatRelays", 1)) if allow_relay else 0

        ws = Path(workspace or self.root)
        calls = 0
        same_chat_used = 0
        new_chat_used = 0
        delivery_retries = 0
        artifact_accepted = False
        total_polls = 0
        last_artifact_note = ""

        def pack(ok, escalate=False, escalate_reason="", triage="", receipt="", error="", awaiting_approval=False):
            return {
                "ok": ok,
                "escalate": escalate,
                "escalate_reason": escalate_reason,
                "awaiting_approval": awaiting_approval,
                "triage": triage,
                "artifact_accepted": artifact_accepted,
                "delivery_retries": delivery_retries,
                "calls": calls,
                "polls": total_polls,
                "same_chat_continuations": same_chat_used,
                "new_chat_relays": new_chat_used,
                "receipt": receipt,
                "error": error,
            }

        async def check_branch_4_and_1(cur, fp_initial, fp_current):
            nonlocal artifact_accepted, last_artifact_note
            # Branch 4: Awaiting approval or still generating -> HARD STOP (never concurrent write!)
            if cur.get("awaiting_approval"):
                return pack(
                    False,
                    escalate=True,
                    awaiting_approval=True,
                    triage="awaiting_approval",
                    escalate_reason="Gemini Desktop 弹出人工授权确认窗（awaitingApproval），请在客户端确认后再继续。",
                    receipt=cur["receipt"],
                    error="awaiting_approval",
                )
            if cur.get("still_busy"):
                return pack(
                    False,
                    escalate=True,
                    triage="still_busy",
                    escalate_reason="Gemini Desktop 仍在后台生成或持有 Hub 写锁，拒绝并发续跑以防写冲突。",
                    receipt=cur["receipt"],
                    error="still_busy",
                )
            if cur["signal"] == "ESCALATE":
                return pack(
                    False,
                    escalate=True,
                    triage="agent_escalate",
                    escalate_reason=cur["signal_detail"] or cur["receipt"][:400],
                    receipt=cur["receipt"],
                    error=cur["signal_detail"],
                )
            # Branch 1A: Clean receipt fast-path
            if cur["ok"] and cur["signal"] != "CONTINUE":
                return pack(True, triage="receipt_complete", receipt=cur["receipt"])
            # Branch 1B: Artifact-First acceptance (Gemini finished writing files, hit tool cap before .done.md!)
            if artifact_check_fn is not None and fp_current != fp_initial:
                art = await artifact_check_fn()
                if art.get("ready"):
                    artifact_accepted = True
                    msg = f"[{owner_id}] [triage:artifact-accepted] Missing .done.md, but deliverable verified on disk: {art.get('reason', 'ok')}"
                    if log_fn:
                        log_fn(msg)
                    return pack(True, triage="artifact_accepted", receipt=cur["receipt"] or art.get("reason", ""))
                last_artifact_note = art.get("error_tail") or art.get("reason") or ""
            return None

        async with self.lock:
            is_idle, info = await self.check_idle_safe()
            if not is_idle:
                return pack(
                    False,
                    escalate=True,
                    triage="busy_before_dispatch",
                    escalate_reason=(
                        f"Gemini Desktop busy before dispatch (generating={info['generating']}, "
                        f"activeLocks={list(info['activeLocks'].keys())}); refused concurrent write."
                    ),
                    error="Gemini Desktop busy before dispatch",
                )

            effective_new_chat = True if (initial_new_chat or self.last_chat_owner != owner_id) else False
            fp_initial = await asyncio.to_thread(compute_worktree_fingerprint, ws, baseline_commit)

            cur = await self._single_ask_unlocked(
                task_prompt, mode, ws, effective_new_chat, timeout_sec, poll_wait_sec, max_polls, log_fn=log_fn
            )
            self.last_chat_owner = owner_id
            calls += 1
            total_polls += cur["polls"]
            fp_now = await asyncio.to_thread(compute_worktree_fingerprint, ws, baseline_commit)

            decided = await check_branch_4_and_1(cur, fp_initial, fp_now)
            if decided is not None:
                return decided

            # --- Branch 2: Delivery Failure / Never Started (retry delivery ONCE, no stray new chat) ---
            delivery_failed = (not cur.get("delivered")) or (
                cur.get("stage") == "idle_never_started" and not cur.get("saw_generating") and fp_now == fp_initial
            )
            if delivery_failed:
                if log_fn:
                    log_fn(
                        f"[{owner_id}] [triage:delivery-retry] Prompt not submitted/started "
                        f"(stage={cur.get('stage')}, delivered={cur.get('delivered')}); retrying delivery once."
                    )
                is_idle, info = await self.check_idle_safe()
                if not is_idle:
                    return pack(
                        False,
                        escalate=True,
                        triage="busy_before_delivery_retry",
                        escalate_reason="Gemini became busy before delivery retry; refused duplicate send.",
                        error="busy_before_delivery_retry",
                    )
                delivery_retries += 1
                cur = await self._single_ask_unlocked(
                    task_prompt, mode, ws, False, timeout_sec, poll_wait_sec, max_polls, log_fn=log_fn
                )
                calls += 1
                total_polls += cur["polls"]
                fp_now = await asyncio.to_thread(compute_worktree_fingerprint, ws, baseline_commit)

                decided = await check_branch_4_and_1(cur, fp_initial, fp_now)
                if decided is not None:
                    return decided

                still_undelivered = (not cur.get("delivered")) or (
                    cur.get("stage") == "idle_never_started" and not cur.get("saw_generating") and fp_now == fp_initial
                )
                if still_undelivered:
                    return pack(
                        False,
                        escalate=False,
                        triage="delivery_failed",
                        receipt=cur["receipt"],
                        error=f"UIA delivery failed after retry (stage={cur.get('stage')}, delivered={cur.get('delivered')})",
                    )

            # --- Branch 3: Partial Work / Tool-Call Exhausted -> Tier-1 Same-Chat -> Tier-2 Fresh-Chat ---
            while same_chat_used < max_same_chat:
                is_idle, info = await self.check_idle_safe()
                if not is_idle:
                    return pack(
                        False,
                        escalate=True,
                        triage="busy_before_tier1",
                        escalate_reason=(
                            f"Refused Tier-1 continuation: Gemini still busy "
                            f"(generating={info['generating']}, locks={list(info['activeLocks'].keys())})."
                        ),
                        receipt=cur["receipt"],
                        error="Gemini still busy before Tier-1 continuation",
                    )

                same_chat_used += 1
                if log_fn:
                    log_fn(f"[{owner_id}] [triage:partial-work] Tier-1 same-chat continuation {same_chat_used}/{max_same_chat}")
                fp_before_step = fp_now
                extra_diag = f"\nLatest verification/artifact check note:\n{tail_text(last_artifact_note, 2000)}\n" if last_artifact_note else ""
                cont_prompt = (
                    f"Continue completing the remaining unfinished requirements for `{owner_id}` in `{str(ws).replace(chr(92), '/')}`.\n"
                    f"Do NOT re-read files you already finished modifying unless needed.{extra_diag}\n"
                    f"Run fast targeted unit tests for your edits (outer Python runs full verification). Do NOT run git commit.\n"
                    f"Start your compact receipt with `STATUS: COMPLETE` when done, or `STATUS: CONTINUE` with remaining items."
                )
                cur = await self._single_ask_unlocked(
                    cont_prompt, mode, ws, False, timeout_sec, poll_wait_sec, max_polls, log_fn=log_fn
                )
                calls += 1
                total_polls += cur["polls"]
                fp_now = await asyncio.to_thread(compute_worktree_fingerprint, ws, baseline_commit)

                decided = await check_branch_4_and_1(cur, fp_initial, fp_now)
                if decided is not None:
                    return decided

                if fp_now == fp_before_step:
                    if log_fn:
                        log_fn(f"[{owner_id}] Tier-1 same-chat produced 0 new diff progress; escalating to Tier-2 fresh chat.")
                    break

            while new_chat_used < max_new_chat:
                is_idle, info = await self.check_idle_safe()
                if not is_idle:
                    return pack(
                        False,
                        escalate=True,
                        triage="busy_before_tier2",
                        escalate_reason=(
                            f"Refused Tier-2 --new-chat relay: previous chat still active "
                            f"(generating={info['generating']}, locks={list(info['activeLocks'].keys())})."
                        ),
                        receipt=cur["receipt"],
                        error="Previous chat still active before Tier-2 relay",
                    )

                new_chat_used += 1
                if log_fn:
                    log_fn(f"[{owner_id}] [triage:partial-work] Tier-2 fresh-chat relay {new_chat_used}/{max_new_chat} (confirmed idle)")
                fp_before_relay = fp_now
                diff_stat = await asyncio.to_thread(get_diff_context, ws, baseline_commit)
                extra_diag = f"\nLatest verification/artifact check note:\n{tail_text(last_artifact_note, 2000)}\n" if last_artifact_note else ""
                relay_prompt = (
                    f"HANDOFF RELAY (Fresh Chat #{new_chat_used}) for `{owner_id}` in `{str(ws).replace(chr(92), '/')}`.\n\n"
                    f"Work already completed in this workspace (preserve valid edits):\n{diff_stat}\n"
                    f"{extra_diag}\n"
                    f"Previous session handoff notes:\n{tail_text(cur['receipt'], 1400) or '(no receipt written)'}\n\n"
                    f"Original Task Brief (finish ALL remaining uncompleted items):\n{task_prompt}"
                )
                cur = await self._single_ask_unlocked(
                    relay_prompt, mode, ws, True, timeout_sec, poll_wait_sec, max_polls, log_fn=log_fn
                )
                self.last_chat_owner = owner_id
                calls += 1
                total_polls += cur["polls"]
                fp_now = await asyncio.to_thread(compute_worktree_fingerprint, ws, baseline_commit)

                decided = await check_branch_4_and_1(cur, fp_initial, fp_now)
                if decided is not None:
                    return decided

                if fp_now == fp_before_relay:
                    if log_fn:
                        log_fn(f"[{owner_id}] Tier-2 fresh-chat relay produced 0 new diff progress; stopping relay.")
                    break

            return pack(
                False,
                escalate=False,
                triage="relay_exhausted",
                receipt=cur["receipt"],
                error=cur["error"] or f"Unfinished after {same_chat_used} same-chat + {new_chat_used} fresh-chat relays",
            )


# ---------------------------------------------------------------------------
# Task Source Adapters + DAG Dependency Wave Scheduler
# ---------------------------------------------------------------------------

def parse_sprint_status(yaml_path):
    entries = []
    if not yaml_path.exists():
        return entries
    in_dev = False
    for raw in yaml_path.read_text(encoding="utf-8").splitlines():
        if re.match(r"^development_status\s*:", raw):
            in_dev = True
            continue
        if in_dev and raw and not raw.startswith((" ", "\t", "#")):
            break
        if not in_dev:
            continue
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            continue
        m = re.match(r"^([a-zA-Z0-9._-]+)\s*:\s*([a-zA-Z0-9_-]+)(?:\s*#(.*))?$", stripped)
        if not m:
            continue
        key, status, comment = m.group(1), m.group(2), (m.group(3) or "").strip()
        is_story = bool(re.match(r"^\d+-\d+-", key))
        entries.append({"key": key, "status": status, "comment": comment, "is_story": is_story})
    return entries


def find_markdown_tasks_file(root, cfg):
    explicit = (cfg["paths"].get("markdownTasks") or "").strip()
    if explicit:
        p = Path(explicit) if Path(explicit).is_absolute() else (root / explicit)
        return p if p.exists() else None
    for name in ("TODO.md", "TASKS.md", "ROADMAP.md", "docs/TODO.md"):
        p = root / name
        if p.exists() and p.is_file():
            return p
    return None


def parse_markdown_tasks(md_path):
    items = []
    if not md_path or not md_path.exists():
        return items
    current_heading = ""
    idx = 0
    for line_no, raw in enumerate(md_path.read_text(encoding="utf-8", errors="replace").splitlines(), start=1):
        hm = re.match(r"^#{1,6}\s+(.*)$", raw.strip())
        if hm:
            current_heading = hm.group(1).strip()
            continue
        cm = re.match(r"^\s*[-*]\s+\[\s\]\s+(.+?)\s*$", raw)
        if not cm:
            continue
        idx += 1
        body = cm.group(1).strip()

        depends_on, touch_paths = [], []
        dm = re.search(r"\[depends\s*:\s*([^\]]+)\]", body, flags=re.I)
        if dm:
            depends_on = [slugify(x) for x in dm.group(1).split(",") if x.strip()]
            body = (body[: dm.start()] + body[dm.end() :]).strip()
        pm = re.search(r"\[paths\s*:\s*([^\]]+)\]", body, flags=re.I)
        if pm:
            touch_paths = [x.strip().replace("\\", "/") for x in pm.group(1).split(",") if x.strip()]
            body = (body[: pm.start()] + body[pm.end() :]).strip()

        id_match = re.match(r"^(?:\*\*|`)?([A-Za-z0-9._-]{2,28})(?:\*\*|`)?\s*[:：\-—]\s*(.+)$", body)
        if id_match:
            task_id = slugify(id_match.group(1))
            title = id_match.group(2).strip()
        else:
            task_id = f"md-{idx}"
            title = body
        items.append({
            "id": task_id,
            "index": idx,
            "line_no": line_no,
            "raw_line": raw,
            "heading": current_heading,
            "title": title,
            "spec": f"[{current_heading}] {body}" if current_heading else body,
            "depends_on": depends_on,
            "touch_paths": touch_paths,
        })
    return items


def resolve_work_items(root, cfg, runtime_args):
    requested_source = cfg["defaults"]["taskSource"]

    if runtime_args.get("tasks") or requested_source == "inline":
        raw_tasks = runtime_args.get("tasks") or []
        items = []
        for idx, t in enumerate(raw_tasks, start=1):
            if isinstance(t, str):
                items.append({
                    "id": f"task-{idx}",
                    "title": t,
                    "spec": t,
                    "story_file": None,
                    "story_exists": False,
                    "source_kind": "inline",
                    "depends_on": [],
                    "touch_paths": [],
                })
            else:
                sf = t.get("story_file")
                sf_exists = bool(sf and (root / sf).exists() and (root / sf).stat().st_size > 200)
                items.append({
                    "id": str(t.get("id") or f"task-{idx}"),
                    "title": str(t.get("title") or t.get("id") or f"task-{idx}"),
                    "spec": str(t.get("spec") or t.get("title") or ""),
                    "story_file": sf,
                    "story_exists": sf_exists,
                    "source_kind": "inline",
                    "depends_on": [str(x) for x in (t.get("depends_on") or [])],
                    "touch_paths": [str(x).replace("\\", "/") for x in (t.get("touch_paths") or [])],
                })
        return "inline", items

    sprint_path = root / cfg["paths"]["sprintStatus"]
    md_path = find_markdown_tasks_file(root, cfg)

    if requested_source == "auto":
        if runtime_args.get("markdown_file"):
            source = "markdown"
        elif sprint_path.exists():
            source = "bmad"
        elif md_path is not None:
            source = "markdown"
        else:
            source = "inline"
    else:
        source = requested_source

    if source == "markdown":
        parsed = parse_markdown_tasks(md_path)
        if not parsed:
            if cfg["defaults"]["mode"] == "review-only":
                return "markdown", [{
                    "id": "workspace-diff",
                    "title": "Current workspace diff review",
                    "spec": "",
                    "story_file": None,
                    "story_exists": False,
                    "source_kind": "markdown",
                    "depends_on": [],
                    "touch_paths": [],
                }]
            return "markdown", []
        req = runtime_args.get("stories")
        if req is None:
            req = "next"
        if req == "next":
            chosen = [parsed[0]]
        elif req == "all":
            chosen = parsed
        else:
            targets = [req] if isinstance(req, str) else list(req)
            chosen = []
            for t in targets:
                ts = str(t).strip().lower()
                for p_item in parsed:
                    if p_item["id"].lower() == ts or str(p_item["index"]) == ts or ts in p_item["title"].lower():
                        chosen.append(p_item)
        try:
            rel_md = str(md_path.relative_to(root)).replace("\\", "/")
        except ValueError:
            rel_md = str(md_path).replace("\\", "/")
        seen, out = set(), []
        for c in chosen:
            if c["id"] in seen:
                continue
            seen.add(c["id"])
            out.append({
                "id": c["id"],
                "title": c["title"],
                "spec": c["spec"],
                "story_file": None,
                "story_exists": False,
                "source_kind": "markdown",
                "markdown_file": rel_md,
                "markdown_line_no": c["line_no"],
                "markdown_raw_line": c["raw_line"],
                "depends_on": c.get("depends_on", []),
                "touch_paths": c.get("touch_paths", []),
            })
        return "markdown", out

    stories_dir = root / cfg["paths"]["storiesDir"]
    entries = [e for e in parse_sprint_status(sprint_path) if e["is_story"]]

    req = runtime_args.get("stories")
    if req is None:
        if cfg["defaults"]["mode"] == "review-only":
            return "bmad", [{
                "id": "workspace-diff",
                "title": "Current workspace diff review",
                "spec": "",
                "story_file": None,
                "story_exists": False,
                "source_kind": "bmad",
                "depends_on": [],
                "touch_paths": [],
            }]
        req = "next"

    selected = []
    if req == "next":
        for e in entries:
            if e["status"] in ("backlog", "ready-for-dev", "in-progress", "review"):
                selected.append(e)
                break
    elif isinstance(req, str) and re.match(r"^epic-\d+$", req):
        epic_num = req.split("-")[1]
        for e in entries:
            if e["key"].startswith(f"{epic_num}-") and e["status"] != "done":
                selected.append(e)
    else:
        targets = [req] if isinstance(req, str) else list(req)
        for target in targets:
            t_str = str(target).strip()
            matched = [e for e in entries if e["key"] == t_str or e["key"].startswith(f"{t_str}-")]
            if matched:
                selected.extend(matched)
            else:
                selected.append({"key": t_str, "status": "unknown", "comment": "", "is_story": True})

    items, seen = [], set()
    for e in selected:
        if e["key"] in seen:
            continue
        seen.add(e["key"])
        sf = stories_dir / f"{e['key']}.md"
        items.append({
            "id": e["key"],
            "title": e["comment"] or e["key"],
            "status": e["status"],
            "spec": e["comment"],
            "story_file": str(sf.relative_to(root)).replace("\\", "/"),
            "story_exists": sf.exists() and sf.stat().st_size > 200,
            "source_kind": "bmad",
            "depends_on": [],
            "touch_paths": [],
        })
    return "bmad", items


def paths_overlap(paths_a, paths_b):
    if not paths_a or not paths_b:
        return True
    norm_a = [p.strip("/").lower() for p in paths_a if p.strip("/")]
    norm_b = [p.strip("/").lower() for p in paths_b if p.strip("/")]
    if not norm_a or not norm_b:
        return True
    for a in norm_a:
        for b in norm_b:
            if a == b or a.startswith(b + "/") or b.startswith(a + "/"):
                return True
    return False


def schedule_dag_waves(items, parallel_lanes=False, max_parallel=2):
    if not items:
        return []
    max_p = 1 if (not parallel_lanes or int(max_parallel) <= 1 or len(items) == 1) else int(max_parallel)
    item_map = {it["id"]: it for it in items}
    remaining = list(items)
    completed = set()
    waves = []

    while remaining:
        ready = [
            it for it in remaining
            if all((dep not in item_map) or (dep in completed) for dep in (it.get("depends_on") or []))
        ]
        if not ready:
            raise ValueError(f"Cyclic or unsatisfiable depends_on detected among: {[it['id'] for it in remaining]}")

        wave = []
        for cand in ready:
            if len(wave) >= max_p:
                break
            if not wave or all(not paths_overlap(cand.get("touch_paths"), existing.get("touch_paths")) for existing in wave):
                wave.append(cand)

        waves.append(wave)
        wave_ids = {w["id"] for w in wave}
        completed.update(wave_ids)
        remaining = [it for it in remaining if it["id"] not in wave_ids]

    return waves


# ---------------------------------------------------------------------------
# Git, Diff Stats & Worktree Helpers
# ---------------------------------------------------------------------------

def check_git_dirty(root):
    res = run_shell("git status --porcelain", root, timeout=30)
    return [ln for ln in res["stdout"].splitlines() if ln.strip()]


def get_diff_context(root, baseline_commit):
    if baseline_commit:
        stat = run_shell(f"git diff --stat {baseline_commit}", root, timeout=30)["stdout"]
        untracked = run_shell("git ls-files --others --exclude-standard", root, timeout=30)["stdout"]
    else:
        stat = run_shell("git diff --stat", root, timeout=30)["stdout"]
        untracked = run_shell("git ls-files --others --exclude-standard", root, timeout=30)["stdout"]
    parts = []
    if stat.strip():
        parts.append("Modified/Tracked diff stat:\n" + stat.strip())
    if untracked.strip():
        parts.append("Untracked new files:\n" + untracked.strip())
    return "\n\n".join(parts) or "(No git diff detected)"


def measure_diff_size(root, baseline_commit):
    cmd = f"git diff --numstat {baseline_commit}" if baseline_commit else "git diff --numstat"
    res = run_shell(cmd, root, timeout=30)["stdout"]
    files, lines = 0, 0
    for row in res.splitlines():
        parts = row.split("\t")
        if len(parts) >= 3:
            files += 1
            for col in parts[:2]:
                if col.isdigit():
                    lines += int(col)
    untracked = run_shell("git ls-files --others --exclude-standard", root, timeout=30)["stdout"]
    for rel in [u.strip() for u in untracked.splitlines() if u.strip()]:
        files += 1
        p = root / rel
        if p.exists() and p.is_file() and p.stat().st_size < 512_000:
            try:
                lines += len(p.read_text(encoding="utf-8", errors="ignore").splitlines())
            except Exception:
                pass
    return {"files": files, "lines": lines}


def create_lane_worktree(main_root, runtime_dir, item_id, project_slug):
    lane_slug = slugify(item_id)
    branch = f"autopilot/lane-{lane_slug}"
    sibling_base = main_root.parent / ".autopilot-worktrees" / project_slug
    try:
        sibling_base.mkdir(parents=True, exist_ok=True)
        wt_root = sibling_base
    except Exception:
        wt_root = runtime_dir / "worktrees"
        wt_root.mkdir(parents=True, exist_ok=True)
    wt_path = wt_root / lane_slug

    if wt_path.exists():
        run_shell(f'git worktree remove --force "{wt_path}"', main_root, timeout=60)
    run_shell("git worktree prune", main_root, timeout=30)

    res = run_shell(f'git worktree add -B "{branch}" "{wt_path}" HEAD', main_root, timeout=60)
    if res["returncode"] != 0:
        raise RuntimeError(f"Failed to create git worktree for {item_id}: {res['stderr']}")

    src_nm = main_root / "node_modules"
    dst_nm = wt_path / "node_modules"
    if src_nm.exists() and not dst_nm.exists():
        try:
            if os.name == "nt":
                subprocess.run(["cmd", "/c", "mklink", "/J", str(dst_nm), str(src_nm)], capture_output=True)
            else:
                os.symlink(src_nm, dst_nm, target_is_directory=True)
        except Exception:
            pass

    return wt_path, branch


def remove_lane_worktree(main_root, wt_path, branch, delete_branch=True):
    dst_nm = wt_path / "node_modules"
    if dst_nm.exists():
        try:
            if os.name == "nt":
                subprocess.run(["cmd", "/c", "rmdir", str(dst_nm)], capture_output=True)
            else:
                dst_nm.unlink()
        except Exception:
            pass
    run_shell(f'git worktree remove --force "{wt_path}"', main_root, timeout=60)
    run_shell("git worktree prune", main_root, timeout=30)
    if delete_branch and branch:
        run_shell(f'git branch -D "{branch}"', main_root, timeout=30)


# ---------------------------------------------------------------------------
# Live Telemetry Store & Embedded Mission Control HTTP Server (V2.1)
# ---------------------------------------------------------------------------

def resolve_dashboard_html(root, runtime_args):
    candidates = []
    if runtime_args.get("dashboard_html_path"):
        candidates.append(Path(runtime_args["dashboard_html_path"]))
    candidates.extend([
        root / ".agents" / "skills" / "dev-autopilot" / "assets" / "dashboard.html",
        root / ".agents" / "skills" / "bmad-autopilot" / "assets" / "dashboard.html",
        Path.home() / ".gemini" / "config" / "skills" / "dev-autopilot" / "assets" / "dashboard.html",
        Path.home() / ".gemini" / "config" / "skills" / "bmad-autopilot" / "assets" / "dashboard.html",
    ])
    for c in candidates:
        if c.exists() and c.is_file():
            return c.read_bytes()
    return (
        b"<!doctype html><html><body style='background:#0b1020;color:#e6edf7;font-family:sans-serif;padding:24px'>"
        b"<h2>Dev Autopilot V2.1 Mission Control (Fallback)</h2><pre id='out'>Loading...</pre>"
        b"<script>setInterval(async()=>{const r=await fetch('/api/state');document.getElementById('out').textContent=JSON.stringify(await r.json(),null,2);},1000);</script>"
        b"</body></html>"
    )


class LiveTelemetry:
    def __init__(self, root, cfg, task_source, work_items, waves, runtime_args):
        base = Path(tempfile.gettempdir()) / "antigravity-autopilot"
        self.slug = slugify(cfg["projectName"])
        self.runtime_dir = Path(runtime_args["runtime_dir"]) if runtime_args.get("runtime_dir") else (base / self.slug)
        self.runtime_dir.mkdir(parents=True, exist_ok=True)
        self.state_path = self.runtime_dir / "state.json"
        self.pause_flag = self.runtime_dir / "pause.flag"
        self.latest_ptr = base / "latest.json"
        self.server = None
        self.url = ""

        if self.pause_flag.exists():
            try:
                self.pause_flag.unlink()
            except Exception:
                pass

        self.state = {
            "schema_version": 5,
            "engine_version": "2.2",
            "project": cfg["projectName"],
            "workspace": str(root),
            "workflow_type": cfg["workflowType"],
            "task_source": task_source,
            "mode": cfg["defaults"]["mode"],
            "delivery_mode": cfg["defaults"]["deliveryMode"],
            "offload_mode": cfg["defaults"]["offloadMode"],
            "offload_transport": cfg["defaults"]["offloadTransport"],
            "strict_review": bool(cfg["defaults"]["strictReview"]),
            "adaptive_routing": bool(cfg["defaults"]["adaptiveRouting"]),
            "parallel_lanes": bool(cfg["defaults"]["parallelLanes"]),
            "max_parallel": int(cfg["defaults"]["maxParallel"]),
            "verify_command": cfg["verifyCommand"],
            "budget": cfg["defaults"]["budget"],
            "status": "running",
            "halt_reason": "",
            "started_epoch": time.time(),
            "elapsed_sec": 0,
            "pause_requested": False,
            "lessons_loaded_count": 0,
            "direct_gemini_calls": 0,
            "same_chat_continuations": 0,
            "new_chat_relays": 0,
            "artifact_accepted_count": 0,
            "delivery_retries": 0,
            "awaiting_approval": False,
            "current_wave": 0,
            "waves": [
                {
                    "wave": idx + 1,
                    "parallel": len(w) > 1,
                    "items": [it["id"] for it in w],
                    "status": "pending",
                }
                for idx, w in enumerate(waves)
            ],
            "work_items": [
                {
                    "id": w["id"],
                    "title": w["title"],
                    "source_kind": w.get("source_kind", ""),
                    "depends_on": w.get("depends_on", []),
                    "touch_paths": w.get("touch_paths", []),
                }
                for w in work_items
            ],
            "results": [],
            "tokens": {"input_tokens": 0, "output_tokens": 0, "cache_read_tokens": 0, "total_tokens": 0},
            "logs": [],
        }
        self.html_bytes = resolve_dashboard_html(root, runtime_args)
        self.flush()

    def is_pause_requested(self):
        return self.pause_flag.exists()

    def record_log(self, msg):
        ts = datetime.now().strftime("%H:%M:%S")
        self.state["logs"].append({"ts": ts, "msg": str(msg)})
        if len(self.state["logs"]) > 350:
            self.state["logs"] = self.state["logs"][-350:]
        self.flush()

    def flush(self):
        self.state["elapsed_sec"] = round(time.time() - self.state["started_epoch"], 2)
        self.state["pause_requested"] = self.is_pause_requested()
        try:
            self.state["tokens"] = tokens_used()
        except Exception:
            pass
        tmp = self.state_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.state, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, self.state_path)
        try:
            self.latest_ptr.write_text(
                json.dumps({"slug": self.slug, "runtime_dir": str(self.runtime_dir), "updated_epoch": time.time()}),
                encoding="utf-8",
            )
        except Exception:
            pass

    def start_dashboard(self, preferred_port=4399):
        telemetry = self

        class Handler(BaseHTTPRequestHandler):
            def _send(self, code, body, ctype="application/json; charset=utf-8"):
                raw = body if isinstance(body, bytes) else body.encode("utf-8")
                self.send_response(code)
                self.send_header("Content-Type", ctype)
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def do_GET(self):
                if self.path in ("/", "/index.html"):
                    return self._send(200, telemetry.html_bytes, "text/html; charset=utf-8")
                if self.path.startswith("/api/state"):
                    telemetry.state["pause_requested"] = telemetry.is_pause_requested()
                    return self._send(200, json.dumps(telemetry.state, ensure_ascii=False))
                return self._send(404, json.dumps({"error": "not found"}))

            def do_POST(self):
                if self.path == "/api/pause":
                    telemetry.pause_flag.write_text("paused\n", encoding="utf-8")
                    telemetry.record_log("[dashboard] Graceful pause requested by user")
                    return self._send(200, json.dumps({"pause_requested": True}))
                if self.path == "/api/resume":
                    if telemetry.pause_flag.exists():
                        telemetry.pause_flag.unlink()
                    telemetry.record_log("[dashboard] Pause cancelled by user")
                    return self._send(200, json.dumps({"pause_requested": False}))
                return self._send(404, json.dumps({"error": "not found"}))

            def log_message(self, *args):
                pass

        try:
            self.server = ThreadingHTTPServer(("127.0.0.1", preferred_port), Handler)
        except OSError:
            self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        actual_port = self.server.server_address[1]
        self.url = f"http://127.0.0.1:{actual_port}"
        t = Thread(target=self.server.serve_forever, daemon=True)
        t.start()
        self.state["dashboard_url"] = self.url
        self.flush()
        return self.url

    def stop_dashboard(self):
        if self.server is not None:
            try:
                self.server.shutdown()
                self.server.server_close()
            except Exception:
                pass
            self.server = None


# ---------------------------------------------------------------------------
# JSON Schemas
# ---------------------------------------------------------------------------

CREATOR_SCHEMA = {
    "type": "object",
    "properties": {
        "status": {"type": "string", "enum": ["ready", "escalate"]},
        "story_file": {"type": "string"},
        "mini_spec": {"type": "string"},
        "summary": {"type": "string"},
        "used_ask_gemini": {"type": "boolean"},
        "escalation_reason": {"type": "string"},
    },
    "required": ["status", "story_file", "summary", "used_ask_gemini"],
}

DEV_SCHEMA = {
    "type": "object",
    "properties": {
        "status": {"type": "string", "enum": ["completed", "escalate"]},
        "summary": {"type": "string"},
        "files_changed": {"type": "array", "items": {"type": "string"}},
        "used_ask_gemini": {"type": "boolean"},
        "notes": {"type": "string"},
        "escalation_reason": {"type": "string"},
    },
    "required": ["status", "summary", "files_changed", "used_ask_gemini"],
}

REVIEW_SCHEMA = {
    "type": "object",
    "properties": {
        "status": {"type": "string", "enum": ["pass", "fail", "escalate"]},
        "summary": {"type": "string"},
        "blocking_issues": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "severity": {"type": "string"},
                    "location": {"type": "string"},
                    "issue": {"type": "string"},
                    "fix_guidance": {"type": "string"},
                },
                "required": ["id", "severity", "location", "issue", "fix_guidance"],
            },
        },
        "deferred_items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "location": {"type": "string"},
                    "note": {"type": "string"},
                },
                "required": ["id", "location", "note"],
            },
        },
        "escalation_reason": {"type": "string"},
    },
    "required": ["status", "summary", "blocking_issues", "deferred_items"],
}

CLERK_SCHEMA = {
    "type": "object",
    "properties": {
        "status": {"type": "string", "enum": ["done", "escalate"]},
        "commit_hash": {"type": "string"},
        "branch_name": {"type": "string"},
        "lessons_added": {"type": "array", "items": {"type": "string"}},
        "summary": {"type": "string"},
        "escalation_reason": {"type": "string"},
    },
    "required": ["status", "commit_hash", "summary"],
}

MERGE_SCHEMA = {
    "type": "object",
    "properties": {
        "status": {"type": "string", "enum": ["merged", "escalate"]},
        "summary": {"type": "string"},
        "escalation_reason": {"type": "string"},
    },
    "required": ["status", "summary"],
}


# ---------------------------------------------------------------------------
# Prompt Builders (Direct Gemini V2.1 Relay Contract + Antigravity Agents)
# ---------------------------------------------------------------------------

RELAY_RECEIPT_CONTRACT = (
    "RECEIPT SIGNAL CONTRACT (REQUIRED first line of your `.done.md` receipt):\n"
    "- `STATUS: COMPLETE` — all acceptance criteria are implemented and verified.\n"
    "- `STATUS: CONTINUE` — you are nearing this turn's tool-call limit; save completed edits to disk "
    "and list (a) completed items and (b) exact remaining items so the orchestrator can send a concise continue turn.\n"
    "- `STATUS: ESCALATE: <reason>` — a human decision/escalation rule was triggered.\n"
)


def build_escalation_block(cfg):
    rules = "\n".join(f"- {r}" for r in cfg.get("escalationRules", []))
    return (
        "HEADLESS AUTOPILOT RULES:\n"
        "- Operate autonomously; NEVER greet or pause waiting for interactive user input.\n"
        "- Do NOT skip acceptance criteria or silently weaken tests.\n"
        "- Escalate ONLY if one of these conditions is hit:\n"
        f"{rules}\n"
    )


def build_context_and_lessons_block(context_files, lessons):
    ctx_str = ", ".join(f"`{f}`" for f in context_files) if context_files else "(none detected; inspect repo structure)"
    block = f"Repository Guidance Files (read relevant ones first): {ctx_str}\n"
    if lessons:
        block += "\nRepository Auto-Lessons (past review pitfalls — DO NOT REPEAT):\n" + "\n".join(lessons) + "\n"
    return block


def build_spec_ref(item):
    if item.get("story_file"):
        return f"Story Spec File: `{item['story_file']}`"
    if item.get("mini_spec"):
        return f"Mini-Spec:\n{item['mini_spec']}"
    return f"Task Specification:\n{item.get('spec', item['title'])}"


def build_direct_gemini_spec_prompt(item, cfg, work_dir, context_files, lessons, use_mini_spec):
    ws = str(work_dir).replace("\\", "/")
    paths = cfg["paths"]
    if use_mini_spec:
        return (
            f"Workspace: {ws}\n"
            f"Task: Inspect the codebase and write a concise ~20-line Mini-Spec in your receipt for `{item['id']}` ({item['title']}).\n"
            f"{build_context_and_lessons_block(context_files, lessons)}\n"
            f"Requirement:\n{item.get('spec', item['title'])}\n\n"
            f"Include: (1) Goal, (2) Exact target files, (3) Verifiable Acceptance Criteria, (4) Guardrails.\n"
            f"Do NOT modify any repo files in this step.\n{RELAY_RECEIPT_CONTRACT}"
        )
    return (
        f"Workspace: {ws}\n"
        f"Task: Create the complete BMAD implementation story specification for `{item['id']}` ({item['title']}).\n"
        f"{build_context_and_lessons_block(context_files, lessons)}\n"
        f"Read relevant docs under `{paths['planningDir']}`, `{paths['deferredWork']}` (if exists), and existing stories in `{paths['storiesDir']}`.\n"
        f"Write the complete story spec to `{item['story_file']}` and mark `{item['id']}` as `ready-for-dev` in `{paths['sprintStatus']}`.\n"
        f"Do NOT implement production code or run git commit.\n{RELAY_RECEIPT_CONTRACT}"
    )


def build_direct_gemini_dev_prompt(item, cfg, work_dir, context_files, lessons):
    ws = str(work_dir).replace("\\", "/")
    return (
        f"Workspace: {ws}\n"
        f"You are implementing `{item['id']}` ({item['title']}) in workspace `{ws}`.\n\n"
        f"{build_escalation_block(cfg)}\n"
        f"{build_context_and_lessons_block(context_files, lessons)}\n"
        f"{build_spec_ref(item)}\n\n"
        f"Instructions:\n"
        f"1. Read all target files and guidance files before editing.\n"
        f"2. Implement ALL acceptance criteria cleanly with appropriate automated tests.\n"
        f"3. If a BMAD story spec file exists, update its checkboxes, File List, Dev Agent Record, and set Status to `review`.\n"
        f"4. TOOL-CALL BUDGET TIP: Run ONLY fast targeted unit tests for the files you touched (e.g. `pnpm test tests/<target>.test.ts`). "
        f"The outer Python orchestrator will run the full `{cfg['verifyCommand'] or 'verify'}` gate automatically right after you finish.\n"
        f"5. Do NOT run `git commit`.\n"
        f"6. {RELAY_RECEIPT_CONTRACT}"
    )


def build_mcp_offload_instructions(offload_mode, work_dir, phase_kind="dev"):
    if offload_mode == "never":
        return "OFFLOAD POLICY (never): Execute natively. Do NOT call `ask_gemini`. Set `used_ask_gemini: false`."
    ws = str(work_dir).replace("\\", "/")
    mode_arg = "hub_readonly" if phase_kind == "mini_spec" else "hub_readwrite"
    new_chat = "false" if phase_kind == "fix" else "true"
    return (
        f"OFFLOAD POLICY ({offload_mode}): Check `ask-gemini_bridge` (`gemini_bridge_status`). "
        f"When `ok` is true, offload heavy reading/editing/testing via `ask_gemini` "
        f"(`mode='{mode_arg}'`, `workspace='{ws}'`, `newChat={new_chat}`, `timeoutSec=150`) and poll "
        f"`get_gemini_task_result` if pending. Inspect `git diff` locally before `finish`. "
        f"{'Escalate if bridge unavailable.' if offload_mode == 'always' else 'Fall back to native tools if offline.'}"
    )


def build_creator_agent_prompt(item, cfg, work_dir, context_files, lessons, use_mini_spec, allow_mcp):
    paths = cfg["paths"]
    offload = build_mcp_offload_instructions(cfg["defaults"]["offloadMode"] if allow_mcp else "never", work_dir, "mini_spec" if use_mini_spec else "creator")
    ws_note = f"Working directory (operate strictly inside this path): `{str(work_dir).replace(chr(92), '/')}`\n"
    if use_mini_spec:
        return (
            f"{ws_note}Task: Draft a concise ~20-line Mini-Spec for `{item['id']}` ({item['title']}).\n\n"
            f"{build_escalation_block(cfg)}\n{offload}\n\n"
            f"{build_context_and_lessons_block(context_files, lessons)}\n"
            f"Raw Requirement:\n{item.get('spec', item['title'])}\n\n"
            f"Return `mini_spec` inside `finish` (Goal, Target Files, Verifiable ACs, Guardrails); set `story_file: ''`. Do not edit code."
        )
    return (
        f"{ws_note}Task: Create the complete implementation story spec for `{item['id']}` ({item['title']}).\n\n"
        f"{build_escalation_block(cfg)}\n{offload}\n\n"
        f"{build_context_and_lessons_block(context_files, lessons)}\n"
        f"Planning dir: `{paths['planningDir']}`, Output: `{item['story_file']}`, Sprint status: `{paths['sprintStatus']}`.\n"
        f"Write the spec, set `{item['id']}` to `ready-for-dev`, do not implement code, return JSON via `finish`."
    )


def build_dev_standing_prompt(item, cfg, work_dir, baseline_commit, context_files, lessons, allow_mcp):
    offload = build_mcp_offload_instructions(cfg["defaults"]["offloadMode"] if allow_mcp else "never", work_dir, "dev")
    ws = str(work_dir).replace("\\", "/")
    return (
        f"You are the Implementation Engineer for `{cfg['projectName']}` working on `{item['id']}` ({item['title']}).\n"
        f"Target Workspace Path (ALL file edits and commands MUST run inside this exact directory): `{ws}`\n\n"
        f"{build_escalation_block(cfg)}\n{offload}\n\n"
        f"{build_context_and_lessons_block(context_files, lessons)}\n"
        f"{build_spec_ref(item)}\n"
        f"- Baseline git commit: `{baseline_commit}`\n"
        f"- Hard verification command: `{cfg['verifyCommand'] or '(none)'}`\n\n"
        f"Discipline: Implement ALL ACs with tests, update BMAD story file if present, do NOT `git commit`, run verification, return JSON via `finish`."
    )


def build_reviewer_prompt(item, cfg, work_dir, diff_context, context_files, lessons, lens_name=None, lens_focus=None):
    ws = str(work_dir).replace("\\", "/")
    lens_header = (
        f"Review Lens: **{lens_name}**\nLens Focus: {lens_focus}\n\n"
        if lens_name
        else "Review Mode: Comprehensive Adversarial Review (Bugs/Regressions + Repo Redlines + Acceptance Criteria).\n\n"
    )
    return (
        f"You are a FRESH-CONTEXT INDEPENDENT CODE REVIEWER for `{cfg['projectName']}` reviewing `{item['id']}`.\n"
        f"Target Workspace Path (inspect files and git diff inside this directory): `{ws}`\n"
        f"You have NO prior bias from implementation. Be rigorous, factual, and evidence-backed.\n\n"
        f"{lens_header}{build_escalation_block(cfg)}\n"
        f"{build_context_and_lessons_block(context_files, lessons)}\n"
        f"{build_spec_ref(item)}\n\n"
        f"Constraints:\n"
        f"- READ-ONLY REVIEW: Do NOT edit, write, or commit any files.\n"
        f"- Do NOT use `ask_gemini`; audit directly in Antigravity.\n"
        f"- Classify strictly: `blocking_issues` (real bugs/missing ACs/broken redlines/flaky tests) vs `deferred_items` (optional polish).\n"
        f"- Set `status: 'pass'` ONLY when `blocking_issues` is empty; otherwise `status: 'fail'`.\n\n"
        f"Diff summary:\n{diff_context}\n\n"
        f"Return your structured audit via `finish`."
    )


def build_clerk_prompt(item, cfg, work_dir, deferred_items, resolved_blocking, delivery_mode, lane_branch=None):
    ws = str(work_dir).replace("\\", "/")
    paths = cfg["paths"]
    deferred_json = json.dumps(deferred_items, ensure_ascii=False, indent=2) if deferred_items else "[]"
    resolved_json = json.dumps(resolved_blocking, ensure_ascii=False, indent=2) if resolved_blocking else "[]"
    lessons_file = paths.get("lessonsFile") or ".autopilot-lessons.md"

    if item.get("source_kind") == "markdown" and item.get("markdown_file"):
        tracker_step = (
            f"1. In `{item['markdown_file']}` (inside `{ws}`), mark the completed checklist item around line "
            f"{item.get('markdown_line_no')} (`{item.get('markdown_raw_line', '').strip()}`) from `- [ ]` to `- [x]`."
        )
    elif item.get("source_kind") == "bmad":
        tracker_step = (
            f"1. If `{paths['sprintStatus']}` exists and contains `{item['id']}`, update its status to `done` "
            f"(update `last_updated`; mark parent epic `done` if all stories are done). Ensure `{item.get('story_file')}` Status is `done`."
        )
    else:
        tracker_step = "1. No sprint tracker update needed for inline task."

    if lane_branch:
        deferred_step = "2. Parallel lane mode: do NOT modify shared `deferred-work.md` inside this lane (avoids cross-lane merge conflicts)."
    else:
        deferred_step = (
            f"2. If `deferred_items` is non-empty and `{paths['deferredWork']}` exists, append a dated section for `{item['id']}`."
        )

    if cfg["defaults"]["lessonsEnabled"] and resolved_blocking:
        lessons_step = (
            f"3. AUTO-LESSONS: Distill at most 1 concise 1-line engineering rule per distinct root cause from `resolved_blocking` "
            f"into `{lessons_file}` (create with `# Autopilot Lessons` if missing, deduplicate, keep newest 20 bullets). Return added bullets in `lessons_added`."
        )
    else:
        lessons_step = "3. No blocking review rounds occurred (or lessons disabled); do NOT touch `.autopilot-lessons.md`, return `lessons_added: []`."

    if lane_branch:
        delivery_step = (
            f"4. PARALLEL LANE COMMIT: Inside `{ws}` (already on branch `{lane_branch}`), stage all intended changes "
            f"for `{item['id']}` and run `git commit -m \"feat({item['id']}): <short summary>\"`. Return `commit_hash` and `branch_name: '{lane_branch}'`."
        )
    elif delivery_mode == "working-tree":
        delivery_step = "4. DELIVERY MODE (`working-tree`): Do NOT commit or switch branches. Return `commit_hash: ''`, `branch_name: ''`."
    elif delivery_mode == "branch-pr":
        bname = f"autopilot/{slugify(item['id'])}"
        delivery_step = (
            f"4. DELIVERY MODE (`branch-pr`): Inside `{ws}`, run `git checkout -B {bname}`, stage intended changes, "
            f"commit `feat({item['id']}): <short summary>`, do NOT push, return `commit_hash` and `branch_name: '{bname}'`."
        )
    else:
        delivery_step = (
            f"4. DELIVERY MODE (`commit`): Inside `{ws}`, stage all intended changes for `{item['id']}` and commit "
            f"with a clear message. Verify `git status --short` is clean and return short `commit_hash`."
        )

    return (
        f"You are the Delivery & Release Clerk closing out `{item['id']}` ({item['title']}) inside workspace `{ws}`.\n"
        f"HEADLESS AUTOPILOT RULES: Operate autonomously; do not pause for user input.\n\n"
        f"Steps:\n{tracker_step}\n{deferred_step}\n{lessons_step}\n{delivery_step}\n5. Return JSON via `finish`.\n\n"
        f"Resolved blocking issues:\n{resolved_json}\n\nDeferred items:\n{deferred_json}\n"
    )


# ---------------------------------------------------------------------------
# Deterministic Story / Task Pipeline (V2.1 Safe Relay + Worktree Lane)
# ---------------------------------------------------------------------------

async def run_verify_gate(cfg, work_dir, story_id, telemetry, fix_fn=None):
    verify_cmd = (cfg.get("verifyCommand") or "").strip()
    if not verify_cmd:
        msg = f"[{story_id}] Verify gate skipped (verifyCommand empty)"
        log(msg)
        telemetry.record_log(msg)
        return {"passed": True, "attempts": 0, "elapsed_sec": 0}

    max_retries = int(cfg["defaults"]["maxVerifyRetries"])
    for attempt in range(max_retries + 1):
        res = await asyncio.to_thread(run_shell, verify_cmd, work_dir, 600)
        msg = (
            f"[{story_id}] Verify gate attempt {attempt + 1}/{max_retries + 1}: "
            f"rc={res['returncode']} ({res['elapsed_sec']}s)"
        )
        log(msg)
        telemetry.record_log(msg)
        if res["returncode"] == 0:
            return {"passed": True, "attempts": attempt + 1, "elapsed_sec": res["elapsed_sec"]}

        if attempt == max_retries or fix_fn is None:
            return {
                "passed": False,
                "attempts": attempt + 1,
                "error": tail_text(res["stdout"] + "\n" + res["stderr"], 3500),
            }

        failure_log = tail_text(res["stdout"] + "\n" + res["stderr"], 4000)
        fix_out = await fix_fn(
            f"Hard verification gate `{verify_cmd}` FAILED (exit code {res['returncode']}).\n"
            f"Fix all errors without weakening tests or redlines.\n\nOutput tail:\n```\n{failure_log}\n```",
            fix_round=attempt + 1,
        )
        if fix_out.get("status") == "escalate":
            return {
                "passed": False,
                "escalated": True,
                "escalation_reason": fix_out.get("escalation_reason") or fix_out.get("summary", "Escalated"),
            }

    return {"passed": False, "attempts": max_retries + 1, "error": "Verify retries exhausted"}


async def run_independent_review(item, cfg, work_dir, diff_context, context_files, lessons, round_num, strict_override=None):
    reviewer_model = cfg["defaults"]["models"]["reviewer"]
    strict = bool(cfg["defaults"]["strictReview"]) if strict_override is None else bool(strict_override)

    if not strict:
        return await agent(
            build_reviewer_prompt(item, cfg, work_dir, diff_context, context_files, lessons),
            schema=REVIEW_SCHEMA,
            role=f"Reviewer R{round_num}: {item['id']}",
            model=reviewer_model,
        )

    lenses = [
        ("Blind Hunter", "Inspect the git diff cold for bugs, regressions, memory leaks, perf pitfalls, and side effects."),
        ("Edge Case & Redline Hunter", "Audit repo redlines, dependency rules, zero-CDN/security constraints, and edge cases."),
        ("Acceptance Auditor", "Verify every Acceptance Criterion in the spec is genuinely implemented and backed by tests."),
    ]
    results = await parallel(
        lenses,
        lambda pair: agent(
            build_reviewer_prompt(item, cfg, work_dir, diff_context, context_files, lessons, lens_name=pair[0], lens_focus=pair[1]),
            schema=REVIEW_SCHEMA,
            role=f"{pair[0]} R{round_num}: {item['id']}",
            model=reviewer_model,
        ),
    )

    merged_blocking, merged_deferred, escalations, summaries = [], [], [], []
    for (lname, _), r in zip(lenses, results):
        summaries.append(f"[{lname}: {r['status']}] {r['summary']}")
        for b in r.get("blocking_issues", []):
            bc = dict(b)
            bc["id"] = f"{lname.split()[0]}-{bc['id']}"
            merged_blocking.append(bc)
        for d in r.get("deferred_items", []):
            dc = dict(d)
            dc["id"] = f"{lname.split()[0]}-{dc['id']}"
            merged_deferred.append(dc)
        if r["status"] == "escalate":
            escalations.append(f"{lname}: {r.get('escalation_reason') or r['summary']}")

    if escalations:
        return {
            "status": "escalate",
            "summary": " | ".join(summaries),
            "blocking_issues": merged_blocking,
            "deferred_items": merged_deferred,
            "escalation_reason": "; ".join(escalations),
        }
    return {
        "status": "pass" if not merged_blocking else "fail",
        "summary": " | ".join(summaries),
        "blocking_issues": merged_blocking,
        "deferred_items": merged_deferred,
    }


async def process_work_item(
    item,
    cfg,
    work_dir,
    context_files,
    lessons,
    telemetry,
    gemini_bridge,
    direct_ready=False,
    report_out=None,
    lane_branch=None,
):
    story_id = item["id"]
    mode = cfg["defaults"]["mode"]
    models = cfg["defaults"]["models"]
    max_fix_rounds = int(cfg["defaults"]["maxFixRounds"])
    spec_style = cfg["defaults"]["specStyle"]
    delivery_mode = cfg["defaults"]["deliveryMode"]
    offload_mode = cfg["defaults"]["offloadMode"]
    offload_transport = cfg["defaults"]["offloadTransport"]
    started = time.time()

    baseline_commit = (await asyncio.to_thread(run_shell, "git rev-parse --short HEAD", work_dir, 15))["stdout"].strip()
    report = report_out if report_out is not None else {}
    report.update({
        "id": story_id,
        "title": item["title"],
        "source_kind": item.get("source_kind", ""),
        "mode": mode,
        "delivery_mode": "lane-commit" if lane_branch else delivery_mode,
        "work_dir": str(work_dir),
        "lane_branch": lane_branch or "",
        "status": "in_progress",
        "phase_reached": "init",
        "baseline_commit": baseline_commit,
        "commit_hash": "",
        "branch_name": lane_branch or "",
        "review_rounds": 0,
        "review_routing": "standard",
        "fixed_blocking_count": 0,
        "blocking_issues": [],
        "deferred_items": [],
        "lessons_added": [],
        "used_ask_gemini": False,
        "direct_gemini_calls": 0,
        "same_chat_continuations": 0,
        "new_chat_relays": 0,
        "artifact_accepted_count": 0,
        "delivery_retries": 0,
        "awaiting_approval": False,
        "offload_by_phase": {"creator": "none", "dev": "none", "fix": "none"},
        "elapsed_sec": 0,
    })
    telemetry.flush()

    def enter_phase(label, code):
        phase(label)
        report["phase_reached"] = code
        telemetry.record_log(f"[phase] {label}")

    def record_gemini_stats(g_res):
        report["direct_gemini_calls"] += g_res.get("calls", 0)
        report["same_chat_continuations"] += g_res.get("same_chat_continuations", 0)
        report["new_chat_relays"] += g_res.get("new_chat_relays", 0)
        report["delivery_retries"] += g_res.get("delivery_retries", 0)
        if g_res.get("artifact_accepted"):
            report["artifact_accepted_count"] += 1
            telemetry.state["artifact_accepted_count"] += 1
        if g_res.get("awaiting_approval"):
            report["awaiting_approval"] = True
            telemetry.state["awaiting_approval"] = True
        telemetry.state["direct_gemini_calls"] += g_res.get("calls", 0)
        telemetry.state["same_chat_continuations"] += g_res.get("same_chat_continuations", 0)
        telemetry.state["new_chat_relays"] += g_res.get("new_chat_relays", 0)
        telemetry.state["delivery_retries"] += g_res.get("delivery_retries", 0)
        if g_res.get("calls", 0) > 0:
            report["used_ask_gemini"] = True
        telemetry.flush()

    async def creator_artifact_check():
        if not use_mini_spec and item.get("story_file"):
            sf_path = work_dir / item["story_file"]
            if sf_path.exists() and sf_path.stat().st_size > 200:
                return {"ready": True, "reason": f"Story spec file `{item['story_file']}` written ({sf_path.stat().st_size} bytes)"}
            return {"ready": False, "reason": f"Target story file `{item['story_file']}` missing or empty"}
        return {"ready": False, "reason": "Mini-spec requires receipt text"}

    async def dev_artifact_check():
        verify_cmd = (cfg.get("verifyCommand") or "").strip()
        if not verify_cmd:
            return {"ready": True, "reason": "Code diff present on disk (no verifyCommand configured)"}
        v_res = await asyncio.to_thread(run_shell, verify_cmd, work_dir, 600)
        if v_res["returncode"] == 0:
            return {"ready": True, "reason": f"Code diff passed `{verify_cmd}` ({v_res['elapsed_sec']}s)"}
        return {
            "ready": False,
            "reason": f"`{verify_cmd}` failed (rc={v_res['returncode']})",
            "error_tail": tail_text(v_res["stdout"] + "\n" + v_res["stderr"], 3000),
        }

    # --- Mode: review-only ---
    if mode == "review-only":
        enter_phase(f"Review-Only: {story_id}", "review-only")
        diff_ctx = await asyncio.to_thread(get_diff_context, work_dir, "")
        rev = await run_independent_review(item, cfg, work_dir, diff_ctx, context_files, lessons, round_num=1)
        report["status"] = rev["status"]
        report["review_rounds"] = 1
        report["blocking_issues"] = rev.get("blocking_issues", [])
        report["deferred_items"] = rev.get("deferred_items", [])
        report["summary"] = rev["summary"]
        report["elapsed_sec"] = round(time.time() - started, 2)
        telemetry.flush()
        return report

    # --- Phase 1: Create Spec / Mini-Spec ---
    use_mini_spec = (spec_style == "mini") or (spec_style == "auto" and not item.get("story_file"))
    if mode == "full":
        if item.get("story_file") and item.get("story_exists"):
            msg = f"[{story_id}] Story spec already exists ({item['story_file']}); skipping creation."
            log(msg)
            telemetry.record_log(msg)
        else:
            enter_phase(f"1. Create {'Mini-' if use_mini_spec else ''}Spec: {story_id}", "create_spec")
            spec_done_directly = False
            if direct_ready:
                g_res = await gemini_bridge.ask_with_relay(
                    owner_id=f"{story_id}:spec",
                    task_prompt=build_direct_gemini_spec_prompt(item, cfg, work_dir, context_files, lessons, use_mini_spec),
                    mode="hub_readonly" if use_mini_spec else "hub_readwrite",
                    workspace=work_dir,
                    baseline_commit=baseline_commit,
                    initial_new_chat=True,
                    allow_relay=True,
                    artifact_check_fn=None if use_mini_spec else creator_artifact_check,
                    log_fn=lambda m: (log(m), telemetry.record_log(m)),
                )
                record_gemini_stats(g_res)
                if g_res.get("escalate"):
                    report["status"] = "escalated"
                    report["escalation_reason"] = g_res.get("escalate_reason") or g_res.get("error", "Escalated")
                    report["elapsed_sec"] = round(time.time() - started, 2)
                    telemetry.flush()
                    return report
                if g_res["ok"]:
                    report["offload_by_phase"]["creator"] = "direct-cli"
                    if use_mini_spec:
                        item["mini_spec"] = g_res["receipt"][:4000]
                        spec_done_directly = True
                    elif item.get("story_file") and (work_dir / item["story_file"]).exists():
                        item["story_exists"] = True
                        spec_done_directly = True
                    msg = f"[{story_id}] Direct Gemini Creator finished (0 AGY tokens, calls={g_res['calls']}, polls={g_res['polls']})"
                    log(msg)
                    telemetry.record_log(msg)
                elif offload_mode == "always":
                    report["status"] = "escalated"
                    report["escalation_reason"] = f"Direct Gemini Creator failed: {g_res['error']}"
                    report["elapsed_sec"] = round(time.time() - started, 2)
                    telemetry.flush()
                    return report
                else:
                    log(f"[{story_id}] Direct Gemini Creator fallback to native: {g_res['error']}")

            if not spec_done_directly:
                c_res = await agent(
                    build_creator_agent_prompt(item, cfg, work_dir, context_files, lessons, use_mini_spec, allow_mcp=(offload_transport == "mcp")),
                    schema=CREATOR_SCHEMA,
                    role=f"Spec Creator: {story_id}",
                    model=models["creator"],
                )
                if c_res.get("used_ask_gemini"):
                    report["used_ask_gemini"] = True
                    report["offload_by_phase"]["creator"] = "mcp-agent"
                else:
                    report["offload_by_phase"]["creator"] = "native"
                if c_res["status"] == "escalate":
                    report["status"] = "escalated"
                    report["escalation_reason"] = c_res.get("escalation_reason") or c_res["summary"]
                    report["elapsed_sec"] = round(time.time() - started, 2)
                    telemetry.flush()
                    return report
                if use_mini_spec and c_res.get("mini_spec"):
                    item["mini_spec"] = c_res["mini_spec"]
                elif item.get("story_file"):
                    item["story_exists"] = True

    # --- Phase 2: Implement + Deterministic Verify Gate ---
    dev_box = {"handle": None}
    dev_session_heavy = {"flag": False}
    dev_already_verified = {"ok": False}

    def get_native_dev():
        if dev_box["handle"] is None:
            dev_box["handle"] = agent(
                build_dev_standing_prompt(item, cfg, work_dir, baseline_commit, context_files, lessons, allow_mcp=(offload_transport == "mcp")),
                role=f"Engineer: {story_id}",
                model=models["dev"],
            )
        return dev_box["handle"]

    async def execute_fix(fix_prompt, fix_round=1):
        if direct_ready:
            # Smart Fix session routing: reuse same chat on round 1 if Dev was light; fresh chat on round >= 2 or heavy Dev
            use_fresh_chat = (fix_round >= 2) or dev_session_heavy["flag"] or (gemini_bridge.last_chat_owner != story_id)
            diff_hint = ""
            if use_fresh_chat:
                ds = await asyncio.to_thread(get_diff_context, work_dir, baseline_commit)
                diff_hint = f"\nCurrent workspace diff stat:\n{ds}\n"
            g_fix = await gemini_bridge.ask_with_relay(
                owner_id=story_id,
                task_prompt=(
                    f"Workspace: {str(work_dir).replace(chr(92), '/')}\n{diff_hint}\n{fix_prompt}\n"
                    f"Run targeted unit tests for your fix (outer Python runs full verification). Do NOT run git commit.\n"
                    f"{RELAY_RECEIPT_CONTRACT}"
                ),
                mode="hub_readwrite",
                workspace=work_dir,
                baseline_commit=baseline_commit,
                initial_new_chat=use_fresh_chat,
                allow_relay=True,
                artifact_check_fn=dev_artifact_check,
                log_fn=lambda m: (log(m), telemetry.record_log(m)),
            )
            record_gemini_stats(g_fix)
            if g_fix.get("new_chat_relays", 0) > 0 or g_fix.get("same_chat_continuations", 0) >= 2:
                dev_session_heavy["flag"] = True
            if g_fix.get("escalate"):
                return {"status": "escalate", "escalation_reason": g_fix.get("escalate_reason") or g_fix.get("error", "Escalated")}
            if g_fix["ok"]:
                report["offload_by_phase"]["fix"] = "direct-cli"
                msg = (
                    f"[{story_id}] Direct Gemini Fix finished (0 AGY tokens, fresh={use_fresh_chat}, "
                    f"calls={g_fix['calls']}, same_chat={g_fix['same_chat_continuations']}, relays={g_fix['new_chat_relays']})"
                )
                log(msg)
                telemetry.record_log(msg)
                return {"status": "completed", "summary": g_fix["receipt"][:600]}
            if offload_mode == "always":
                return {"status": "escalate", "escalation_reason": f"Direct Gemini Fix failed: {g_fix['error']}"}
            log(f"[{story_id}] Direct Gemini Fix fallback to native: {g_fix['error']}")

        f_res = await get_native_dev()(fix_prompt + "\nReturn JSON via `finish`.", schema=DEV_SCHEMA)
        if f_res.get("used_ask_gemini"):
            report["used_ask_gemini"] = True
            report["offload_by_phase"]["fix"] = "mcp-agent"
        elif report["offload_by_phase"]["fix"] == "none":
            report["offload_by_phase"]["fix"] = "native"
        return f_res

    resolved_blocking_history = []
    final_deferred = []

    try:
        if mode == "review-and-close":
            enter_phase(f"2. Resume Verify Gate: {story_id}", "resume_verify")
        else:
            enter_phase(f"2. Implement & Verify: {story_id}", "implement")
            dev_done_directly = False
            if direct_ready:
                g_dev = await gemini_bridge.ask_with_relay(
                    owner_id=story_id,
                    task_prompt=build_direct_gemini_dev_prompt(item, cfg, work_dir, context_files, lessons),
                    mode="hub_readwrite",
                    workspace=work_dir,
                    baseline_commit=baseline_commit,
                    initial_new_chat=True,
                    allow_relay=True,
                    artifact_check_fn=dev_artifact_check,
                    log_fn=lambda m: (log(m), telemetry.record_log(m)),
                )
                record_gemini_stats(g_dev)
                if g_dev.get("new_chat_relays", 0) > 0 or g_dev.get("same_chat_continuations", 0) >= 2:
                    dev_session_heavy["flag"] = True
                if g_dev.get("escalate"):
                    report["status"] = "escalated"
                    report["escalation_reason"] = g_dev.get("escalate_reason") or g_dev.get("error", "Escalated")
                    report["elapsed_sec"] = round(time.time() - started, 2)
                    telemetry.flush()
                    return report
                if g_dev["ok"]:
                    report["offload_by_phase"]["dev"] = "direct-cli"
                    dev_done_directly = True
                    if g_dev.get("artifact_accepted") and (cfg.get("verifyCommand") or "").strip():
                        dev_already_verified["ok"] = True
                    msg = (
                        f"[{story_id}] Direct Gemini Dev finished (0 AGY tokens, triage={g_dev.get('triage')}, calls={g_dev['calls']}, "
                        f"polls={g_dev['polls']}, same_chat={g_dev['same_chat_continuations']}, relays={g_dev['new_chat_relays']})"
                    )
                    log(msg)
                    telemetry.record_log(msg)
                elif offload_mode == "always":
                    report["status"] = "escalated"
                    report["escalation_reason"] = f"Direct Gemini Dev failed: {g_dev['error']}"
                    report["elapsed_sec"] = round(time.time() - started, 2)
                    telemetry.flush()
                    return report
                else:
                    log(f"[{story_id}] Direct Gemini Dev fallback to native: {g_dev['error']}")

            if not dev_done_directly:
                dev_res = await get_native_dev()(
                    f"Implement `{story_id}` completely according to the spec and repository guardrails. "
                    f"Run `{cfg['verifyCommand'] or 'project checks'}` and return structured JSON via `finish`.",
                    schema=DEV_SCHEMA,
                )
                if dev_res.get("used_ask_gemini"):
                    report["used_ask_gemini"] = True
                    report["offload_by_phase"]["dev"] = "mcp-agent"
                else:
                    report["offload_by_phase"]["dev"] = "native"
                msg = (
                    f"[{story_id}] Native/MCP Dev status={dev_res['status']} "
                    f"ask_gemini={dev_res.get('used_ask_gemini')} files={len(dev_res.get('files_changed', []))}"
                )
                log(msg)
                telemetry.record_log(msg)
                if dev_res["status"] == "escalate":
                    report["status"] = "escalated"
                    report["escalation_reason"] = dev_res.get("escalation_reason") or dev_res["summary"]
                    report["elapsed_sec"] = round(time.time() - started, 2)
                    telemetry.flush()
                    return report

        report["phase_reached"] = "verify_gate"
        telemetry.flush()
        post_dev_diff = await asyncio.to_thread(measure_diff_size, work_dir, baseline_commit)
        if mode != "review-and-close" and post_dev_diff["files"] == 0:
            msg = f"[{story_id}] Zero-diff guard triggered after Dev (0 files changed); requesting explicit implementation retry."
            log(msg)
            telemetry.record_log(msg)
            retry_out = await execute_fix(
                f"Zero-diff guard: NO files were modified in `{str(work_dir).replace(chr(92), '/')}`.\n"
                f"Re-read the task requirements carefully and apply all required file edits now (hub_readwrite mode), then verify.",
                fix_round=1,
            )
            if retry_out.get("status") == "escalate":
                report["status"] = "escalated"
                report["escalation_reason"] = retry_out.get("escalation_reason") or retry_out.get("summary", "Escalated on zero-diff")
                report["elapsed_sec"] = round(time.time() - started, 2)
                telemetry.flush()
                return report

        if dev_already_verified["ok"]:
            msg = f"[{story_id}] Verify gate already passed during Artifact-First triage; skipping duplicate run."
            log(msg)
            telemetry.record_log(msg)
            gate = {"passed": True, "attempts": 1, "elapsed_sec": 0}
        else:
            gate = await run_verify_gate(cfg, work_dir, story_id, telemetry, fix_fn=execute_fix)
        if not gate.get("passed"):
            report["status"] = "escalated" if gate.get("escalated") else "verify_failed"
            report["escalation_reason"] = gate.get("escalation_reason") or gate.get("error", "Verify failed")
            report["elapsed_sec"] = round(time.time() - started, 2)
            telemetry.flush()
            return report

        # --- Phase 3: Adaptive Fresh-Context Independent Review <-> Fix Loop ---
        diff_stats = await asyncio.to_thread(measure_diff_size, work_dir, baseline_commit)
        use_strict = bool(cfg["defaults"]["strictReview"])
        if not use_strict and cfg["defaults"]["adaptiveRouting"]:
            if (
                diff_stats["files"] >= int(cfg["defaults"]["adaptiveStrictFiles"])
                or diff_stats["lines"] >= int(cfg["defaults"]["adaptiveStrictLines"])
            ):
                use_strict = True
                report["review_routing"] = f"auto-upgraded-3-lens ({diff_stats['files']}f/{diff_stats['lines']}L)"
            else:
                report["review_routing"] = f"single-pro ({diff_stats['files']}f/{diff_stats['lines']}L)"
        else:
            report["review_routing"] = f"{'forced-3-lens' if use_strict else 'single-pro'} ({diff_stats['files']}f/{diff_stats['lines']}L)"

        enter_phase(f"3. Independent Review ({report['review_routing']}): {story_id}", "independent_review")
        passed_review = False
        last_blocking = []

        for round_idx in range(1, max_fix_rounds + 2):
            report["review_rounds"] = round_idx
            telemetry.flush()
            diff_ctx = await asyncio.to_thread(get_diff_context, work_dir, baseline_commit)
            rev = await run_independent_review(
                item, cfg, work_dir, diff_ctx, context_files, lessons, round_num=round_idx, strict_override=use_strict
            )
            msg = (
                f"[{story_id}] Review round {round_idx}: status={rev['status']} "
                f"blocking={len(rev.get('blocking_issues', []))} deferred={len(rev.get('deferred_items', []))}"
            )
            log(msg)
            telemetry.record_log(msg)
            report["last_review_status"] = rev["status"]
            report["blocking_issues"] = rev.get("blocking_issues", [])
            report["deferred_items"] = rev.get("deferred_items", [])
            telemetry.flush()

            if rev["status"] == "escalate":
                report["status"] = "escalated"
                report["escalation_reason"] = rev.get("escalation_reason") or rev["summary"]
                report["elapsed_sec"] = round(time.time() - started, 2)
                telemetry.flush()
                return report

            final_deferred = rev.get("deferred_items", [])
            if rev["status"] == "pass" and not rev.get("blocking_issues"):
                passed_review = True
                report["review_summary"] = rev["summary"]
                break

            last_blocking = rev.get("blocking_issues", [])
            if round_idx > max_fix_rounds:
                break

            resolved_blocking_history.extend(last_blocking)
            report["phase_reached"] = f"fix_round_{round_idx}"
            report["fixed_blocking_count"] += len(last_blocking)
            telemetry.flush()
            issues_json = json.dumps(last_blocking, ensure_ascii=False, indent=2)
            fix_res = await execute_fix(
                f"Independent Review Round {round_idx} found {len(last_blocking)} BLOCKING issue(s).\n"
                f"Fix EVERY blocking issue cleanly and update tests as needed.\n\nBlocking issues:\n{issues_json}",
                fix_round=round_idx,
            )
            if fix_res.get("status") == "escalate":
                report["status"] = "escalated"
                report["escalation_reason"] = fix_res.get("escalation_reason") or fix_res.get("summary", "Escalated")
                report["elapsed_sec"] = round(time.time() - started, 2)
                telemetry.flush()
                return report

            report["phase_reached"] = "verify_gate"
            telemetry.flush()
            gate = await run_verify_gate(cfg, work_dir, story_id, telemetry, fix_fn=execute_fix)
            if not gate.get("passed"):
                report["status"] = "escalated" if gate.get("escalated") else "verify_failed"
                report["escalation_reason"] = gate.get("escalation_reason") or gate.get("error", "Verify failed after fix")
                report["elapsed_sec"] = round(time.time() - started, 2)
                telemetry.flush()
                return report

        if not passed_review:
            report["status"] = "escalated"
            report["escalation_reason"] = (
                f"Review still has {len(last_blocking)} blocking issue(s) after {max_fix_rounds} fix round(s)."
            )
            report["blocking_issues"] = last_blocking
            report["deferred_items"] = final_deferred
            report["elapsed_sec"] = round(time.time() - started, 2)
            telemetry.flush()
            return report
    finally:
        report["elapsed_sec"] = round(time.time() - started, 2)
        if dev_box["handle"] is not None:
            dev_box["handle"] = None

    # --- Phase 4: Closeout, Auto-Lessons & Delivery ---
    enter_phase(f"4. Closeout & Delivery ({'lane' if lane_branch else delivery_mode}): {story_id}", "closeout_commit")
    clerk_res = await agent(
        build_clerk_prompt(item, cfg, work_dir, final_deferred, resolved_blocking_history, delivery_mode, lane_branch=lane_branch),
        schema=CLERK_SCHEMA,
        role=f"Delivery Clerk: {story_id}",
        model=models["clerk"],
    )
    msg = (
        f"[{story_id}] Clerk status={clerk_res['status']} commit={clerk_res.get('commit_hash', '')} "
        f"lessons_added={len(clerk_res.get('lessons_added', []))}"
    )
    log(msg)
    telemetry.record_log(msg)

    if clerk_res["status"] == "escalate":
        report["status"] = "escalated"
        report["escalation_reason"] = clerk_res.get("escalation_reason") or clerk_res["summary"]
    else:
        report["status"] = "done"
        report["commit_hash"] = clerk_res.get("commit_hash", "")
        report["branch_name"] = clerk_res.get("branch_name", lane_branch or "")
        report["lessons_added"] = clerk_res.get("lessons_added", [])
        report["summary"] = clerk_res["summary"]

    report["deferred_items"] = final_deferred
    report["elapsed_sec"] = round(time.time() - started, 2)
    telemetry.flush()
    return report


async def merge_parallel_wave(wave_records, main_root, cfg, telemetry):
    phase("Wave Merge & Integration Verify")
    telemetry.record_log(f"[phase] Merging {len(wave_records)} parallel lane(s)")

    for rec in wave_records:
        branch = rec["branch"]
        item_id = rec["item"]["id"]
        m_res = await asyncio.to_thread(
            run_shell,
            f'git merge --no-ff "{branch}" -m "Merge autopilot lane {item_id}"',
            main_root,
            60,
        )
        if m_res["returncode"] != 0:
            msg = f"[merge] Conflict merging {branch}; invoking Merge Conflict Resolver"
            log(msg)
            telemetry.record_log(msg)
            resolver = await agent(
                f"Resolve git merge conflicts in `{str(main_root).replace(chr(92), '/')}` while merging branch `{branch}` for `{item_id}`.\n"
                f"Preserve both sides' verified changes, complete `git merge --continue` (or `git commit --no-edit`), "
                f"and return JSON via `finish`. Escalate if semantic conflict requires human judgment.",
                schema=MERGE_SCHEMA,
                role=f"Merge Resolver: {item_id}",
                model=cfg["defaults"]["models"]["reviewer"],
            )
            if resolver["status"] == "escalate":
                return {"ok": False, "reason": resolver.get("escalation_reason") or resolver["summary"]}
        else:
            telemetry.record_log(f"[merge] Cleanly merged {branch}")

    verify_cmd = (cfg.get("verifyCommand") or "").strip()
    if verify_cmd:
        v_res = await asyncio.to_thread(run_shell, verify_cmd, main_root, 600)
        telemetry.record_log(f"[merge] Post-merge integration verify: rc={v_res['returncode']} ({v_res['elapsed_sec']}s)")
        if v_res["returncode"] != 0:
            return {
                "ok": False,
                "reason": "Post-merge integration verify failed: " + tail_text(v_res["stdout"] + "\n" + v_res["stderr"], 2500),
            }
    return {"ok": True}


# ---------------------------------------------------------------------------
# Entry Point
# ---------------------------------------------------------------------------

runtime_args = dict(args or {})
workspace_root = Path(WORKSPACES[0]) if WORKSPACES else Path.cwd()
cfg = load_config(workspace_root, runtime_args)
task_source, work_items = resolve_work_items(workspace_root, cfg, runtime_args)
context_files = discover_context_files(workspace_root, cfg)
lessons = load_lessons(workspace_root, cfg) if cfg["defaults"]["lessonsEnabled"] else []
waves = schedule_dag_waves(
    work_items,
    parallel_lanes=bool(cfg["defaults"]["parallelLanes"]),
    max_parallel=int(cfg["defaults"]["maxParallel"]),
)

allow_dirty = bool(runtime_args.get("allow_dirty", False))
dry_run = bool(runtime_args.get("dry_run", False))
dirty_files = check_git_dirty(workspace_root)

if dry_run:
    telemetry_preview = LiveTelemetry(workspace_root, cfg, task_source, work_items, waves, runtime_args)
    telemetry_preview.state["status"] = "dry_run"
    telemetry_preview.state["lessons_loaded_count"] = len(lessons)
    telemetry_preview.flush()
    bridge_preview = DirectGeminiBridge(workspace_root, cfg)
    plan = {
        "status": "dry_run",
        "engine_version": "2.2",
        "workspace": str(workspace_root),
        "project": cfg["projectName"],
        "workflow_type": cfg["workflowType"],
        "task_source": task_source,
        "mode": cfg["defaults"]["mode"],
        "spec_style": cfg["defaults"]["specStyle"],
        "delivery_mode": cfg["defaults"]["deliveryMode"],
        "offload_mode": cfg["defaults"]["offloadMode"],
        "offload_transport": cfg["defaults"]["offloadTransport"],
        "direct_cli_cmd": bridge_preview.base_cmd,
        "relay_policy": {
            "same_chat_continuations": cfg["defaults"]["sameChatContinuations"],
            "new_chat_relays": cfg["defaults"]["newChatRelays"],
            "gemini_timeout_sec": cfg["defaults"]["geminiTimeoutSec"],
            "gemini_poll_wait_sec": cfg["defaults"]["geminiPollWaitSec"],
            "gemini_max_polls": cfg["defaults"]["geminiMaxPolls"],
        },
        "adaptive_routing": cfg["defaults"]["adaptiveRouting"],
        "parallel_lanes": cfg["defaults"]["parallelLanes"],
        "max_parallel": cfg["defaults"]["maxParallel"],
        "strict_review": cfg["defaults"]["strictReview"],
        "verify_command": cfg["verifyCommand"],
        "context_files": context_files,
        "lessons_loaded_count": len(lessons),
        "models": cfg["defaults"]["models"],
        "budget": cfg["defaults"]["budget"],
        "dashboard_enabled": cfg["defaults"]["dashboard"],
        "state_file": str(telemetry_preview.state_path),
        "dirty_files": dirty_files,
        "waves": telemetry_preview.state["waves"],
        "work_items": work_items,
    }
    log("V2.1 dry run complete (0 tokens spent)")
    print(json.dumps(plan, ensure_ascii=False, indent=2))
elif dirty_files and not allow_dirty and cfg["defaults"]["mode"] not in ("review-only", "review-and-close"):
    blocked = {
        "status": "blocked_dirty_tree",
        "message": "Workspace has uncommitted changes. Commit/stash first or pass allow_dirty=true.",
        "dirty_files": dirty_files,
    }
    log(f"Halted: dirty working tree ({len(dirty_files)} file(s))")
    print(json.dumps(blocked, ensure_ascii=False, indent=2))
elif not work_items:
    empty = {
        "status": "no_work_items",
        "task_source": task_source,
        "message": "No matching pending stories or tasks found.",
    }
    log("No work items to execute.")
    print(json.dumps(empty, ensure_ascii=False, indent=2))
else:
    telemetry = LiveTelemetry(workspace_root, cfg, task_source, work_items, waves, runtime_args)
    telemetry.state["lessons_loaded_count"] = len(lessons)
    gemini_bridge = DirectGeminiBridge(workspace_root, cfg)
    dashboard_url = ""
    if cfg["defaults"]["dashboard"]:
        dashboard_url = telemetry.start_dashboard(cfg["defaults"]["dashboardPort"])
        log(f"Mission Control V2.1 live at {dashboard_url} (state: {telemetry.state_path})")
        telemetry.record_log(f"Dashboard V2.1 started at {dashboard_url}")

    budget = cfg["defaults"]["budget"]
    budget_kwargs = {}
    if budget.get("maxSeconds"):
        budget_kwargs["max_seconds"] = int(budget["maxSeconds"])
    if budget.get("maxAgents"):
        budget_kwargs["max_agents"] = int(budget["maxAgents"])
    if budget.get("maxTokens"):
        budget_kwargs["max_tokens"] = int(budget["maxTokens"])

    run_started = time.time()
    item_reports = telemetry.state["results"]
    batch_state = {"overall_status": "completed", "halt_reason": ""}

    async def execute_waves(scope):
        for w_idx, wave in enumerate(waves):
            if w_idx > 0 and telemetry.is_pause_requested():
                batch_state["overall_status"] = "paused"
                batch_state["halt_reason"] = f"Gracefully paused before Wave {w_idx + 1} via dashboard/pause.flag."
                log(batch_state["halt_reason"])
                telemetry.record_log(batch_state["halt_reason"])
                break

            telemetry.state["current_wave"] = w_idx + 1
            telemetry.state["waves"][w_idx]["status"] = "running"
            telemetry.flush()

            # Wave-level shared Direct Gemini bridge preflight (avoids redundant per-lane --status)
            wave_direct_ready = False
            offload_mode = cfg["defaults"]["offloadMode"]
            offload_transport = cfg["defaults"]["offloadTransport"]
            if offload_mode in ("auto", "always") and offload_transport == "direct" and cfg["defaults"]["mode"] != "review-only":
                st = await gemini_bridge.status()
                wave_direct_ready = bool(st.get("ok"))
                msg = f"[wave {w_idx + 1}] Shared Direct Gemini CLI preflight: ok={wave_direct_ready} (tasksDir={st.get('tasksDir', 'n/a')})"
                log(msg)
                telemetry.record_log(msg)
                if offload_mode == "always" and not wave_direct_ready:
                    telemetry.state["waves"][w_idx]["status"] = "escalated"
                    batch_state["overall_status"] = "escalated"
                    batch_state["halt_reason"] = f"offload_mode=always (direct) but bridge status returned ok=false: {st.get('error') or st.get('ui')}"
                    break

            current_lessons = load_lessons(workspace_root, cfg) if cfg["defaults"]["lessonsEnabled"] else []
            telemetry.state["lessons_loaded_count"] = len(current_lessons)

            if len(wave) == 1:
                item = wave[0]
                rep = {}
                item_reports.append(rep)
                await process_work_item(
                    item, cfg, workspace_root, context_files, current_lessons, telemetry, gemini_bridge,
                    direct_ready=wave_direct_ready, report_out=rep
                )
                if rep.get("status") not in ("done", "pass"):
                    telemetry.state["waves"][w_idx]["status"] = rep.get("status", "failed")
                    batch_state["overall_status"] = rep.get("status", "failed")
                    batch_state["halt_reason"] = rep.get("escalation_reason", "")
                    break
                telemetry.state["waves"][w_idx]["status"] = "done"
            else:
                lane_records = []
                try:
                    for it in wave:
                        wt_path, branch = await asyncio.to_thread(
                            create_lane_worktree, workspace_root, telemetry.runtime_dir, it["id"], telemetry.slug
                        )
                        rep = {}
                        item_reports.append(rep)
                        lane_records.append({"item": it, "wt_path": wt_path, "branch": branch, "rep": rep})

                    telemetry.record_log(
                        f"[wave {w_idx + 1}] Launching {len(lane_records)} parallel worktree lanes: "
                        + ", ".join(r["item"]["id"] for r in lane_records)
                    )

                    await parallel(
                        lane_records,
                        lambda rec: process_work_item(
                            rec["item"],
                            cfg,
                            rec["wt_path"],
                            context_files,
                            current_lessons,
                            telemetry,
                            gemini_bridge,
                            direct_ready=wave_direct_ready,
                            report_out=rec["rep"],
                            lane_branch=rec["branch"],
                        ),
                    )

                    failed_lanes = [r for r in lane_records if r["rep"].get("status") not in ("done", "pass")]
                    if failed_lanes:
                        first_fail = failed_lanes[0]
                        telemetry.state["waves"][w_idx]["status"] = first_fail["rep"].get("status", "failed")
                        batch_state["overall_status"] = first_fail["rep"].get("status", "failed")
                        batch_state["halt_reason"] = first_fail["rep"].get("escalation_reason", "Parallel lane failed")
                        break

                    merge_res = await merge_parallel_wave(lane_records, workspace_root, cfg, telemetry)
                    if not merge_res["ok"]:
                        telemetry.state["waves"][w_idx]["status"] = "escalated"
                        batch_state["overall_status"] = "escalated"
                        batch_state["halt_reason"] = merge_res["reason"]
                        break
                    telemetry.state["waves"][w_idx]["status"] = "done"
                finally:
                    for rec in lane_records:
                        await asyncio.to_thread(
                            remove_lane_worktree,
                            workspace_root,
                            rec["wt_path"],
                            rec["branch"],
                            delete_branch=(telemetry.state["waves"][w_idx]["status"] == "done"),
                        )

            telemetry.flush()

    try:
        if budget_kwargs:
            await with_budget(execute_waves, **budget_kwargs)
        else:
            await execute_waves(None)
    except BudgetExceeded as exc:
        batch_state["overall_status"] = "budget_exceeded"
        batch_state["halt_reason"] = str(exc)
        for rep in item_reports:
            if rep.get("status") == "in_progress":
                rep["status"] = "budget_exceeded"
                rep["escalation_reason"] = str(exc)
        log(f"BudgetExceeded: {exc}")
        telemetry.record_log(f"BudgetExceeded: {exc}")
    finally:
        usage = tokens_used()
        telemetry.state["status"] = batch_state["overall_status"]
        telemetry.state["halt_reason"] = batch_state["halt_reason"]
        telemetry.state["tokens"] = usage
        telemetry.flush()
        telemetry.stop_dashboard()

    final_summary = {
        "status": batch_state["overall_status"],
        "engine_version": "2.2",
        "halt_reason": batch_state["halt_reason"],
        "project": cfg["projectName"],
        "task_source": task_source,
        "mode": cfg["defaults"]["mode"],
        "delivery_mode": cfg["defaults"]["deliveryMode"],
        "offload_mode": cfg["defaults"]["offloadMode"],
        "offload_transport": cfg["defaults"]["offloadTransport"],
        "direct_gemini_calls": telemetry.state["direct_gemini_calls"],
        "same_chat_continuations": telemetry.state["same_chat_continuations"],
        "new_chat_relays": telemetry.state["new_chat_relays"],
        "artifact_accepted_count": telemetry.state["artifact_accepted_count"],
        "delivery_retries": telemetry.state["delivery_retries"],
        "awaiting_approval": telemetry.state["awaiting_approval"],
        "parallel_lanes": cfg["defaults"]["parallelLanes"],
        "waves": telemetry.state["waves"],
        "dashboard_url": dashboard_url,
        "state_file": str(telemetry.state_path),
        "elapsed_sec": round(time.time() - run_started, 2),
        "tokens": usage,
        "results": item_reports,
    }
    log(
        f"Dev Autopilot V2.2 finished: status={batch_state['overall_status']}, "
        f"direct_gemini_calls={telemetry.state['direct_gemini_calls']}, "
        f"artifact_accepted={telemetry.state['artifact_accepted_count']}, "
        f"delivery_retries={telemetry.state['delivery_retries']}, "
        f"same_chat={telemetry.state['same_chat_continuations']}, relays={telemetry.state['new_chat_relays']}, "
        f"elapsed={final_summary['elapsed_sec']}s, total_tokens={usage.get('total_tokens', 0)}"
    )
    print(json.dumps(final_summary, ensure_ascii=False, indent=2))
