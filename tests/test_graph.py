"""Integration tests for TrustGraphEngine (async CRUD over SQLite)."""

from __future__ import annotations

import pytest
import pytest_asyncio

from trust_graph.graph.engine import TrustGraphEngine
from trust_graph.graph.schema import init_db
from trust_graph.models import (
    Claim,
    ClaimStatus,
    Entity,
    EntityType,
    Provenance,
    ProvenanceType,
    Relation,
    SignalType,
    TrustSignal,
)


# ---------------------------------------------------------------------------
# Shared fixture: engine backed by a per-test in-memory SQLite DB
# ---------------------------------------------------------------------------


@pytest_asyncio.fixture
async def engine(tmp_path):
    db_file = str(tmp_path / "test.db")
    conn = await init_db(db_file)
    eng = TrustGraphEngine(conn)
    yield eng
    await conn.close()


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _entity(name: str = "Test Entity", etype: EntityType = EntityType.THEOREM) -> Entity:
    return Entity(
        type=etype,
        name=name,
        description=f"Description of {name}",
        tags=["test", "mathematics"],
    )


def _claim(entity_id: str, statement: str = "Some claim", depends_on=None) -> Claim:
    return Claim(
        entity_id=entity_id,
        statement=statement,
        depends_on=depends_on or [],
    )


def _signal(claim_id: str, signal_type: SignalType = SignalType.PEER_REVIEW, confidence: float = 0.8) -> TrustSignal:
    return TrustSignal(
        claim_id=claim_id,
        signal_type=signal_type,
        source="test-source",
        confidence=confidence,
    )


# ---------------------------------------------------------------------------
# Entity CRUD
# ---------------------------------------------------------------------------


async def test_add_and_get_entity(engine):
    entity = _entity("Fermat's Last Theorem")
    added = await engine.add_entity(entity)
    assert added.id == entity.id

    fetched = await engine.get_entity(entity.id)
    assert fetched is not None
    assert fetched.name == "Fermat's Last Theorem"
    assert fetched.type == EntityType.THEOREM
    assert fetched.tags == ["test", "mathematics"]


async def test_get_entity_missing(engine):
    result = await engine.get_entity("nonexistent-id")
    assert result is None


async def test_list_entities_all(engine):
    e1 = await engine.add_entity(_entity("Entity A", EntityType.THEOREM))
    e2 = await engine.add_entity(_entity("Entity B", EntityType.LEMMA))

    entities = await engine.list_entities()
    ids = {e.id for e in entities}
    assert e1.id in ids
    assert e2.id in ids


async def test_list_entities_type_filter(engine):
    e_theorem = await engine.add_entity(_entity("Theorem One", EntityType.THEOREM))
    e_lemma = await engine.add_entity(_entity("Lemma One", EntityType.LEMMA))

    theorems = await engine.list_entities(type_filter=EntityType.THEOREM)
    assert all(e.type == EntityType.THEOREM for e in theorems)
    theorem_ids = {e.id for e in theorems}
    assert e_theorem.id in theorem_ids
    assert e_lemma.id not in theorem_ids


async def test_search_entities_partial_match(engine):
    await engine.add_entity(_entity("Riemann Hypothesis", EntityType.CONJECTURE))
    await engine.add_entity(_entity("Goldbach Conjecture", EntityType.CONJECTURE))
    await engine.add_entity(_entity("Unrelated Lemma", EntityType.LEMMA))

    results = await engine.search_entities("Conjecture")
    names = {e.name for e in results}
    assert "Goldbach Conjecture" in names
    # "Unrelated Lemma" should not appear
    assert "Unrelated Lemma" not in names


async def test_search_entities_no_match(engine):
    await engine.add_entity(_entity("Some Theorem"))
    results = await engine.search_entities("zzz_no_match_zzz")
    assert results == []


# ---------------------------------------------------------------------------
# Claim CRUD
# ---------------------------------------------------------------------------


