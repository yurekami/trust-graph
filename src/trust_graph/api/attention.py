"""Researcher profile and attention recommendation endpoints."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel

from trust_graph.models import AttentionRecommendation, ExpertiseDomain, Researcher

router = APIRouter(prefix="/api/researchers", tags=["researchers"])


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------


class ExpertiseDomainRequest(BaseModel):
    name: str
    keywords: list[str] = []
    confidence: float = 0.5


class CreateResearcherRequest(BaseModel):
    name: str
    affiliation: str | None = None
    interests: list[str] = []
    expertise: list[ExpertiseDomainRequest] = []


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.post("", response_model=Researcher, status_code=201)
async def create_researcher(
    body: CreateResearcherRequest, request: Request
) -> Researcher:
    """Create a new researcher profile."""
    profile_store = request.app.state.stream._allocator._profiles
    researcher = Researcher(
        name=body.name,
        affiliation=body.affiliation,
        interests=list(body.interests),
        expertise=[
            ExpertiseDomain(
                name=d.name,
                keywords=list(d.keywords),
                confidence=d.confidence,
            )
            for d in body.expertise
        ],
    )
    return profile_store.add_researcher(researcher)


@router.get("", response_model=list[Researcher])
async def list_researchers(request: Request) -> list[Researcher]:
    """List all researcher profiles."""
    profile_store = request.app.state.stream._allocator._profiles
    return profile_store.list_researchers()


@router.get("/{id}", response_model=Researcher)
async def get_researcher(id: str, request: Request) -> Researcher:
    """Get a researcher profile by ID."""
    profile_store = request.app.state.stream._allocator._profiles
    researcher = profile_store.get_researcher(id)
    if researcher is None:
        raise HTTPException(status_code=404, detail=f"Researcher {id!r} not found")
    return researcher


@router.put("/{id}/expertise", response_model=Researcher)
async def update_expertise(
    id: str, domain: ExpertiseDomain, request: Request
) -> Researcher:
    """Add or replace an expertise domain for a researcher."""
    profile_store = request.app.state.stream._allocator._profiles
    if profile_store.get_researcher(id) is None:
        raise HTTPException(status_code=404, detail=f"Researcher {id!r} not found")
    return profile_store.update_expertise(id, domain)


@router.post("/{id}/reading/{entity_id}", response_model=Researcher)
async def record_reading(id: str, entity_id: str, request: Request) -> Researcher:
    """Record that a researcher read/engaged with an entity."""
    profile_store = request.app.state.stream._allocator._profiles
    if profile_store.get_researcher(id) is None:
        raise HTTPException(status_code=404, detail=f"Researcher {id!r} not found")
    return profile_store.record_reading(id, entity_id)


@router.get("/{id}/recommendations", response_model=list[AttentionRecommendation])
async def get_recommendations(
    id: str,
    request: Request,
    n: Annotated[int, Query(ge=1, le=50)] = 5,
) -> list[AttentionRecommendation]:
    """Get attention recommendations for a researcher."""
    profile_store = request.app.state.stream._allocator._profiles
    if profile_store.get_researcher(id) is None:
        raise HTTPException(status_code=404, detail=f"Researcher {id!r} not found")

    engine = request.app.state.engine
    allocator = request.app.state.stream._allocator

    entities = await engine.list_entities(limit=200)
    claims = await engine.list_claims(limit=500)

    return allocator.recommend(id, entities, claims, n=n)


@router.get("/{id}/digest", response_model=list[AttentionRecommendation])
async def get_digest(id: str, request: Request) -> list[AttentionRecommendation]:
    """Get daily digest with serendipity picks for a researcher."""
    profile_store = request.app.state.stream._allocator._profiles
    if profile_store.get_researcher(id) is None:
        raise HTTPException(status_code=404, detail=f"Researcher {id!r} not found")

    engine = request.app.state.engine
    allocator = request.app.state.stream._allocator

    entities = await engine.list_entities(limit=200)
    claims = await engine.list_claims(limit=500)

    return allocator.daily_digest(id, entities, claims)


@router.get("/{id}/find-experts")
async def find_experts(
    id: str,
    request: Request,
    keywords: Annotated[str, Query(description="Comma-separated keywords")] = "",
) -> list[dict]:
    """Find researchers with expertise overlapping the given keywords."""
    profile_store = request.app.state.stream._allocator._profiles
    if profile_store.get_researcher(id) is None:
        raise HTTPException(status_code=404, detail=f"Researcher {id!r} not found")

    kw_list = [k.strip() for k in keywords.split(",") if k.strip()]
    results = profile_store.find_experts(kw_list)
    return [
        {"researcher": r.model_dump(), "overlap_score": score}
        for r, score in results
    ]
