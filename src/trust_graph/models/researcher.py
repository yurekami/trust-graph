"""Researcher profile models for the attention allocator."""

from __future__ import annotations

from datetime import datetime, timezone

from pydantic import BaseModel, Field

from .claim import _new_id, _utcnow


class ExpertiseDomain(BaseModel):
    """A domain of expertise with self-assessed and observed confidence."""

    name: str
    keywords: list[str] = Field(default_factory=list)
    confidence: float = Field(ge=0.0, le=1.0, default=0.5)


class Researcher(BaseModel):
    """A researcher profile for attention allocation."""

    id: str = Field(default_factory=_new_id)
    name: str
    affiliation: str | None = None
    expertise: list[ExpertiseDomain] = Field(default_factory=list)
    interests: list[str] = Field(default_factory=list)  # free-text interest tags
    reading_history: list[str] = Field(default_factory=list)  # entity/claim IDs engaged with
    created_at: datetime = Field(default_factory=_utcnow)

    def expertise_keywords(self) -> set[str]:
        """All keywords across expertise domains."""
        keywords: set[str] = set()
        for domain in self.expertise:
            keywords.update(kw.lower() for kw in domain.keywords)
        keywords.update(i.lower() for i in self.interests)
        return keywords


class AttentionRecommendation(BaseModel):
    """A recommended claim/entity for a researcher's attention."""

    researcher_id: str
    entity_id: str
    claim_id: str | None = None
    relevance_score: float = Field(ge=0.0, le=1.0)
    reason: str  # why this was surfaced
    timestamp: datetime = Field(default_factory=_utcnow)