async def test_add_and_get_claim(engine):
    entity = await engine.add_entity(_entity())
    claim = _claim(entity.id, "This is a test claim.")
    added = await engine.add_claim(claim)
    assert added.id == claim.id

    fetched = await engine.get_claim(claim.id)
    assert fetched is not None
    assert fetched.statement == "This is a test claim."
    assert fetched.entity_id == entity.id
    assert fetched.status == ClaimStatus.PROPOSED


async def test_get_claim_missing(engine):
    result = await engine.get_claim("no-such-claim")
    assert result is None


async def test_list_claims_by_entity(engine):
    e1 = await engine.add_entity(_entity("E1"))
    e2 = await engine.add_entity(_entity("E2"))
    c1 = await engine.add_claim(_claim(e1.id, "Claim for E1"))
    c2 = await engine.add_claim(_claim(e2.id, "Claim for E2"))

    e1_claims = await engine.list_claims(entity_id=e1.id)
    ids = {c.id for c in e1_claims}
    assert c1.id in ids
    assert c2.id not in ids


async def test_list_claims_by_status(engine):
    entity = await engine.add_entity(_entity())
    proposed = Claim(entity_id=entity.id, statement="Proposed", status=ClaimStatus.PROPOSED)
    verified = Claim(entity_id=entity.id, statement="Verified", status=ClaimStatus.VERIFIED)
    await engine.add_claim(proposed)
    await engine.add_claim(verified)

    proposed_claims = await engine.list_claims(status=ClaimStatus.PROPOSED)
    assert all(c.status == ClaimStatus.PROPOSED for c in proposed_claims)
    proposed_ids = {c.id for c in proposed_claims}
    assert proposed.id in proposed_ids
    assert verified.id not in proposed_ids


async def test_list_claims_entity_and_status_filter(engine):
    e1 = await engine.add_entity(_entity("E1"))
    e2 = await engine.add_entity(_entity("E2"))
    c1 = Claim(entity_id=e1.id, statement="E1 verified", status=ClaimStatus.VERIFIED)
    c2 = Claim(entity_id=e1.id, statement="E1 proposed", status=ClaimStatus.PROPOSED)
    c3 = Claim(entity_id=e2.id, statement="E2 verified", status=ClaimStatus.VERIFIED)
    for c in (c1, c2, c3):
        await engine.add_claim(c)

    results = await engine.list_claims(entity_id=e1.id, status=ClaimStatus.VERIFIED)
    ids = {c.id for c in results}
    assert c1.id in ids
    assert c2.id not in ids
    assert c3.id not in ids


# ---------------------------------------------------------------------------
# Relation CRUD
# ---------------------------------------------------------------------------


async def test_add_and_get_relation(engine):
    e1 = await engine.add_entity(_entity("E1"))
    e2 = await engine.add_entity(_entity("E2"))
    rel = Relation(source_id=e1.id, target_id=e2.id, relation_type="depends_on")
    added = await engine.add_relation(rel)
    assert added.id == rel.id

    relations = await engine.get_relations(e1.id)
    assert any(r.id == rel.id for r in relations)


async def test_get_relations_by_target(engine):
    e1 = await engine.add_entity(_entity("E1"))
    e2 = await engine.add_entity(_entity("E2"))
    rel = Relation(source_id=e1.id, target_id=e2.id, relation_type="generalizes")
    await engine.add_relation(rel)

    # Should appear when querying by target too
    relations_by_target = await engine.get_relations(e2.id)
    assert any(r.id == rel.id for r in relations_by_target)


# ---------------------------------------------------------------------------
# Trust signals & TrustCloud
# ---------------------------------------------------------------------------


async def test_add_trust_signal_and_get_cloud(engine):
    entity = await engine.add_entity(_entity())
    claim = await engine.add_claim(_claim(entity.id))

    sig = _signal(claim.id, SignalType.FORMAL_PROOF, 1.0)
    await engine.add_trust_signal(sig)

    cloud = await engine.get_trust_cloud(claim.id)
    assert len(cloud.signals) == 1
    assert cloud.signals[0].signal_type == SignalType.FORMAL_PROOF
    assert cloud.formal_verified is True
    assert cloud.composite_score > 0.5


