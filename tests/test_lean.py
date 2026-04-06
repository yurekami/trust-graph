"""Tests for the Lean 4 verification bridge."""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from trust_graph.lean.bridge import (
    LeanBridge,
    LeanCheckRequest,
    LeanError,
    LeanProject,
    LeanVerificationResult,
)
from trust_graph.lean.templates import (
    LEAN_HEADER,
    generate_lakefile,
    wrap_check,
    wrap_definition,
    wrap_theorem,
)
from trust_graph.models.trust import SignalType


# ---------------------------------------------------------------------------
# Model construction
# ---------------------------------------------------------------------------


def test_lean_error_construction():
    err = LeanError(line=5, column=2, message="unknown identifier 'foo'", severity="error")
    assert err.line == 5
    assert err.column == 2
    assert err.message == "unknown identifier 'foo'"
    assert err.severity == "error"


def test_lean_error_default_severity():
    err = LeanError(line=1, column=0, message="something")
    assert err.severity == "error"


def test_lean_verification_result_success():
    result = LeanVerificationResult(
        success=True,
        file_path="/tmp/Verify.lean",
        errors=[],
        warnings=[],
        elapsed_ms=42.5,
        lean_version="4.15.0",
    )
    assert result.success is True
    assert result.errors == []
    assert result.elapsed_ms == 42.5
    assert result.lean_version == "4.15.0"


def test_lean_verification_result_failure():
    err = LeanError(line=3, column=1, message="type mismatch", severity="error")
    result = LeanVerificationResult(
        success=False,
        file_path="/tmp/Verify.lean",
        errors=[err],
        elapsed_ms=100.0,
    )
    assert result.success is False
    assert len(result.errors) == 1
    assert result.lean_version is None


def test_lean_project_defaults():
    proj = LeanProject(path="/some/path")
    assert proj.toolchain == "leanprover/lean4:v4.15.0"
    assert proj.lake_env == {}


def test_lean_check_request_defaults():
    req = LeanCheckRequest(claim_id="abc123", formal_code="theorem foo : True := trivial")
    assert req.project is None
    assert req.dependencies == []


# ---------------------------------------------------------------------------
# _parse_lean_output
# ---------------------------------------------------------------------------


def test_parse_lean_output_error():
    bridge = LeanBridge()
    stderr = "test.lean:5:2: error: unknown identifier 'foo'"
    errors, warnings = bridge._parse_lean_output(stderr)
    assert len(errors) == 1
    assert errors[0].line == 5
    assert errors[0].column == 2
    assert "unknown identifier" in errors[0].message
    assert errors[0].severity == "error"
    assert warnings == []


def test_parse_lean_output_warning():
    bridge = LeanBridge()
    stderr = "test.lean:10:0: warning: unused variable"
    errors, warnings = bridge._parse_lean_output(stderr)
    assert errors == []
    assert len(warnings) == 1
    assert "unused variable" in warnings[0]


def test_parse_lean_output_mixed():
    bridge = LeanBridge()
    stderr = (
        "test.lean:5:2: error: unknown identifier 'foo'\n"
        "test.lean:10:0: warning: unused variable\n"
        "test.lean:15:4: error: type mismatch"
    )
    errors, warnings = bridge._parse_lean_output(stderr)
    assert len(errors) == 2
    assert len(warnings) == 1
    assert errors[0].line == 5
    assert errors[1].line == 15


def test_parse_lean_output_empty():
    bridge = LeanBridge()
    errors, warnings = bridge._parse_lean_output("")
    assert errors == []
    assert warnings == []


def test_parse_lean_output_ignores_non_diagnostic_lines():
    bridge = LeanBridge()
    stderr = (
        "Building project...\n"
        "test.lean:3:0: error: expected token\n"
        "continuation of message\n"
    )
    errors, warnings = bridge._parse_lean_output(stderr)
    assert len(errors) == 1
    assert errors[0].line == 3


# ---------------------------------------------------------------------------
# Templates
# ---------------------------------------------------------------------------


def test_lean_header_contains_mathlib():
    assert "import Mathlib" in LEAN_HEADER


def test_wrap_theorem_produces_lean_syntax():
    result = wrap_theorem(
        name="my_theorem",
        statement="∀ n : Nat, n + 0 = n",
        proof="intro n; ring",
    )
    assert "theorem my_theorem" in result
    assert "∀ n : Nat, n + 0 = n" in result
    assert "intro n; ring" in result
    assert result.strip().startswith("theorem")


