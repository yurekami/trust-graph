"""Core attention engine — surfaces relevant claims/entities per researcher."""

from __future__ import annotations

import random

from trust_graph.models import (
    AttentionRecommendation,
    Claim,
    ClaimStatus,
    Entity,
    Researcher,
)

from .profiles import ProfileStore

# Claims with these statuses are considered "recent/active" for boosting.
_ACTIVE_STATUSES = {ClaimStatus.UNDER_REVIEW, ClaimStatus.PROPOSED}

# Minimum trust score to qualify as a serendipity pick.
_SERENDIPITY_TRUST_THRESHOLD = 0.65


class AttentionAllocator:
    """Allocates researcher attention across entities and claims."""

    def __init__(self, profile_store: ProfileStore) -> None:
        self._profiles = profile_store

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def score_relevance(
        self,
        researcher: Researcher,
        entity: Entity,
        claim: Claim | None = None,
    ) -> float:
        """Compute a relevance score in [0, 1] for (researcher, entity).

        Components:
          - Keyword overlap between researcher expertise and entity tags/name/description
          - Boost for entity type matching an expertise domain name
          - Boost for claim trust signals (verified, active status)
          - Penalty for entities already in reading_history
        """
        # Already read — deprioritise but keep visible for re-surfacing.
        already_read = entity.id in researcher.reading_history

        expertise_kws = researcher.expertise_keywords()
        entity_kws = _entity_keywords(entity)

        overlap = self._keyword_overlap(expertise_kws, entity_kws)

        # Domain-name match boost: entity type string matches a domain name.
        domain_names = {d.name.lower() for d in researcher.expertise}
        type_boost = 0.15 if entity.type.value.lower() in domain_names else 0.0

        # Claim-based boosts.
        claim_boost = 0.0
        if claim is not None:
            if claim.status == ClaimStatus.VERIFIED:
                claim_boost += 0.10
            elif claim.status in _ACTIVE_STATUSES:
                claim_boost += 0.05
            # Boost for formally verified provenance.
            from trust_graph.models import ProvenanceType

            if any(
                p.type == ProvenanceType.FORMALLY_VERIFIED for p in claim.provenance
            ):
                claim_boost += 0.10

        raw = overlap + type_boost + claim_boost

        # Reading-history penalty: halve the score.
        if already_read:
            raw *= 0.5

        return round(min(1.0, max(0.0, raw)), 4)

    def recommend(
        self,
        researcher_id: str,
        entities: list[Entity],
        claims: list[Claim] | None = None,
        n: int = 5,
    ) -> list[AttentionRecommendation]:
        """Return top-n AttentionRecommendations for the researcher.

        Each recommendation includes a human-readable reason explaining why
        the entity was surfaced.
        """
        researcher = self._profiles.get_researcher(researcher_id)
        if researcher is None:
            return []

        claim_index = _build_claim_index(claims or [])
        scored: list[tuple[float, Entity, Claim | None]] = []

        for entity in entities:
            claim = claim_index.get(entity.id)
            score = self.score_relevance(researcher, entity, claim)
            scored.append((score, entity, claim))

        scored.sort(key=lambda t: t[0], reverse=True)

        results: list[AttentionRecommendation] = []
        for score, entity, claim in scored[:n]:
            if score <= 0.0:
                break
            reason = _build_reason(researcher, entity, claim, serendipity=False)
            results.append(
                AttentionRecommendation(
                    researcher_id=researcher_id,
                    entity_id=entity.id,
                    claim_id=claim.id if claim else None,
                    relevance_score=score,
                    reason=reason,
                )
            )

        return results

    def daily_digest(
        self,
        researcher_id: str,
        entities: list[Entity],
        claims: list[Claim] | None = None,
    ) -> list[AttentionRecommendation]:
        """Like recommend() but appends 1-2 serendipity picks.

        Serendipity picks are high-trust entities outside the researcher's usual
        domain, inspired by Dietterich's "5 interesting papers" mechanism.
        """
        researcher = self._profiles.get_researcher(researcher_id)
        if researcher is None:
            return []

        expertise_kws = researcher.expertise_keywords()
        claim_index = _build_claim_index(claims or [])

        # Score everything, separating relevance candidates from serendipity.
        scored: list[tuple[float, Entity, Claim | None]] = []
        serendipity_candidates: list[tuple[Entity, Claim | None]] = []

        for entity in entities:
            claim = claim_index.get(entity.id)
            entity_kws = _entity_keywords(entity)
            overlap = self._keyword_overlap(expertise_kws, entity_kws)

            if overlap < 0.1:
                # No keyword affinity — candidate for serendipity if trust is high.
                if _trust_score_for(claim) >= _SERENDIPITY_TRUST_THRESHOLD:
                    serendipity_candidates.append((entity, claim))
            else:
                score = self.score_relevance(researcher, entity, claim)
                scored.append((score, entity, claim))

        scored.sort(key=lambda t: t[0], reverse=True)

        # Main recommendations (top 5).
        results: list[AttentionRecommendation] = []
        for score, entity, claim in scored[:5]:
            if score <= 0.0:
                break
            reason = _build_reason(researcher, entity, claim, serendipity=False)
            results.append(
                AttentionRecommendation(
                    researcher_id=researcher_id,
                    entity_id=entity.id,
                    claim_id=claim.id if claim else None,
                    relevance_score=score,
                    reason=reason,
                )
            )

        # Serendipity picks (1-2), excluding already-recommended entities.
        recommended_ids = {r.entity_id for r in results}
        eligible = [
            (e, c)
            for e, c in serendipity_candidates
            if e.id not in recommended_ids
        ]

        # Shuffle for variety, then take up to 2.
        random.shuffle(eligible)
        for entity, claim in eligible[:2]:
            trust = _trust_score_for(claim)
            reason = _build_reason(researcher, entity, claim, serendipity=True)
            results.append(
                AttentionRecommendation(
                    researcher_id=researcher_id,
                    entity_id=entity.id,
                    claim_id=claim.id if claim else None,
                    relevance_score=round(min(1.0, trust), 4),
                    reason=reason,
                )
            )

        return results

    # ------------------------------------------------------------------
    # Private helpers
    # ------------------------------------------------------------------

    def _keyword_overlap(
        self, keywords_a: set[str], keywords_b: set[str]
    ) -> float:
        """Jaccard similarity between two keyword sets."""
        if not keywords_a or not keywords_b:
            return 0.0
        intersection = keywords_a & keywords_b
        union = keywords_a | keywords_b
        return len(intersection) / len(union)


