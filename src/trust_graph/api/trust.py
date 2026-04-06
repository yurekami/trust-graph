"""Trust signal endpoints."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from trust_graph.models.claim import Provenance, ProvenanceType
from trust_graph.models.trust import SignalType, TrustCloud, TrustSignal

router = APIRouter(prefix="/api", tags=["trust"])


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------


class AddTrustSignalRequest(BaseModel):
    signal_type: SignalType
    source: str
    confidence: float = Field(ge=0.0, le=1.0)
    evidence: str | None = None
    metadata: dict = {}


class AddProvenanceRequest(BaseModel):
    type: ProvenanceType
    agent: str
    method: str
    inputs: list[str] = []
    signature: str | None = None
    metadata: dict = {}


# ---------------------------------------------------------------------------
# Trust signal endpoints
# ---------------------------------------------------------------------------


@router.post("/claims/{claim_id}/signals", response_model=TrustSignal, status_code=201)
async def add_trust_signal(
    claim_id: str,
    body: AddTrustSignalRequest,
    request: Request,
) -> TrustSignal:
    claim = await request.app.state.engine.get_claim(claim_id)
    if claim is None:
        raise HTTPException(status_code=404, detail=f"Claim {claim_id!r} not found")
    signal = TrustSignal(
        claim_id=claim_id,
        signal_type=body.signal_type,
        source=body.source,
        confidence=body.confidence,
        evidence=body.evidence,
        metadata=dict(body.metadata),
    )
    return await request.app.state.engine.add_trust_signal(signal)


@router.get("/claims/{claim_id}/trust", response_model=TrustCloud)
async def get_trust_cloud(claim_id: str, request: Request) -> TrustCloud:
    claim = await request.app.state.engine.get_claim(claim_id)
    if claim is None:
        raise HTTPException(status_code=404, detail=f"Claim {claim_id!r} not found")
    return await request.app.state.engine.get_trust_cloud(claim_id)


@router.post("/claims/{claim_id}/provenance", response_model=Provenance, status_code=201)
async def add_provenance(
    claim_id: str,
    body: AddProvenanceRequest,
    request: Request,
) -> Provenance:
    claim = await request.app.state.engine.get_claim(claim_id)
    if claim is None:
        raise HTTPException(status_code=404, detail=f"Claim {claim_id!r} not found")
    provenance = Provenance(
        type=body.type,
        agent=body.agent,
        method=body.method,
        inputs=list(body.inputs),
        signature=body.signature,
        metadata=dict(body.metadata),
    )
    return await request.app.state.engine.add_provenance(claim_id, provenance)


@router.get("/claims/{claim_id}/dependencies", response_model=list)
async def get_dependencies(claim_id: str, request: Request) -> list:
    claim = await request.app.state.engine.get_claim(claim_id)
    if claim is None:
        raise HTTPException(status_code=404, detail=f"Claim {claim_id!r} not found")
    return await request.app.state.engine.get_dependencies(claim_id)


@router.get("/claims/{claim_id}/dependents", response_model=list)
async def get_dependents(claim_id: str, request: Request) -> list:
    claim = await request.app.state.engine.get_claim(claim_id)
    if claim is None:
        raise HTTPException(status_code=404, detail=f"Claim {claim_id!r} not found")
    return await request.app.state.engine.get_dependents(claim_id)
