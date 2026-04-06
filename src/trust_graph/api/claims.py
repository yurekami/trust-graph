"""Claim & Entity endpoints."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel

from trust_graph.models.claim import (
    Claim,
    ClaimStatus,
    Entity,
    EntityType,
)

router = APIRouter(prefix="/api", tags=["claims"])


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------


class CreateEntityRequest(BaseModel):
    type: EntityType
    name: str
    description: str
    formal_statement: str | None = None
    source_paper: str | None = None
    tags: list[str] = []


class CreateClaimRequest(BaseModel):
    entity_id: str
    statement: str
    formal_statement: str | None = None
    status: ClaimStatus = ClaimStatus.PROPOSED
    depends_on: list[str] = []
    metadata: dict = {}


# ---------------------------------------------------------------------------
# Entity endpoints
# ---------------------------------------------------------------------------


@router.post("/entities", response_model=Entity, status_code=201)
async def create_entity(body: CreateEntityRequest, request: Request) -> Entity:
    entity = Entity(
        type=body.type,
        name=body.name,
        description=body.description,
        formal_statement=body.formal_statement,
        source_paper=body.source_paper,
        tags=list(body.tags),
    )
    return await request.app.state.engine.add_entity(entity)


@router.get("/entities/search", response_model=list[Entity])
async def search_entities(
    request: Request,
    q: Annotated[str, Query(description="Search query")] = "",
) -> list[Entity]:
    return await request.app.state.engine.search_entities(q)


@router.get("/entities", response_model=list[Entity])
async def list_entities(
    request: Request,
    type: Annotated[EntityType | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
) -> list[Entity]:
    return await request.app.state.engine.list_entities(
        type_filter=type,
        limit=limit,
    )


@router.get("/entities/{id}", response_model=Entity)
async def get_entity(id: str, request: Request) -> Entity:
    entity = await request.app.state.engine.get_entity(id)
    if entity is None:
        raise HTTPException(status_code=404, detail=f"Entity {id!r} not found")
    return entity


# ---------------------------------------------------------------------------
# Claim endpoints
# ---------------------------------------------------------------------------


@router.post("/claims", response_model=Claim, status_code=201)
async def create_claim(body: CreateClaimRequest, request: Request) -> Claim:
    claim = Claim(
        entity_id=body.entity_id,
        statement=body.statement,
        formal_statement=body.formal_statement,
        status=body.status,
        depends_on=list(body.depends_on),
        metadata=dict(body.metadata),
    )
    return await request.app.state.engine.add_claim(claim)


@router.get("/claims", response_model=list[Claim])
async def list_claims(
    request: Request,
    entity_id: Annotated[str | None, Query()] = None,
    status: Annotated[ClaimStatus | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
) -> list[Claim]:
    return await request.app.state.engine.list_claims(
        entity_id=entity_id,
        status=status,
        limit=limit,
    )


@router.get("/claims/{id}", response_model=Claim)
async def get_claim(id: str, request: Request) -> Claim:
    claim = await request.app.state.engine.get_claim(id)
    if claim is None:
        raise HTTPException(status_code=404, detail=f"Claim {id!r} not found")
    return claim
