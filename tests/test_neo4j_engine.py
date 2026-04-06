"""Tests for Neo4jGraphEngine — uses mocked neo4j driver (no live DB required)."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch, call

import pytest

from trust_graph.graph.neo4j_engine import Neo4jGraphEngine
from trust_graph.models import (
    Claim,
    ClaimStatus,
    Entity,
    EntityType,
    Provenance,
    ProvenanceType,
    Relation,
    TrustSignal,
)
from trust_graph.models.trust import SignalType


# ---------------------------------------------------------------------------
# Helpers — build minimal model instances
# ---------------------------------------------------------------------------

def _entity(**kwargs) -> Entity:
    defaults = dict(
        id="ent1",
        type=EntityType.THEOREM,
        name="Pythagorean Theorem",
        description="a^2 + b^2 = c^2",
        created_at=datetime(2024, 1, 1, tzinfo=timezone.utc),
        tags=["geometry"],
    )
    defaults.update(kwargs)
    return Entity(**defaults)


def _claim(**kwargs) -> Claim:
    defaults = dict(
        id="clm1",
        entity_id="ent1",
        statement="The theorem holds for all right triangles.",
        status=ClaimStatus.PROPOSED,
        depends_on=[],
        created_at=datetime(2024, 1, 2, tzinfo=timezone.utc),
        updated_at=datetime(2024, 1, 2, tzinfo=timezone.utc),
        metadata={},
    )
    defaults.update(kwargs)
    return Claim(**defaults)


def _relation(**kwargs) -> Relation:
    defaults = dict(
        id="rel1",
        source_id="ent1",
        target_id="ent2",
        relation_type="generalizes",
        weight=1.0,
        created_at=datetime(2024, 1, 3, tzinfo=timezone.utc),
    )
    defaults.update(kwargs)
    return Relation(**defaults)


def _signal(**kwargs) -> TrustSignal:
    defaults = dict(
        id="sig1",
        claim_id="clm1",
        signal_type=SignalType.PEER_REVIEW,
        source="reviewer@example.com",
        confidence=0.9,
        timestamp=datetime(2024, 1, 4, tzinfo=timezone.utc),
        metadata={},
    )
    defaults.update(kwargs)
    return TrustSignal(**defaults)


def _provenance(**kwargs) -> Provenance:
    defaults = dict(
        id="prov1",
        type=ProvenanceType.HUMAN_AUTHORED,
        agent="alice",
        method="manual",
        inputs=[],
        timestamp=datetime(2024, 1, 5, tzinfo=timezone.utc),
        metadata={},
    )
    defaults.update(kwargs)
    return Provenance(**defaults)


# ---------------------------------------------------------------------------
# Mock factory — produces a fake driver whose session.execute_* methods
# record the Cypher strings passed through transaction functions.
# ---------------------------------------------------------------------------

class _FakeResult:
    """Mimics neo4j.AsyncResult for tests that need to return data."""

    def __init__(self, records=None):
        self._records = records or []

    async def single(self):
        return self._records[0] if self._records else None

    async def data(self):
        return self._records


def _make_driver(*, read_result=None, write_result=None):
    """Return a mock AsyncDriver whose session records tx calls."""
    driver = MagicMock()
    driver.close = AsyncMock()
    driver.verify_connectivity = AsyncMock()

    # We capture the Cypher strings by intercepting tx.run inside the session
    tx = MagicMock()
    tx.run = AsyncMock(return_value=_FakeResult(read_result or []))

    session_cm = MagicMock()
    session_cm.__aenter__ = AsyncMock(return_value=MagicMock(
        execute_write=AsyncMock(side_effect=_make_execute_write(tx)),
        execute_read=AsyncMock(side_effect=_make_execute_read(tx, read_result)),
        run=AsyncMock(return_value=_FakeResult()),
    ))
    session_cm.__aexit__ = AsyncMock(return_value=False)
    driver.session = MagicMock(return_value=session_cm)
    return driver, tx


def _make_execute_write(tx):
    """execute_write calls fn(tx, *args) and awaits it."""
    async def _execute_write(fn, *args):
        return await fn(tx, *args)
    return _execute_write


def _make_execute_read(tx, fixed_result):
    """execute_read calls fn(tx, *args) and awaits it."""
    async def _execute_read(fn, *args):
        return await fn(tx, *args)
    return _execute_read


# ---------------------------------------------------------------------------
# create() factory
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_create_factory():
    """create() should build a driver and call verify_connectivity."""
    mock_driver = MagicMock()
    mock_driver.verify_connectivity = AsyncMock()

    with patch("trust_graph.graph.neo4j_engine.AsyncGraphDatabase.driver", return_value=mock_driver) as mock_gdb:
        engine = await Neo4jGraphEngine.create("bolt://localhost:7687", ("neo4j", "password"))

    mock_gdb.assert_called_once_with("bolt://localhost:7687", auth=("neo4j", "password"))
    mock_driver.verify_connectivity.assert_awaited_once()
    assert isinstance(engine, Neo4jGraphEngine)


# ---------------------------------------------------------------------------
# close()
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_close():
    driver = MagicMock()
    driver.close = AsyncMock()
    engine = Neo4jGraphEngine(driver)
    await engine.close()
    driver.close.assert_awaited_once()


# ---------------------------------------------------------------------------
# ensure_indexes()
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_ensure_indexes_runs_constraints_and_indexes():
    """ensure_indexes should fire 5 constraints + 3 index statements."""
    driver = MagicMock()
    session_mock = AsyncMock()
    session_mock.run = AsyncMock(return_value=_FakeResult())
    cm = MagicMock()
    cm.__aenter__ = AsyncMock(return_value=session_mock)
    cm.__aexit__ = AsyncMock(return_value=False)
    driver.session = MagicMock(return_value=cm)

    engine = Neo4jGraphEngine(driver)
    await engine.ensure_indexes()

    assert session_mock.run.await_count == 8  # 5 constraints + 3 indexes
    cypher_calls = [c.args[0] for c in session_mock.run.await_args_list]
    assert any("Entity" in c and "UNIQUE" in c for c in cypher_calls)
    assert any("Claim" in c and "UNIQUE" in c for c in cypher_calls)
    assert any("INDEX" in c.upper() and "name" in c for c in cypher_calls)


# ---------------------------------------------------------------------------
# add_entity / get_entity
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_add_entity_returns_entity():
    driver, tx = _make_driver()
    engine = Neo4jGraphEngine(driver)
    entity = _entity()
    result = await engine.add_entity(entity)
    assert result is entity
    # tx.run was called once for the CREATE
    tx.run.assert_awaited()
    cypher = tx.run.await_args_list[0].args[0]
    assert "CREATE" in cypher
    assert ":Entity" in cypher


@pytest.mark.asyncio
async def test_get_entity_returns_none_when_missing():
    driver, tx = _make_driver(read_result=[])
    engine = Neo4jGraphEngine(driver)
    result = await engine.get_entity("nonexistent")
    assert result is None


@pytest.mark.asyncio
async def test_get_entity_returns_entity_when_found():
    entity = _entity()
    fake_node = {
        "id": entity.id,
        "type": entity.type.value,
        "name": entity.name,
        "description": entity.description,
        "formal_statement": None,
        "source_paper": None,
        "created_at": entity.created_at.isoformat(),
        "tags": json.dumps(entity.tags),
    }
    # single() returns a record-like dict; we need record["e"] to work
    record = {"e": fake_node}
    driver, tx = _make_driver(read_result=[record])
    engine = Neo4jGraphEngine(driver)
    result = await engine.get_entity(entity.id)
    assert result is not None
    assert result.id == entity.id
    assert result.name == entity.name


@pytest.mark.asyncio
async def test_get_entity_cypher_uses_id_param():
    driver, tx = _make_driver(read_result=[])
    engine = Neo4jGraphEngine(driver)
    await engine.get_entity("ent-xyz")
    cypher = tx.run.await_args_list[0].args[0]
    assert "MATCH" in cypher
    assert ":Entity" in cypher
    kwargs = tx.run.await_args_list[0].kwargs
    assert kwargs.get("id") == "ent-xyz"


# ---------------------------------------------------------------------------
# list_entities
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_list_entities_no_filter_uses_match_all():
    driver, tx = _make_driver(read_result=[])
    engine = Neo4jGraphEngine(driver)
    await engine.list_entities(limit=10)
    cypher = tx.run.await_args_list[0].args[0]
    assert "MATCH (e:Entity)" in cypher
    assert "LIMIT" in cypher


@pytest.mark.asyncio
async def test_list_entities_with_type_filter():
    driver, tx = _make_driver(read_result=[])
    engine = Neo4jGraphEngine(driver)
    await engine.list_entities(type_filter=EntityType.THEOREM, limit=5)
    cypher = tx.run.await_args_list[0].args[0]
    assert "type" in cypher.lower()
    kwargs = tx.run.await_args_list[0].kwargs
    assert kwargs.get("type") == "theorem"


# ---------------------------------------------------------------------------
# search_entities
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_search_entities_uses_contains():
    driver, tx = _make_driver(read_result=[])
    engine = Neo4jGraphEngine(driver)
    await engine.search_entities("pythagor")
    cypher = tx.run.await_args_list[0].args[0]
    assert "CONTAINS" in cypher
    kwargs = tx.run.await_args_list[0].kwargs
    assert kwargs.get("query") == "pythagor"


# ---------------------------------------------------------------------------
# add_claim / get_claim
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_add_claim_returns_claim():
    driver, tx = _make_driver()
    engine = Neo4jGraphEngine(driver)
    claim = _claim()
    result = await engine.add_claim(claim)
    assert result is claim
    cypher = tx.run.await_args_list[0].args[0]
    assert "CREATE" in cypher
    assert ":Claim" in cypher


@pytest.mark.asyncio
async def test_add_claim_with_depends_on_creates_edges():
    driver, tx = _make_driver()
    engine = Neo4jGraphEngine(driver)
    claim = _claim(depends_on=["dep1", "dep2"])
    await engine.add_claim(claim)
    # First call: CREATE claim; subsequent calls: DEPENDS_ON edges
    assert tx.run.await_count >= 3
    cyphers = [c.args[0] for c in tx.run.await_args_list]
    assert any("DEPENDS_ON" in c for c in cyphers)


@pytest.mark.asyncio
async def test_get_claim_cypher_uses_id_param():
    driver, tx = _make_driver(read_result=[])
    engine = Neo4jGraphEngine(driver)
    await engine.get_claim("clm-abc")
    cypher = tx.run.await_args_list[0].args[0]
    assert "MATCH" in cypher and ":Claim" in cypher
    kwargs = tx.run.await_args_list[0].kwargs
    assert kwargs.get("id") == "clm-abc"


# ---------------------------------------------------------------------------
# list_claims
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_list_claims_no_filters():
    driver, tx = _make_driver(read_result=[])
    engine = Neo4jGraphEngine(driver)
    await engine.list_claims(limit=20)
    cypher = tx.run.await_args_list[0].args[0]
    assert "MATCH (c:Claim)" in cypher
    assert "WHERE" not in cypher


@pytest.mark.asyncio
async def test_list_claims_with_status_filter():
    driver, tx = _make_driver(read_result=[])
    engine = Neo4jGraphEngine(driver)
    await engine.list_claims(status=ClaimStatus.VERIFIED, limit=5)
    cypher = tx.run.await_args_list[0].args[0]
    assert "WHERE" in cypher
    assert "status" in cypher
    kwargs = tx.run.await_args_list[0].kwargs
    assert kwargs.get("status") == "verified"


@pytest.mark.asyncio
async def test_list_claims_with_entity_and_status():
    driver, tx = _make_driver(read_result=[])
    engine = Neo4jGraphEngine(driver)
    await engine.list_claims(entity_id="ent1", status=ClaimStatus.CONTESTED, limit=10)
    cypher = tx.run.await_args_list[0].args[0]
    assert "entity_id" in cypher
    assert "status" in cypher


# ---------------------------------------------------------------------------
# add_relation / get_relations
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_add_relation_returns_relation():
    driver, tx = _make_driver()
    engine = Neo4jGraphEngine(driver)
    relation = _relation()
    result = await engine.add_relation(relation)
    assert result is relation
    cypher = tx.run.await_args_list[0].args[0]
    assert "CREATE" in cypher
    assert ":Relation" in cypher


@pytest.mark.asyncio
async def test_add_relation_creates_graph_edge():
    driver, tx = _make_driver()
    engine = Neo4jGraphEngine(driver)
    relation = _relation()
    await engine.add_relation(relation)
    cypher = tx.run.await_args_list[0].args[0]
    # Should create an edge between source and target entities
    assert "RELATED" in cypher or "MATCH" in cypher


@pytest.mark.asyncio
async def test_get_relations_filters_by_entity():
    driver, tx = _make_driver(read_result=[])
    engine = Neo4jGraphEngine(driver)
    await engine.get_relations("ent1")
    cypher = tx.run.await_args_list[0].args[0]
    assert "MATCH" in cypher and ":Relation" in cypher
    kwargs = tx.run.await_args_list[0].kwargs
    assert kwargs.get("entity_id") == "ent1"


# ---------------------------------------------------------------------------
# add_trust_signal / get_trust_cloud
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_add_trust_signal_returns_signal():
    driver, tx = _make_driver()
    engine = Neo4jGraphEngine(driver)
    signal = _signal()
    result = await engine.add_trust_signal(signal)
    assert result is signal
    cypher = tx.run.await_args_list[0].args[0]
    assert "CREATE" in cypher
    assert ":TrustSignal" in cypher


@pytest.mark.asyncio
async def test_get_trust_cloud_empty_signals():
    driver, tx = _make_driver(read_result=[])
    engine = Neo4jGraphEngine(driver)
    cloud = await engine.get_trust_cloud("clm1")
    assert cloud.claim_id == "clm1"
    assert cloud.composite_score == 0.0
    assert cloud.signals == []


@pytest.mark.asyncio
async def test_get_trust_cloud_recomputes_score():
    signal = _signal(confidence=0.9, signal_type=SignalType.FORMAL_PROOF)
    fake_record = {"s": {
        "id": signal.id,
        "claim_id": signal.claim_id,
        "signal_type": signal.signal_type.value,
        "source": signal.source,
        "confidence": signal.confidence,
        "evidence": signal.evidence,
        "timestamp": signal.timestamp.isoformat(),
        "metadata": json.dumps(signal.metadata),
    }}
    driver, tx = _make_driver(read_result=[fake_record])
    engine = Neo4jGraphEngine(driver)
    cloud = await engine.get_trust_cloud("clm1")
    assert cloud.claim_id == "clm1"
    assert len(cloud.signals) == 1
    assert cloud.composite_score > 0.0


# ---------------------------------------------------------------------------
# add_provenance
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_add_provenance_returns_provenance():
    driver, tx = _make_driver()
    engine = Neo4jGraphEngine(driver)
    prov = _provenance()
    result = await engine.add_provenance("clm1", prov)
    assert result is prov
    cypher = tx.run.await_args_list[0].args[0]
    assert "CREATE" in cypher
    assert ":Provenance" in cypher


@pytest.mark.asyncio
async def test_add_provenance_links_to_claim():
    driver, tx = _make_driver()
    engine = Neo4jGraphEngine(driver)
    prov = _provenance()
    await engine.add_provenance("clm1", prov)
    cypher = tx.run.await_args_list[0].args[0]
    assert "HAS_PROVENANCE" in cypher or "Claim" in cypher


# ---------------------------------------------------------------------------
# get_dependents / get_dependencies
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_get_dependents_uses_depends_on_edge():
    driver, tx = _make_driver(read_result=[])
    engine = Neo4jGraphEngine(driver)
    await engine.get_dependents("clm1")
    cypher = tx.run.await_args_list[0].args[0]
    assert "DEPENDS_ON" in cypher
    kwargs = tx.run.await_args_list[0].kwargs
    assert kwargs.get("claim_id") == "clm1"


@pytest.mark.asyncio
async def test_get_dependencies_uses_depends_on_edge():
    driver, tx = _make_driver(read_result=[])
    engine = Neo4jGraphEngine(driver)
    await engine.get_dependencies("clm1")
    cypher = tx.run.await_args_list[0].args[0]
    assert "DEPENDS_ON" in cypher
    kwargs = tx.run.await_args_list[0].kwargs
    assert kwargs.get("claim_id") == "clm1"


# ---------------------------------------------------------------------------
# create_engine factory (graph __init__)
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_create_engine_neo4j_backend():
    """create_engine with backend='neo4j' should return a Neo4jGraphEngine."""
    from trust_graph.graph import create_engine

    mock_engine = MagicMock(spec=Neo4jGraphEngine)
    with patch(
        "trust_graph.graph.neo4j_engine.Neo4jGraphEngine.create",
        new=AsyncMock(return_value=mock_engine),
    ):
        result = await create_engine(
            backend="neo4j",
            uri="bolt://localhost:7687",
            auth=("neo4j", "password"),
        )
    assert result is mock_engine


@pytest.mark.asyncio
async def test_create_engine_sqlite_backend(tmp_path):
    """create_engine with backend='sqlite' should return a TrustGraphEngine."""
    from trust_graph.graph import create_engine, TrustGraphEngine

    db_path = str(tmp_path / "test.db")
    engine = await create_engine(backend="sqlite", db_path=db_path)
    assert isinstance(engine, TrustGraphEngine)
    await engine._conn.close()