# ---------------------------------------------------------------------------
# Module-level helpers
# ---------------------------------------------------------------------------


def _entity_keywords(entity: Entity) -> set[str]:
    """Extract a normalised keyword set from an entity."""
    parts: list[str] = []
    parts.extend(entity.tags)
    parts.extend(entity.name.lower().split())
    parts.extend(entity.description.lower().split())
    return {p.strip(".,;:()[]").lower() for p in parts if p.strip()}


def _build_claim_index(claims: list[Claim]) -> dict[str, Claim]:
    """Map entity_id -> most-recently-updated Claim."""
    index: dict[str, Claim] = {}
    for claim in claims:
        existing = index.get(claim.entity_id)
        if existing is None or claim.updated_at > existing.updated_at:
            index[claim.entity_id] = claim
    return index


def _trust_score_for(claim: Claim | None) -> float:
    """Return a simple trust proxy from a claim's status and provenance."""
    if claim is None:
        return 0.0
    status_scores = {
        ClaimStatus.VERIFIED: 0.9,
        ClaimStatus.UNDER_REVIEW: 0.5,
        ClaimStatus.PROPOSED: 0.3,
        ClaimStatus.CONTESTED: 0.2,
        ClaimStatus.REFUTED: 0.0,
    }
    base = status_scores.get(claim.status, 0.3)

    from trust_graph.models import ProvenanceType

    if any(p.type == ProvenanceType.FORMALLY_VERIFIED for p in claim.provenance):
        base = min(1.0, base + 0.1)
    return base


def _build_reason(
    researcher: Researcher,
    entity: Entity,
    claim: Claim | None,
    serendipity: bool,
) -> str:
    """Construct a human-readable reason string for a recommendation."""
    if serendipity:
        trust_label = (
            "formally verified" if (
                claim is not None and any(
                    True for p in claim.provenance
                    if p.type.value == "formally_verified"
                )
            ) else "high trust score"
        )
        return (
            f"Serendipity pick: '{entity.name}' is outside your usual domain "
            f"but has a {trust_label} — worth a look."
        )

    # Identify matching expertise domains.
    expertise_kws = researcher.expertise_keywords()
    entity_kws = _entity_keywords(entity)
    matched_kws = expertise_kws & entity_kws

    domain_matches = [
        d.name
        for d in researcher.expertise
        if set(kw.lower() for kw in d.keywords) & entity_kws
    ]

    parts: list[str] = []

    if domain_matches:
        domains_str = ", ".join(domain_matches[:2])
        parts.append(f"matches your expertise in {domains_str}")
    elif matched_kws:
        kws_str = ", ".join(sorted(matched_kws)[:3])
        parts.append(f"shares keywords with your interests: {kws_str}")

    if claim is not None:
        if claim.status == ClaimStatus.VERIFIED:
            parts.append("verified claim")
        elif claim.status == ClaimStatus.UNDER_REVIEW:
            parts.append("under active review")
        from trust_graph.models import ProvenanceType

        if any(p.type == ProvenanceType.FORMALLY_VERIFIED for p in claim.provenance):
            parts.append("formal verification available")

    if entity.id in researcher.reading_history:
        parts.append("previously seen — updated activity")

    if not parts:
        parts.append(f"entity type '{entity.type.value}' relevant to your profile")

    return "; ".join(parts).capitalize() + "."
