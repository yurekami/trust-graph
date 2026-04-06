"""Construction Search engine — FunSearch-inspired LLM-driven program search.

The search maintains a population of candidate programs, evaluates each with a
Verifier, and iteratively mutates top candidates to find better constructions.
"""

from __future__ import annotations

import os
import re
from datetime import datetime
from typing import TYPE_CHECKING, Any

from pydantic import BaseModel, Field

from trust_graph.models.claim import _new_id, _utcnow
from trust_graph.search.verifier import Verifier, VerifierResult

if TYPE_CHECKING:
    import anthropic as _anthropic_types


class SearchConfig(BaseModel):
    """Hyperparameters controlling the search loop."""

    max_iterations: int = 100
    population_size: int = 10
    mutation_prompt: str | None = None
    temperature: float = 0.8


class Candidate(BaseModel):
    """A single program candidate in the search population."""

    id: str = Field(default_factory=_new_id)
    program: str
    score: float
    generation: int
    parent_id: str | None = None
    created_at: datetime = Field(default_factory=_utcnow)


class SearchResult(BaseModel):
    """Final outcome of a completed search run."""

    best: Candidate
    population: list[Candidate]
    iterations_run: int
    total_candidates_evaluated: int


MUTATION_PROMPT = """\
You are an expert programmer optimizing a mathematical construction.
Given a Python program that produces a RESULT variable, create a BETTER version
that scores higher on the objective function.

Current program (score: {score}):
```python
{program}
```

Rules:
- Output ONLY a Python program, no explanation
- The program must set a variable called RESULT
- Try creative modifications: change constants, restructure logic, add conditions
- Keep it concise (under 20 lines)
"""

_FENCE_RE = re.compile(r"```(?:python)?\s*\n?(.*?)```", re.DOTALL)


# ---------------------------------------------------------------------------
# Mutation helpers (string-transform fallbacks)
# ---------------------------------------------------------------------------

_CONSTANT_PATTERN = re.compile(r"\b(\d+)\b")


def _increment_first_constant(program: str) -> str:
    """Return a copy of *program* with the first integer literal incremented by 1."""

    replaced = False

    def _replacer(m: re.Match[str]) -> str:
        nonlocal replaced
        if replaced:
            return m.group(0)
        replaced = True
        return str(int(m.group(1)) + 1)

    return _CONSTANT_PATTERN.sub(_replacer, program)


def _swap_operator(program: str) -> str:
    """Swap ``+`` to ``-`` or vice-versa on the first occurrence."""
    if "+" in program:
        return program.replace("+", "-", 1)
    if "-" in program:
        return program.replace("-", "+", 1)
    return program


_MUTATIONS = [_increment_first_constant, _swap_operator]