async def test_trust_cloud_multiple_signals(engine):
    entity = await engine.add_entity(_entity())
    claim = await engine.add_claim(_claim(entity.id))

    await engine.add_trust_signal(_signal(claim.id, SignalType.PEER_REVIEW, 0.9))
    await engine.add_trust_signal(_signal(claim.id, SignalType.REPLICATION, 0.8))
    await engine.add_trust_signal(_signal(claim.id, SignalType.REPLICATION, 0.7))

    cloud = await engine.get_trust_cloud(claim.id)
    assert cloud.replication_count == 2
    assert 0.0 <= cloud.composite_score <= 1.0


async def test_trust_cloud_empty(engine):
    entity = await engine.add_entity(_entity())
    claim = await engine.add_claim(_claim(entity.id))

    cloud = await engine.get_trust_cloud(claim.id)
    assert cloud.signals == []
    assert cloud.composite_score == 0.0


# ---------------------------------------------------------------------------
# Provenance
# ---------------------------------------------------------------------------


async def test_add_and_retrieve_provenance(engine):
    entity = await engine.add_entity(_entity())
    claim = await engine.add_claim(_claim(entity.id))

    prov = Provenance(
        type=ProvenanceType.HUMAN_AUTHORED,
        agent="Dr. Smith",
        method="Manual proof verification",
        inputs=[],
    )
    added = await engine.add_provenance(claim.id, prov)
    assert added.id == prov.id
    assert added.agent == "Dr. Smith"


# ---------------------------------------------------------------------------
# Dependency graph
# ---------------------------------------------------------------------------


async def test_get_dependencies(engine):
    entity = await engine.add_entity(_entity())
    base_claim = await engine.add_claim(_claim(entity.id, "Base claim"))
    derived = await engine.add_claim(
        _claim(entity.id, "Derived claim", depends_on=[base_claim.id])
    )

    deps = await engine.get_dependencies(derived.id)
    dep_ids = {c.id for c in deps}
    assert base_claim.id in dep_ids


async def test_get_dependents(engine):
    entity = await engine.add_entity(_entity())
    base_claim = await engine.add_claim(_claim(entity.id, "Base claim"))
    derived = await engine.add_claim(
        _claim(entity.id, "Derived claim", depends_on=[base_claim.id])
    )

    dependents = await engine.get_dependents(base_claim.id)
    dep_ids = {c.id for c in dependents}
    assert derived.id in dep_ids


async def test_get_dependencies_empty(engine):
    entity = await engine.add_entity(_entity())
    claim = await engine.add_claim(_claim(entity.id, "Standalone claim"))

    deps = await engine.get_dependencies(claim.id)
    assert deps == []


async def test_get_dependents_empty(engine):
    entity = await engine.add_entity(_entity())
    claim = await engine.add_claim(_claim(entity.id, "Leaf claim"))

    dependents = await engine.get_dependents(claim.id)
    assert dependents == []


async def test_dependency_chain(engine):
    """A -> B -> C dependency chain."""
    entity = await engine.add_entity(_entity())
    claim_a = await engine.add_claim(_claim(entity.id, "Claim A"))
    claim_b = await engine.add_claim(
        _claim(entity.id, "Claim B", depends_on=[claim_a.id])
    )
    claim_c = await engine.add_claim(
        _claim(entity.id, "Claim C", depends_on=[claim_b.id])
    )

    # B depends on A
    b_deps = await engine.get_dependencies(claim_b.id)
    assert any(c.id == claim_a.id for c in b_deps)

    # C depends on B
    c_deps = await engine.get_dependencies(claim_c.id)
    assert any(c.id == claim_b.id for c in c_deps)

    # A has dependents: B
    a_dependents = await engine.get_dependents(claim_a.id)
    assert any(c.id == claim_b.id for c in a_dependents)
