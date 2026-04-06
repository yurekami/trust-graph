"""Construction search endpoints."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from trust_graph.search.construction import (
    Candidate,
    ConstructionSearch,
    SearchConfig,
    SearchResult,
)
from trust_graph.search.verifier import Verifier

router = APIRouter(prefix="/api/search", tags=["search"])

# Module-level store for search results (keyed by result ID) and their
# ConstructionSearch instances (for lineage queries).
_searches: dict[str, tuple[SearchResult, ConstructionSearch]] = {}

_API_MAX_ITERATIONS = 5


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------


class StartSearchRequest(BaseModel):
    verifier_code: str  # Python source defining a 'check(result, stdout)' function
    verifier_name: str = "api-verifier"
    initial_programs: list[str] = []
    config: SearchConfig | None = None


class SearchResultResponse(BaseModel):
    id: str
    best: Candidate
    population: list[Candidate]
    iterations_run: int
    total_candidates_evaluated: int


# ---------------------------------------------------------------------------
# Search endpoints
# ---------------------------------------------------------------------------


@router.post("/constructions", response_model=SearchResultResponse, status_code=201)
async def start_construction_search(body: StartSearchRequest) -> SearchResultResponse:
    try:
        verifier = Verifier.from_function(body.verifier_name, body.verifier_code)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    config = body.config or SearchConfig()
    # Cap iterations for API requests to avoid long-running handlers
    capped_config = SearchConfig(
        max_iterations=min(config.max_iterations, _API_MAX_ITERATIONS),
        population_size=config.population_size,
        mutation_prompt=config.mutation_prompt,
        temperature=config.temperature,
    )

    search = ConstructionSearch(verifier=verifier, config=capped_config)
    seeds = body.initial_programs if body.initial_programs else ["RESULT = None"]
    result = await search.run(seeds)

    # Generate a stable ID for this result using the best candidate's id prefix
    result_id = result.best.id

    _searches[result_id] = (result, search)

    return SearchResultResponse(
        id=result_id,
        best=result.best,
        population=result.population,
        iterations_run=result.iterations_run,
        total_candidates_evaluated=result.total_candidates_evaluated,
    )


@router.get("/constructions/{id}/lineage", response_model=list[Candidate])
async def get_candidate_lineage(
    id: str,
    candidate_id: Annotated[
        str, Query(description="Candidate ID to trace lineage for")
    ] = "",
) -> list[Candidate]:
    entry = _searches.get(id)
    if entry is None:
        raise HTTPException(status_code=404, detail=f"Search result {id!r} not found")

    result, search = entry

    target_id = candidate_id if candidate_id else result.best.id
    lineage = search.get_lineage(target_id)
    if not lineage:
        raise HTTPException(
            status_code=404,
            detail=f"Candidate {target_id!r} not found in search pool",
        )
    return lineage
