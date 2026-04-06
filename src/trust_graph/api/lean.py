"""Lean 4 verification endpoints."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from trust_graph.lean.bridge import LeanBridge, LeanCheckRequest, LeanVerificationResult

router = APIRouter(prefix="/api/lean", tags=["lean"])

_bridge = LeanBridge()


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------


class VerifyCodeRequest(BaseModel):
    code: str
    claim_id: str | None = None


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.post("/verify", response_model=LeanVerificationResult)
async def verify_code(body: VerifyCodeRequest) -> LeanVerificationResult:
    """Run Lean 4 verification on the supplied code snippet."""
    return await _bridge.verify_code(body.code)


@router.post("/verify-claim")
async def verify_claim(
    body: LeanCheckRequest,
    request: Request,
) -> dict:
    """Verify a claim's formal code and optionally store the resulting trust signal."""
    result, signal = await _bridge.verify_claim(body)

    stored = False
    if signal is not None:
        engine = getattr(request.app.state, "engine", None)
        if engine is not None:
            try:
                await engine.add_trust_signal(signal)
                stored = True
            except Exception:
                stored = False

    return {
        "result": result.model_dump(),
        "signal": signal.model_dump() if signal else None,
        "signal_stored": stored,
    }


@router.get("/status")
async def lean_status() -> dict:
    """Check whether Lean 4 is available on the host system."""
    available = await _bridge.check_available()
    return {"lean_available": available}
