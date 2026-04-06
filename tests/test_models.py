"""Unit tests for core domain models."""

from __future__ import annotations

import pytest

from trust_graph.models import (
    Claim,
    ClaimStatus,
    Entity,
    EntityType,
    ExpertiseDomain,
    Provenance,
    ProvenanceType,
    Relation,
    Researcher,
    SignalType,
    TrustCloud,
    TrustSignal,
)


# ---------------------------------------------------------------------------
# Entity
# ---------------------------------------------------------------------------


def test_entity_creation_defaults():
    entity = Entity(
        type=EntityType.THEOREM,
        name="Pythagorean Theorem",
        description="In a right triangle a^2 + b^2 = c^2",
    )
    assert entity.type == EntityType.THEOREM
    assert entity.name == "Pythagorean Theorem"
    assert entity.tags == []
    assert entity.formal_statement is None
    assert entity.source_paper is None
    assert len(entity.id) == 16


def test_entity_with_tags():
    entity = Entity(
        type=EntityType.LEMMA,
        name="Zorn's Lemma",
        description="Partially ordered set lemma",
        tags=["order-theory", "set-theory"],
    )
    assert "order-theory" in entity.tags
    assert len(entity.tags) == 2


def test_entity_type_enum_values():
    assert EntityType.THEOREM.value == "theorem"
    assert EntityType.DEFINITION.value == "definition"
    assert EntityType.LEMMA.value == "lemma"
    assert EntityType.CONJECTURE.value == "conjecture"
    assert EntityType.CONSTRUCTION.value == "construction"
    assert EntityType.DATASET.value == "dataset"
    assert EntityType.METHOD.value == "method"
    assert EntityType.RESULT.value == "result"


# ---------------------------------------------------------------------------
# Claim
# ---------------------------------------------------------------------------


def test_claim_creation_defaults():
    claim = Claim(
        entity_id="abc123",
        statement="The sum of angles in a triangle is 180 degrees.",
    )
    assert claim.entity_id == "abc123"
    assert claim.status == ClaimStatus.PROPOSED
    assert claim.depends_on == []
    assert claim.provenance == []
    assert claim.formal_statement is None
    assert len(claim.id) == 16


def test_claim_status_enum_values():
    assert ClaimStatus.PROPOSED.value == "proposed"
    assert ClaimStatus.UNDER_REVIEW.value == "under_review"
    assert ClaimStatus.VERIFIED.value == "verified"
    assert ClaimStatus.CONTESTED.value == "contested"
    assert ClaimStatus.REFUTED.value == "refuted"


def test_claim_with_depends_on():
    claim = Claim(
        entity_id="e1",
        statement="Derived claim",
        depends_on=["claim_a", "claim_b"],
    )
    assert len(claim.depends_on) == 2
    assert "claim_a" in claim.depends_on


# ---------------------------------------------------------------------------
# Relation
# ---------------------------------------------------------------------------


def test_relation_creation_defaults():
    rel = Relation(
        source_id="e1",
        target_id="e2",
        relation_type="depends_on",
    )
    assert rel.source_id == "e1"
    assert rel.target_id == "e2"
    assert rel.relation_type == "depends_on"
    assert rel.weight == 1.0
    assert rel.provenance is None
    assert len(rel.id) == 16


def test_relation_custom_weight():
    rel = Relation(
        source_id="e1",
        target_id="e2",
        relation_type="generalizes",
        weight=0.75,
    )
    assert rel.weight == 0.75


# ---------------------------------------------------------------------------
# Provenance
# ---------------------------------------------------------------------------


def test_provenance_creation():
    prov = Provenance(
        type=ProvenanceType.HUMAN_AUTHORED,
        agent="Alice",
        method="Manual proof",
    )
    assert prov.type == ProvenanceType.HUMAN_AUTHORED
    assert prov.agent == "Alice"
    assert prov.inputs == []
    assert prov.signature is None
    assert len(prov.id) == 16


def test_provenance_chain():
    prov1 = Provenance(
        type=ProvenanceType.AI_GENERATED,
        agent="gpt-4",
        method="autoformalization",
    )
    prov2 = Provenance(
        type=ProvenanceType.FORMALLY_VERIFIED,
        agent="lean4",
        method="type-checker",
        inputs=[prov1.id],
    )
    assert prov2.inputs == [prov1.id]
    assert prov1.id != prov2.id


def test_provenance_type_enum_values():
    assert ProvenanceType.HUMAN_AUTHORED.value == "human_authored"
    assert ProvenanceType.AI_GENERATED.value == "ai_generated"
    assert ProvenanceType.AI_ASSISTED.value == "ai_assisted"
    assert ProvenanceType.FORMALLY_VERIFIED.value == "formally_verified"
    assert ProvenanceType.COMPUTATIONALLY_VERIFIED.value == "computationally_verified"
    assert ProvenanceType.CRYPTOGRAPHICALLY_SIGNED.value == "cryptographically_signed"