class ConstructionSearch:
    """FunSearch-style search engine over a program population.

    Usage::

        search = ConstructionSearch(verifier=my_verifier)
        result = await search.run(initial_programs=["RESULT = 1"])
        print(result.best.score)
    """

    def __init__(
        self,
        verifier: Verifier,
        config: SearchConfig | None = None,
        api_key: str | None = None,
    ) -> None:
        self._verifier = verifier
        self._config = config or SearchConfig()
        self._api_key = api_key
        self._client: _anthropic_types.AsyncAnthropic | None = None
        # id -> Candidate, preserves insertion order (Python 3.7+)
        self._pool: dict[str, Candidate] = {}
        self._total_evaluated: int = 0

    def _get_client(self) -> _anthropic_types.AsyncAnthropic:
        """Return the cached Anthropic client, creating it on first call."""
        if self._client is None:
            import anthropic

            key = self._api_key or os.environ.get("ANTHROPIC_API_KEY")
            self._client = anthropic.AsyncAnthropic(api_key=key)
        return self._client

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    async def seed(self, initial_programs: list[str]) -> list[Candidate]:
        """Evaluate *initial_programs* and add them to the pool.

        Returns the list of new Candidates sorted by score descending.
        """
        candidates: list[Candidate] = []
        for program in initial_programs:
            candidate = await self._evaluate(program, generation=0, parent_id=None)
            candidates.append(candidate)

        candidates_sorted = sorted(candidates, key=lambda c: c.score, reverse=True)
        for c in candidates_sorted:
            self._pool[c.id] = c
        return candidates_sorted

    async def mutate(self, candidate: Candidate) -> str:
        """Return a mutated version of *candidate*'s program.

        Tries LLM-based mutation first (if an API key is available).  Falls
        back to simple string transformations on any error or when no key is
        configured.
        """
        resolved_key = self._api_key or os.environ.get("ANTHROPIC_API_KEY")
        if resolved_key:
            try:
                client = self._get_client()
                prompt = MUTATION_PROMPT.format(
                    score=candidate.score,
                    program=candidate.program,
                )
                response = await client.messages.create(
                    model="claude-haiku-4-5-20251001",
                    messages=[{"role": "user", "content": prompt}],
                    max_tokens=1024,
                    temperature=self._config.temperature,
                )
                raw: str = response.content[0].text
                fence_match = _FENCE_RE.search(raw)
                mutated = fence_match.group(1).strip() if fence_match else raw.strip()
                return mutated
            except Exception:  # noqa: BLE001
                pass  # fall through to string-transform fallback

        mutation_fn = _MUTATIONS[len(self._pool) % len(_MUTATIONS)]
        mutated = mutation_fn(candidate.program)
        # Guard: if mutation produced an identical string, try the next one
        if mutated == candidate.program:
            idx = (len(self._pool) + 1) % len(_MUTATIONS)
            mutated = _MUTATIONS[idx](candidate.program)
        return mutated

    async def step(self) -> list[Candidate]:
        """Run one generation: mutate top candidates, verify, update pool.

        Returns the new candidates (sorted by score descending).
        """
        if not self._pool:
            return []

        top = self._top_candidates(self._config.population_size)
        new_candidates: list[Candidate] = []

        for parent in top:
            mutated_program = await self.mutate(parent)
            child = await self._evaluate(
                mutated_program, generation=parent.generation + 1, parent_id=parent.id
            )
            new_candidates.append(child)
            self._pool[child.id] = child

        # Trim pool to 2x population_size, keeping highest scorers
        self._pool = self._trimmed_pool(self._config.population_size * 2)

        return sorted(new_candidates, key=lambda c: c.score, reverse=True)

    async def run(self, initial_programs: list[str]) -> SearchResult:
        """Full search loop: seed then step x max_iterations.

        Returns the best candidate found and the final population.
        """
        await self.seed(initial_programs)

        iterations_run = 0
        for _ in range(self._config.max_iterations):
            await self.step()
            iterations_run += 1

        population = self._top_candidates(self._config.population_size)
        best = population[0] if population else list(self._pool.values())[0]

        return SearchResult(
            best=best,
            population=population,
            iterations_run=iterations_run,
            total_candidates_evaluated=self._total_evaluated,
        )

    def get_lineage(self, candidate_id: str) -> list[Candidate]:
        """Trace the ancestry of *candidate_id* from root to that candidate.

        Returns ancestors in chronological order (root first).
        Stops at the oldest known ancestor in the current pool.
        """
        chain: list[Candidate] = []
        current_id: str | None = candidate_id

        while current_id is not None:
            candidate = self._pool.get(current_id)
            if candidate is None:
                break
            chain.append(candidate)
            current_id = candidate.parent_id

        return list(reversed(chain))

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    async def _evaluate(
        self, program: str, generation: int, parent_id: str | None
    ) -> Candidate:
        """Run *program* through the verifier and wrap in a Candidate."""
        result: VerifierResult = await self._verifier.verify(program)
        self._total_evaluated += 1
        return Candidate(
            program=program,
            score=result.score,
            generation=generation,
            parent_id=parent_id,
        )

    def _top_candidates(self, n: int) -> list[Candidate]:
        """Return up to *n* candidates sorted by score descending."""
        return sorted(self._pool.values(), key=lambda c: c.score, reverse=True)[:n]

    def _trimmed_pool(self, keep: int) -> dict[str, Candidate]:
        """Return a new pool dict containing only the top *keep* candidates."""
        top = self._top_candidates(keep)
        return {c.id: c for c in top}
