"""Lean 4 verification bridge — runs lean/lake and produces TrustSignals."""

from __future__ import annotations

import asyncio
import re
import tempfile
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from trust_graph.models.claim import _new_id, _utcnow
from trust_graph.models.trust import SignalType, TrustSignal


# ---------------------------------------------------------------------------
# Domain models
# ---------------------------------------------------------------------------


class LeanProject(BaseModel):
    """Configuration for a Lake-based Lean 4 project."""

    path: str
    lake_env: dict = Field(default_factory=dict)
    toolchain: str = "leanprover/lean4:v4.15.0"


class LeanError(BaseModel):
    """A single diagnostic from the Lean elaborator."""

    line: int
    column: int
    message: str
    severity: Literal["error", "warning", "info"] = "error"


class LeanVerificationResult(BaseModel):
    """Outcome of running lean/lake on a piece of Lean 4 code."""

    success: bool
    file_path: str
    errors: list[LeanError] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    elapsed_ms: float
    lean_version: str | None = None


class LeanCheckRequest(BaseModel):
    """Request to verify a formal proof attached to a claim."""

    claim_id: str
    formal_code: str
    project: LeanProject | None = None
    dependencies: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Error-line pattern: "file.lean:5:2: error: unknown identifier 'foo'"
# ---------------------------------------------------------------------------

_DIAG_RE = re.compile(
    r"^(?P<file>[^:]+):(?P<line>\d+):(?P<col>\d+):\s*"
    r"(?P<severity>error|warning|info):\s*(?P<msg>.+)$"
)

_LEAN_VERSION_RE = re.compile(r"Lean \(version (?P<ver>[^\)]+)\)")

_TIMEOUT_SECONDS = 60


# ---------------------------------------------------------------------------
# Bridge
# ---------------------------------------------------------------------------


class LeanBridge:
    """Async bridge to the lean / lake executables."""

    def __init__(
        self,
        lean_path: str = "lean",
        lake_path: str = "lake",
    ) -> None:
        self._lean_path = lean_path
        self._lake_path = lake_path

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    async def check_available(self) -> bool:
        """Return True if the lean executable is reachable."""
        try:
            proc = await asyncio.create_subprocess_exec(
                self._lean_path,
                "--version",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            await asyncio.wait_for(proc.communicate(), timeout=10)
            return proc.returncode == 0
        except (FileNotFoundError, asyncio.TimeoutError, OSError):
            return False

    async def verify_code(
        self,
        code: str,
        project: LeanProject | None = None,
    ) -> LeanVerificationResult:
        """Write code to a temp file, run lean (or lake build), parse output."""
        import time

        tmp_dir = tempfile.mkdtemp()
        tmp_path = Path(tmp_dir)
        lean_file = tmp_path / "Verify.lean"
        lean_file.write_text(code, encoding="utf-8")

        try:
            start = time.monotonic()

            if project is not None:
                from trust_graph.lean.templates import generate_lakefile

                lakefile = tmp_path / "lakefile.lean"
                lakefile.write_text(generate_lakefile(project), encoding="utf-8")
                toolchain_file = tmp_path / "lean-toolchain"
                toolchain_file.write_text(project.toolchain, encoding="utf-8")
                cmd = [self._lake_path, "build"]
                cwd = str(tmp_path)
            else:
                cmd = [self._lean_path, str(lean_file)]
                cwd = str(tmp_path)

            try:
                proc = await asyncio.create_subprocess_exec(
                    *cmd,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE,
                    cwd=cwd,
                )
                stdout_bytes, stderr_bytes = await asyncio.wait_for(
                    proc.communicate(), timeout=_TIMEOUT_SECONDS
                )
            except asyncio.TimeoutError:
                try:
                    proc.kill()
                except ProcessLookupError:
                    pass
                elapsed = (time.monotonic() - start) * 1000
                return LeanVerificationResult(
                    success=False,
                    file_path=str(lean_file),
                    errors=[
                        LeanError(
                            line=0,
                            column=0,
                            message="Verification timed out after 60 seconds",
                            severity="error",
                        )
                    ],
                    elapsed_ms=elapsed,
                )

            elapsed = (time.monotonic() - start) * 1000
            stderr_text = stderr_bytes.decode("utf-8", errors="replace")
            stdout_text = stdout_bytes.decode("utf-8", errors="replace")
            combined = stderr_text + stdout_text

            errors, warnings = self._parse_lean_output(combined)
            success = proc.returncode == 0 and not errors

            lean_version: str | None = None
            ver_match = _LEAN_VERSION_RE.search(combined)
            if ver_match:
                lean_version = ver_match.group("ver")

            return LeanVerificationResult(
                success=success,
                file_path=str(lean_file),
                errors=errors,
                warnings=warnings,
                elapsed_ms=round(elapsed, 2),
                lean_version=lean_version,
            )
        finally:
            import shutil

            shutil.rmtree(tmp_dir, ignore_errors=True)

    async def verify_claim(
        self,
        request: LeanCheckRequest,
    ) -> tuple[LeanVerificationResult, TrustSignal | None]:
        """Verify a claim's formal code and produce a TrustSignal."""
        result = await self.verify_code(request.formal_code, request.project)

        if result.success:
            signal = TrustSignal(
                id=_new_id(),
                claim_id=request.claim_id,
                signal_type=SignalType.FORMAL_PROOF,
                source="lean4-bridge",
                confidence=1.0,
                evidence=f"Lean 4 verification passed in {result.elapsed_ms:.1f} ms",
                timestamp=_utcnow(),
            )
        else:
            error_summary = "; ".join(
                f"L{e.line}:{e.column} {e.message}" for e in result.errors[:5]
            )
            signal = TrustSignal(
                id=_new_id(),
                claim_id=request.claim_id,
                signal_type=SignalType.FORMAL_PROOF,
                source="lean4-bridge",
                confidence=0.0,
                evidence=error_summary or "Lean 4 verification failed",
                timestamp=_utcnow(),
            )

        return result, signal

    # ------------------------------------------------------------------
    # Parsing
    # ------------------------------------------------------------------

    def _parse_lean_output(
        self, stderr: str
    ) -> tuple[list[LeanError], list[str]]:
        """Parse Lean diagnostic output into errors and warning strings."""
        errors: list[LeanError] = []
        warnings: list[str] = []

        for raw_line in stderr.splitlines():
            line = raw_line.strip()
            if not line:
                continue
            m = _DIAG_RE.match(line)
            if m:
                sev = m.group("severity")
                lean_error = LeanError(
                    line=int(m.group("line")),
                    column=int(m.group("col")),
                    message=m.group("msg").strip(),
                    severity=sev,  # type: ignore[arg-type]
                )
                if sev == "error":
                    errors.append(lean_error)
                else:
                    warnings.append(line)
            # Lines that don't match the diagnostic pattern are skipped
            # (they are continuation lines of multi-line messages)

        return errors, warnings