# ---------------------------------------------------------------------------
# TrustCloud.recompute()
# ---------------------------------------------------------------------------


def _make_signal(claim_id: str, signal_type: SignalType, confidence: float) -> TrustSignal:
    return TrustSignal(
        claim_id=claim_id,
        signal_type=signal_type,
        source="test",
        confidence=confidence,
    )


def test_trust_cloud_empty():
    cloud = TrustCloud(claim_id="c1")
    result = cloud.recompute()
    assert result.composite_score == 0.0
    assert not result.formal_verified
    assert result.replication_count == 0
    assert result.refutation_count == 0


def test_trust_cloud_formal_proof_boosts():
    """A formal proof signal should yield a high composite score."""
    cloud = TrustCloud(
        claim_id="c1",
        signals=[_make_signal("c1", SignalType.FORMAL_PROOF, 1.0)],
    )
    result = cloud.recompute()
    assert result.composite_score > 0.5
    assert result.formal_verified is True


def test_trust_cloud_formal_verified_requires_high_confidence():
    """Formal proof with confidence <= 0.9 should NOT set formal_verified."""
    cloud = TrustCloud(
        claim_id="c1",
        signals=[_make_signal("c1", SignalType.FORMAL_PROOF, 0.5)],
    )
    result = cloud.recompute()
    assert result.formal_verified is False


def test_trust_cloud_refutation_lowers_score():
    """A refutation signal should yield a lower composite score than a citation."""
    cloud_citation = TrustCloud(
        claim_id="c1",
        signals=[_make_signal("c1", SignalType.CITATION, 1.0)],
    )
    cloud_refutation = TrustCloud(
        claim_id="c1",
        signals=[_make_signal("c1", SignalType.REFUTATION, 1.0)],
    )
    result_citation = cloud_citation.recompute()
    result_refutation = cloud_refutation.recompute()
    assert result_refutation.composite_score < result_citation.composite_score


def test_trust_cloud_counts_replications_and_refutations():
    cloud = TrustCloud(
        claim_id="c1",
        signals=[
            _make_signal("c1", SignalType.REPLICATION, 0.8),
            _make_signal("c1", SignalType.REPLICATION, 0.9),
            _make_signal("c1", SignalType.REFUTATION, 0.7),
        ],
    )
    result = cloud.recompute()
    assert result.replication_count == 2
    assert result.refutation_count == 1


def test_trust_cloud_immutability():
    """recompute() should return a new instance without modifying the original."""
    cloud = TrustCloud(
        claim_id="c1",
        signals=[_make_signal("c1", SignalType.FORMAL_PROOF, 1.0)],
        composite_score=0.0,
    )
    result = cloud.recompute()
    assert cloud.composite_score == 0.0  # original unchanged
    assert result.composite_score > 0.0


def test_trust_cloud_mixed_signals_score_in_range():
    cloud = TrustCloud(
        claim_id="c1",
        signals=[
            _make_signal("c1", SignalType.PEER_REVIEW, 0.8),
            _make_signal("c1", SignalType.CITATION, 0.6),
            _make_signal("c1", SignalType.REFUTATION, 0.3),
        ],
    )
    result = cloud.recompute()
    assert 0.0 <= result.composite_score <= 1.0


# ---------------------------------------------------------------------------
# Researcher.expertise_keywords()
# ---------------------------------------------------------------------------


def test_researcher_expertise_keywords_empty():
    r = Researcher(name="Bob")
    assert r.expertise_keywords() == set()


def test_researcher_expertise_keywords_aggregation():
    r = Researcher(
        name="Alice",
        expertise=[
            ExpertiseDomain(name="Algebra", keywords=["groups", "rings", "Fields"]),
            ExpertiseDomain(name="Topology", keywords=["manifolds", "Homeomorphism"]),
        ],
        interests=["Category Theory"],
    )
    kws = r.expertise_keywords()
    # All keywords should be lowercased
    assert "groups" in kws
    assert "fields" in kws
    assert "homeomorphism" in kws
    assert "category theory" in kws
    # No uppercase survivors
    assert "Fields" not in kws
    assert "Homeomorphism" not in kws


def test_researcher_interests_included_in_keywords():
    r = Researcher(
        name="Charlie",
        interests=["Graph Theory", "Complexity"],
    )
    kws = r.expertise_keywords()
    assert "graph theory" in kws
    assert "complexity" in kws
