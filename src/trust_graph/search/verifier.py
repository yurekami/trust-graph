"""Verifier interface for the Construction Search engine.

Executes candidate programs in a restricted sandbox and scores their output.
Inspired by FunSearch: the verifier is the cheap check, the LLM is the mutator.
"""

from __future__ import annotations

import asyncio
import io
import math
import time
from contextlib import redirect_stdout
from typing import Any

from pydantic import BaseModel, Field


class VerifierResult(BaseModel):
    """Outcome of running a candidate program through the verifier."""

    passed: bool
    score: float
    details: str
    execution_time_ms: float


# Safe builtins exposed inside the sandbox — math + itertools, no I/O or imports.
_SAFE_BUILTINS: dict[str, Any] = {
    "__builtins__": {
        "abs": abs,
        "all": all,
        "any": any,
        "bin": bin,
        "bool": bool,
        "divmod": divmod,
        "enumerate": enumerate,
        "filter": filter,
        "float": float,
        "frozenset": frozenset,
        "getattr": getattr,
        "hasattr": hasattr,
        "hex": hex,
        "int": int,
        "isinstance": isinstance,
        "len": len,
        "list": list,
        "map": map,
        "max": max,
        "min": min,
        "oct": oct,
        "pow": pow,
        "print": print,
        "range": range,
        "repr": repr,
        "reversed": reversed,
        "round": round,
        "set": set,
        "slice": slice,
        "sorted": sorted,
        "str": str,
        "sum": sum,
        "tuple": tuple,
        "type": type,
        "zip": zip,
        "True": True,
        "False": False,
        "None": None,
    },
    "math": math,
}

try:
    import itertools

    _SAFE_BUILTINS["itertools"] = itertools
except ImportError:
    pass


class SafeExecutor:
    """Execute arbitrary Python code strings in a restricted sandbox."""

    def execute(self, code: str, timeout_seconds: float = 5.0) -> dict[str, Any]:
        """Run *code* in a sandboxed globals dict with a wall-clock timeout.

        Returns a dict with keys:
          success : bool
          result  : the value of the ``RESULT`` variable if set, else None
          stdout  : captured standard output
          error   : error message string or None
        """
        buf = io.StringIO()
        sandbox: dict[str, Any] = dict(_SAFE_BUILTINS)

        result_holder: dict[str, Any] = {"success": False, "result": None, "stdout": "", "error": None}

        def _run() -> None:
            try:
                with redirect_stdout(buf):
                    exec(code, sandbox)  # noqa: S102
                result_holder["success"] = True
                result_holder["result"] = sandbox.get("RESULT", None)
                result_holder["stdout"] = buf.getvalue()
            except Exception as exc:
                result_holder["error"] = f"{type(exc).__name__}: {exc}"
                result_holder["stdout"] = buf.getvalue()

        import threading

        thread = threading.Thread(target=_run, daemon=True)
        thread.start()
        thread.join(timeout=timeout_seconds)

        if thread.is_alive():
            return {
                "success": False,
                "result": None,
                "stdout": buf.getvalue(),
                "error": f"Execution timed out after {timeout_seconds}s",
            }

        return result_holder


class Verifier:
    """Abstract-ish base verifier.

    Subclass and override ``_check(result)`` to implement domain logic,
    or use :meth:`from_function` to build one from a check-function string.
    """

    def __init__(self, name: str, description: str) -> None:
        self.name = name
        self.description = description
        self._executor = SafeExecutor()

    async def verify(self, program: str) -> VerifierResult:
        """Execute *program* in the sandbox and apply the domain check.

        The program should set a top-level ``RESULT = ...`` variable.
        Timing covers execution + check.
        """
        start = time.perf_counter()

        exec_out = await asyncio.get_event_loop().run_in_executor(
            None, self._executor.execute, program
        )

        if not exec_out["success"]:
            elapsed = (time.perf_counter() - start) * 1000
            return VerifierResult(
                passed=False,
                score=0.0,
                details=exec_out["error"] or "Unknown execution error",
                execution_time_ms=round(elapsed, 2),
            )

        result_value = exec_out["result"]
        try:
            passed, score, details = self._check(result_value, exec_out["stdout"])
        except Exception as exc:
            passed, score, details = False, 0.0, f"Check error: {exc}"

        elapsed = (time.perf_counter() - start) * 1000
        return VerifierResult(
            passed=passed,
            score=float(score),
            details=details,
            execution_time_ms=round(elapsed, 2),
        )

    def _check(self, result: Any, stdout: str) -> tuple[bool, float, str]:
        """Override in subclasses.  Default: pass if RESULT is truthy, score 1."""
        if result is not None and result is not False:
            return True, 1.0, f"RESULT={result!r}"
        return False, 0.0, "No RESULT variable set or RESULT is falsy"

    @classmethod
    def from_function(cls, name: str, check_fn: str) -> Verifier:
        """Create a Verifier from a Python function string.

        *check_fn* must define a function named ``check`` with signature::

            def check(result, stdout: str) -> tuple[bool, float, str]: ...

        Example::

            check_fn = '''
            def check(result, stdout):
                if isinstance(result, int) and result > 0:
                    return True, min(1.0, result / 100), f"score={result}"
                return False, 0.0, "not a positive int"
            '''
        """
        sandbox: dict[str, Any] = dict(_SAFE_BUILTINS)
        try:
            exec(check_fn, sandbox)  # noqa: S102
        except Exception as exc:
            raise ValueError(f"Failed to compile check_fn: {exc}") from exc

        if "check" not in sandbox or not callable(sandbox["check"]):
            raise ValueError("check_fn must define a callable named 'check'")

        check_callable = sandbox["check"]

        verifier = cls(name=name, description=f"from_function: {name}")

        def _check(result: Any, stdout: str) -> tuple[bool, float, str]:
            return check_callable(result, stdout)

        verifier._check = _check  # type: ignore[method-assign]
        return verifier
