"""Researcher profile management for the attention allocator."""

from __future__ import annotations

from trust_graph.models import ExpertiseDomain, Researcher


class ProfileStore:
    """In-memory store for researcher profiles."""

    def __init__(self) -> None:
        self._store: dict[str, Researcher] = {}

    def add_researcher(self, researcher: Researcher) -> Researcher:
        """Store a researcher and return it."""
        self._store[researcher.id] = researcher
        return researcher

    def get_researcher(self, id: str) -> Researcher | None:
        """Return the researcher with the given id, or None."""
        return self._store.get(id)

    def update_expertise(
        self, researcher_id: str, domain: ExpertiseDomain
    ) -> Researcher:
        """Add or replace an expertise domain by name. Returns a new Researcher."""
        researcher = self._store[researcher_id]
        existing = [d for d in researcher.expertise if d.name != domain.name]
        updated = researcher.model_copy(update={"expertise": existing + [domain]})
        self._store[researcher_id] = updated
        return updated

    def record_reading(self, researcher_id: str, entity_id: str) -> Researcher:
        """Append entity_id to reading_history. Returns a new Researcher."""
        researcher = self._store[researcher_id]
        updated = researcher.model_copy(
            update={"reading_history": researcher.reading_history + [entity_id]}
        )
        self._store[researcher_id] = updated
        return updated

    def list_researchers(self) -> list[Researcher]:
        """Return all stored researchers."""
        return list(self._store.values())

    def find_experts(self, keywords: list[str]) -> list[tuple[Researcher, float]]:
        """Find researchers whose expertise overlaps with keywords.

        Returns (researcher, overlap_score) pairs sorted by score descending.
        Overlap score is Jaccard similarity between keyword sets.
        """
        query_set = {kw.lower() for kw in keywords}
        if not query_set:
            return []

        results: list[tuple[Researcher, float]] = []
        for researcher in self._store.values():
            expertise_keywords = researcher.expertise_keywords()
            if not expertise_keywords:
                continue
            intersection = query_set & expertise_keywords
            union = query_set | expertise_keywords
            score = len(intersection) / len(union) if union else 0.0
            if score > 0.0:
                results.append((researcher, round(score, 4)))

        results.sort(key=lambda pair: pair[1], reverse=True)
        return results