def test_wrap_definition_produces_lean_syntax():
    result = wrap_definition(
        name="myDef",
        type_sig="Nat",
        body="42",
    )
    assert "def myDef" in result
    assert "Nat" in result
    assert "42" in result
    assert result.strip().startswith("def")


def test_wrap_check_produces_hash_check():
    result = wrap_check("Nat.add_comm")
    assert "#check" in result
    assert "Nat.add_comm" in result


def test_generate_lakefile_contains_mathlib():
    proj = LeanProject(path="/proj")
    lakefile = generate_lakefile(proj)
    assert "require mathlib" in lakefile
    assert "mathlib4" in lakefile
    assert "import Lake" in lakefile


def test_generate_lakefile_with_env():
    proj = LeanProject(path="/proj", lake_env={"FOO": "bar"})
    lakefile = generate_lakefile(proj)
    assert "FOO" in lakefile
    assert "bar" in lakefile


# ---------------------------------------------------------------------------
# LeanBridge.verify_code — mocked subprocess
# ---------------------------------------------------------------------------


def _make_process(returncode: int, stdout: bytes = b"", stderr: bytes = b"") -> MagicMock:
    proc = MagicMock()
    proc.returncode = returncode
    proc.communicate = AsyncMock(return_value=(stdout, stderr))
    proc.kill = MagicMock()
    return proc


@pytest.mark.asyncio
async def test_verify_code_success():
    proc = _make_process(returncode=0, stdout=b"", stderr=b"")
    with patch("asyncio.create_subprocess_exec", return_value=proc):
        bridge = LeanBridge()
        result = await bridge.verify_code("theorem foo : True := trivial")
    assert result.success is True
    assert result.errors == []


@pytest.mark.asyncio
async def test_verify_code_failure_with_error():
    stderr = b"Verify.lean:1:0: error: unknown identifier 'foo'"
    proc = _make_process(returncode=1, stderr=stderr)
    with patch("asyncio.create_subprocess_exec", return_value=proc):
        bridge = LeanBridge()
        result = await bridge.verify_code("def broken := foo")
    assert result.success is False
    assert len(result.errors) >= 1
    assert result.errors[0].severity == "error"


@pytest.mark.asyncio
async def test_verify_code_returns_elapsed_ms():
    proc = _make_process(returncode=0)
    with patch("asyncio.create_subprocess_exec", return_value=proc):
        bridge = LeanBridge()
        result = await bridge.verify_code("#check Nat")
    assert result.elapsed_ms >= 0.0


# ---------------------------------------------------------------------------
# LeanBridge.verify_claim — TrustSignal output
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_verify_claim_success_produces_confidence_1():
    proc = _make_process(returncode=0)
    with patch("asyncio.create_subprocess_exec", return_value=proc):
        bridge = LeanBridge()
        req = LeanCheckRequest(
            claim_id="claim-abc",
            formal_code="theorem trivially_true : True := trivial",
        )
        result, signal = await bridge.verify_claim(req)
    assert result.success is True
    assert signal is not None
    assert signal.claim_id == "claim-abc"
    assert signal.signal_type == SignalType.FORMAL_PROOF
    assert signal.confidence == 1.0


@pytest.mark.asyncio
async def test_verify_claim_failure_produces_confidence_0():
    stderr = b"Verify.lean:1:0: error: unknown identifier 'bad'"
    proc = _make_process(returncode=1, stderr=stderr)
    with patch("asyncio.create_subprocess_exec", return_value=proc):
        bridge = LeanBridge()
        req = LeanCheckRequest(
            claim_id="claim-xyz",
            formal_code="def bad := oops",
        )
        result, signal = await bridge.verify_claim(req)
    assert result.success is False
    assert signal is not None
    assert signal.claim_id == "claim-xyz"
    assert signal.signal_type == SignalType.FORMAL_PROOF
    assert signal.confidence == 0.0
    assert signal.evidence is not None
    assert len(signal.evidence) > 0


@pytest.mark.asyncio
async def test_verify_claim_signal_source():
    proc = _make_process(returncode=0)
    with patch("asyncio.create_subprocess_exec", return_value=proc):
        bridge = LeanBridge()
        req = LeanCheckRequest(claim_id="c1", formal_code="#check True")
        _, signal = await bridge.verify_claim(req)
    assert signal is not None
    assert signal.source == "lean4-bridge"
