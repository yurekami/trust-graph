"""Blueprint pipeline endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from trust_graph.pipeline.blueprint import Blueprint, parse_blueprint, validate_blueprint
from trust_graph.pipeline.canonize import CanonizationEntry, CanonizationQueue

router = APIRouter(prefix="/api/blueprints", tags=["blueprints"])

# Module-level in-memory queue (shared across requests in one process)
_queue: CanonizationQueue = CanonizationQueue()


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------


class SubmitBlueprintRequest(BaseModel):
    text: str
    format: str = "markdown"


class BlueprintResponse(BaseModel):
    blueprint: Blueprint
    validation_issues: list[str]
    valid: bool


class FormalizeResponse(BaseModel):
    blueprint_id: str
    status: str
    message: str


class SubmitCanonizationRequest(BaseModel):
    blueprint_id: str
    formal_code: str
    target_library: str = "mathlib"


# ---------------------------------------------------------------------------
# Blueprint endpoints
# ---------------------------------------------------------------------------


@router.post("/", response_model=BlueprintResponse, status_code=201)
async def submit_blueprint(body: SubmitBlueprintRequest) -> BlueprintResponse:
    blueprint = parse_blueprint(body.text, format=body.format)
    issues = validate_blueprint(blueprint)
    return BlueprintResponse(
        blueprint=blueprint,
        validation_issues=issues,
        valid=len(issues) == 0,
    )


@router.post("/{id}/formalize", response_model=FormalizeResponse)
async def formalize_blueprint(id: str) -> FormalizeResponse:
    # Placeholder: real formalization deferred to Formalizer + LLM integration
    return FormalizeResponse(
        blueprint_id=id,
        status="pending",
        message="Formalization queued. LLM integration not yet wired — placeholder result.",
    )


@router.get("/canonization/queue", response_model=list[CanonizationEntry])
async def list_canonization_queue() -> list[CanonizationEntry]:
    return _queue.list_pending()


@router.post(
    "/canonization/submit", response_model=CanonizationEntry, status_code=201
)
async def submit_canonization(body: SubmitCanonizationRequest) -> CanonizationEntry:
    entry = CanonizationEntry(
        blueprint_id=body.blueprint_id,
        formal_code=body.formal_code,
        target_library=body.target_library,
    )
    return _queue.submit(entry)
