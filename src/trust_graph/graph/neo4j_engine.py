"""Neo4jGraphEngine — async CRUD layer over a Neo4j trust graph."""

from __future__ import annotations

import json
from datetime import datetime, timezone

import neo4j
from neo4j import AsyncGraphDatabase

from trust_graph.models import (
    Claim,
    ClaimStatus,
    Entity,
    EntityType,
    Provenance,
    ProvenanceType,
    Relation,
    TrustCloud,
    TrustSignal,
)
from trust_graph.models.trust import SignalType


def _iso(dt: datetime) -> str:
    return dt.isoformat()


def _dt(s: str) -> datetime:
    return datetime.fromisoformat(s)


def _jdumps(obj: object) -> str:
    return json.dumps(obj)


def _jloads(s: str) -> object:
    return json.loads(s)


def _props_to_entity(props: dict) -> Entity:
    return Entity(
        id=props["id"],
        type=EntityType(props["type"]),
        name=props["name"],
        description=props["description"],
        formal_statement=props.get("formal_statement"),
        source_paper=props.get("source_paper"),
        created_at=_dt(props["created_at"]),
        tags=_jloads(props["tags"]),
    )


def _props_to_claim(props: dict) -> Claim:
    return Claim(
        id=props["id"],
        entity_id=props["entity_id"],
        statement=props["statement"],
        formal_statement=props.get("formal_statement"),
        status=ClaimStatus(props["status"]),
        depends_on=_jloads(props["depends_on"]),
        created_at=_dt(props["created_at"]),
        updated_at=_dt(props["updated_at"]),
        metadata=_jloads(props["metadata"]),
    )


def _props_to_relation(props: dict) -> Relation:
    return Relation(
        id=props["id"],
        source_id=props["source_id"],
        target_id=props["target_id"],
        relation_type=props["relation_type"],
        weight=props["weight"],
        created_at=_dt(props["created_at"]),
    )


def _props_to_trust_signal(props: dict) -> TrustSignal:
    return TrustSignal(
        id=props["id"],
        claim_id=props["claim_id"],
        signal_type=SignalType(props["signal_type"]),
        source=props["source"],
        confidence=props["confidence"],
        evidence=props.get("evidence"),
        timestamp=_dt(props["timestamp"]),
        metadata=_jloads(props["metadata"]),
    )


def _props_to_provenance(props: dict) -> Provenance:
    return Provenance(
        id=props["id"],
        type=ProvenanceType(props["type"]),
        agent=props["agent"],
        method=props["method"],
        inputs=_jloads(props["inputs"]),
        timestamp=_dt(props["timestamp"]),
        signature=props.get("signature"),
        metadata=_jloads(props["metadata"]),
    )


class Neo4jGraphEngine:
    """Async CRUD engine for the Scientific Trust Graph backed by Neo4j."""

    def __init__(self, driver: neo4j.AsyncDriver) -> None:
        self._driver = driver

    @classmethod
    async def create(cls, uri: str, auth: tuple[str, str]) -> Neo4jGraphEngine:
        """Factory: create driver, verify connectivity, return engine instance."""
        driver = AsyncGraphDatabase.driver(uri, auth=auth)
        await driver.verify_connectivity()
        return cls(driver)

    async def close(self) -> None:
        """Close the underlying Neo4j driver."""
        await self._driver.close()

    async def ensure_indexes(self) -> None:
        """Create uniqueness constraints and indexes for well-known node labels."""
        constraints = [
            "CREATE CONSTRAINT entity_id IF NOT EXISTS FOR (e:Entity) REQUIRE e.id IS UNIQUE",
            "CREATE CONSTRAINT claim_id IF NOT EXISTS FOR (c:Claim) REQUIRE c.id IS UNIQUE",
            "CREATE CONSTRAINT relation_id IF NOT EXISTS FOR (r:Relation) REQUIRE r.id IS UNIQUE",
            "CREATE CONSTRAINT trust_signal_id IF NOT EXISTS FOR (s:TrustSignal) REQUIRE s.id IS UNIQUE",
            "CREATE CONSTRAINT provenance_id IF NOT EXISTS FOR (p:Provenance) REQUIRE p.id IS UNIQUE",
        ]
        indexes = [
            "CREATE INDEX entity_name IF NOT EXISTS FOR (e:Entity) ON (e.name)",
            "CREATE INDEX claim_entity IF NOT EXISTS FOR (c:Claim) ON (c.entity_id)",
            "CREATE INDEX claim_status IF NOT EXISTS FOR (c:Claim) ON (c.status)",
        ]
        async with self._driver.session() as session:
            for stmt in constraints + indexes:
                await session.run(stmt)

    # ------------------------------------------------------------------
    # Entity operations
    # ------------------------------------------------------------------

    async def add_entity(self, entity: Entity) -> Entity:
        async with self._driver.session() as session:
            await session.execute_write(
                _tx_add_entity,
                entity.id,
                entity.type.value,
                entity.name,
                entity.description,
                entity.formal_statement,
                entity.source_paper,
                _iso(entity.created_at),
                _jdumps(entity.tags),
            )
        return entity

    async def get_entity(self, id: str) -> Entity | None:
        async with self._driver.session() as session:
            result = await session.execute_read(_tx_get_entity, id)
        return result

    async def list_entities(
        self,
        type_filter: EntityType | None = None,
        limit: int = 50,
    ) -> list[Entity]:
        async with self._driver.session() as session:
            result = await session.execute_read(
                _tx_list_entities,
                type_filter.value if type_filter is not None else None,
                limit,
            )
        return result

    async def search_entities(self, query: str) -> list[Entity]:
        async with self._driver.session() as session:
            result = await session.execute_read(_tx_search_entities, query)
        return result

    # ------------------------------------------------------------------
    # Claim operations
    # ------------------------------------------------------------------

    async def add_claim(self, claim: Claim) -> Claim:
        async with self._driver.session() as session:
            await session.execute_write(
                _tx_add_claim,
                claim.id,
                claim.entity_id,
                claim.statement,
                claim.formal_statement,
                claim.status.value,
                _jdumps(claim.depends_on),
                _iso(claim.created_at),
                _iso(claim.updated_at),
                _jdumps(claim.metadata),
            )
            # Create DEPENDS_ON edges for each dependency
            for dep_id in claim.depends_on:
                await session.execute_write(_tx_add_depends_on_edge, claim.id, dep_id)
        return claim

    async def get_claim(self, id: str) -> Claim | None:
        async with self._driver.session() as session:
            result = await session.execute_read(_tx_get_claim, id)
        return result

    async def list_claims(
        self,
        entity_id: str | None = None,
        status: ClaimStatus | None = None,
        limit: int = 50,
    ) -> list[Claim]:
        async with self._driver.session() as session:
            result = await session.execute_read(
                _tx_list_claims,
                entity_id,
                status.value if status is not None else None,
                limit,
            )
        return result

    # ------------------------------------------------------------------
    # Relation operations
    # ------------------------------------------------------------------

    async def add_relation(self, relation: Relation) -> Relation:
        async with self._driver.session() as session:
            await session.execute_write(
                _tx_add_relation,
                relation.id,
                relation.source_id,
                relation.target_id,
                relation.relation_type,
                relation.weight,
                _iso(relation.created_at),
            )
        return relation

    async def get_relations(self, entity_id: str) -> list[Relation]:
        async with self._driver.session() as session:
            result = await session.execute_read(_tx_get_relations, entity_id)
        return result

    # ------------------------------------------------------------------
    # Trust signal operations
    # ------------------------------------------------------------------

    async def add_trust_signal(self, signal: TrustSignal) -> TrustSignal:
        async with self._driver.session() as session:
            await session.execute_write(
                _tx_add_trust_signal,
                signal.id,
                signal.claim_id,
                signal.signal_type.value,
                signal.source,
                signal.confidence,
                signal.evidence,
                _iso(signal.timestamp),
                _jdumps(signal.metadata),
            )
        return signal

    async def get_trust_cloud(self, claim_id: str) -> TrustCloud:
        async with self._driver.session() as session:
            signals = await session.execute_read(_tx_get_trust_signals, claim_id)
        cloud = TrustCloud(claim_id=claim_id, signals=signals)
        return cloud.recompute()

    # ------------------------------------------------------------------
    # Provenance operations
    # ------------------------------------------------------------------

    async def add_provenance(self, claim_id: str, provenance: Provenance) -> Provenance:
        async with self._driver.session() as session:
            await session.execute_write(
                _tx_add_provenance,
                provenance.id,
                claim_id,
                provenance.type.value,
                provenance.agent,
                provenance.method,
                _jdumps(provenance.inputs),
                _iso(provenance.timestamp),
                provenance.signature,
                _jdumps(provenance.metadata),
            )
        return provenance

    # ------------------------------------------------------------------
    # Dependency graph operations
    # ------------------------------------------------------------------

    async def get_dependents(self, claim_id: str) -> list[Claim]:
        """Return all claims whose depends_on list includes claim_id."""
        async with self._driver.session() as session:
            result = await session.execute_read(_tx_get_dependents, claim_id)
        return result

    async def get_dependencies(self, claim_id: str) -> list[Claim]:
        """Return all claims that claim_id depends on."""
        async with self._driver.session() as session:
            result = await session.execute_read(_tx_get_dependencies, claim_id)
        return result


# ---------------------------------------------------------------------------
# Transaction functions (module-level, passed to execute_read/execute_write)
# ---------------------------------------------------------------------------

async def _tx_add_entity(
    tx: neo4j.AsyncTransaction,
    id: str,
    type_val: str,
    name: str,
    description: str,
    formal_statement: str | None,
    source_paper: str | None,
    created_at: str,
    tags: str,
) -> None:
    await tx.run(
        """
        CREATE (e:Entity {
            id: $id,
            type: $type,
            name: $name,
            description: $description,
            formal_statement: $formal_statement,
            source_paper: $source_paper,
            created_at: $created_at,
            tags: $tags
        })
        """,
        id=id,
        type=type_val,
        name=name,
        description=description,
        formal_statement=formal_statement,
        source_paper=source_paper,
        created_at=created_at,
        tags=tags,
    )


async def _tx_get_entity(tx: neo4j.AsyncTransaction, id: str) -> Entity | None:
    result = await tx.run(
        "MATCH (e:Entity {id: $id}) RETURN e",
        id=id,
    )
    record = await result.single()
    if record is None:
        return None
    return _props_to_entity(dict(record["e"]))


async def _tx_list_entities(
    tx: neo4j.AsyncTransaction,
    type_filter: str | None,
    limit: int,
) -> list[Entity]:
    if type_filter is not None:
        result = await tx.run(
            "MATCH (e:Entity {type: $type}) RETURN e LIMIT $limit",
            type=type_filter,
            limit=limit,
        )
    else:
        result = await tx.run(
            "MATCH (e:Entity) RETURN e LIMIT $limit",
            limit=limit,
        )
    records = await result.data()
    return [_props_to_entity(dict(r["e"])) for r in records]


async def _tx_search_entities(tx: neo4j.AsyncTransaction, query: str) -> list[Entity]:
    result = await tx.run(
        """
        MATCH (e:Entity)
        WHERE toLower(e.name) CONTAINS toLower($query)
           OR toLower(e.description) CONTAINS toLower($query)
        RETURN e
        """,
        query=query,
    )
    records = await result.data()
    return [_props_to_entity(dict(r["e"])) for r in records]


async def _tx_add_claim(
    tx: neo4j.AsyncTransaction,
    id: str,
    entity_id: str,
    statement: str,
    formal_statement: str | None,
    status: str,
    depends_on: str,
    created_at: str,
    updated_at: str,
    metadata: str,
) -> None:
    await tx.run(
        """
        CREATE (c:Claim {
            id: $id,
            entity_id: $entity_id,
            statement: $statement,
            formal_statement: $formal_statement,
            status: $status,
            depends_on: $depends_on,
            created_at: $created_at,
            updated_at: $updated_at,
            metadata: $metadata
        })
        """,
        id=id,
        entity_id=entity_id,
        statement=statement,
        formal_statement=formal_statement,
        status=status,
        depends_on=depends_on,
        created_at=created_at,
        updated_at=updated_at,
        metadata=metadata,
    )


async def _tx_add_depends_on_edge(
    tx: neo4j.AsyncTransaction,
    source_id: str,
    target_id: str,
) -> None:
    await tx.run(
        """
        MATCH (src:Claim {id: $source_id}), (tgt:Claim {id: $target_id})
        CREATE (src)-[:DEPENDS_ON]->(tgt)
        """,
        source_id=source_id,
        target_id=target_id,
    )


async def _tx_get_claim(tx: neo4j.AsyncTransaction, id: str) -> Claim | None:
    result = await tx.run(
        "MATCH (c:Claim {id: $id}) RETURN c",
        id=id,
    )
    record = await result.single()
    if record is None:
        return None
    return _props_to_claim(dict(record["c"]))


async def _tx_list_claims(
    tx: neo4j.AsyncTransaction,
    entity_id: str | None,
    status: str | None,
    limit: int,
) -> list[Claim]:
    conditions: list[str] = []
    params: dict = {"limit": limit}

    if entity_id is not None:
        conditions.append("c.entity_id = $entity_id")
        params["entity_id"] = entity_id
    if status is not None:
        conditions.append("c.status = $status")
        params["status"] = status

    where = ("WHERE " + " AND ".join(conditions)) if conditions else ""
    result = await tx.run(
        f"MATCH (c:Claim) {where} RETURN c LIMIT $limit",
        **params,
    )
    records = await result.data()
    return [_props_to_claim(dict(r["c"])) for r in records]


async def _tx_add_relation(
    tx: neo4j.AsyncTransaction,
    id: str,
    source_id: str,
    target_id: str,
    relation_type: str,
    weight: float,
    created_at: str,
) -> None:
    # Store a Relation node that also carries a graph edge between entities.
    # The edge type is stored as a property since dynamic Cypher types require APOC.
    await tx.run(
        """
        CREATE (r:Relation {
            id: $id,
            source_id: $source_id,
            target_id: $target_id,
            relation_type: $relation_type,
            weight: $weight,
            created_at: $created_at
        })
        WITH r
        MATCH (src:Entity {id: $source_id}), (tgt:Entity {id: $target_id})
        CREATE (src)-[:RELATED {relation_id: $id, relation_type: $relation_type, weight: $weight}]->(tgt)
        """,
        id=id,
        source_id=source_id,
        target_id=target_id,
        relation_type=relation_type,
        weight=weight,
        created_at=created_at,
    )


async def _tx_get_relations(tx: neo4j.AsyncTransaction, entity_id: str) -> list[Relation]:
    result = await tx.run(
        """
        MATCH (r:Relation)
        WHERE r.source_id = $entity_id OR r.target_id = $entity_id
        RETURN r
        """,
        entity_id=entity_id,
    )
    records = await result.data()
    return [_props_to_relation(dict(r["r"])) for r in records]


async def _tx_add_trust_signal(
    tx: neo4j.AsyncTransaction,
    id: str,
    claim_id: str,
    signal_type: str,
    source: str,
    confidence: float,
    evidence: str | None,
    timestamp: str,
    metadata: str,
) -> None:
    await tx.run(
        """
        CREATE (s:TrustSignal {
            id: $id,
            claim_id: $claim_id,
            signal_type: $signal_type,
            source: $source,
            confidence: $confidence,
            evidence: $evidence,
            timestamp: $timestamp,
            metadata: $metadata
        })
        WITH s
        MATCH (c:Claim {id: $claim_id})
        CREATE (c)-[:HAS_SIGNAL]->(s)
        """,
        id=id,
        claim_id=claim_id,
        signal_type=signal_type,
        source=source,
        confidence=confidence,
        evidence=evidence,
        timestamp=timestamp,
        metadata=metadata,
    )


async def _tx_get_trust_signals(
    tx: neo4j.AsyncTransaction, claim_id: str
) -> list[TrustSignal]:
    result = await tx.run(
        "MATCH (s:TrustSignal {claim_id: $claim_id}) RETURN s",
        claim_id=claim_id,
    )
    records = await result.data()
    return [_props_to_trust_signal(dict(r["s"])) for r in records]


async def _tx_add_provenance(
    tx: neo4j.AsyncTransaction,
    id: str,
    claim_id: str,
    type_val: str,
    agent: str,
    method: str,
    inputs: str,
    timestamp: str,
    signature: str | None,
    metadata: str,
) -> None:
    await tx.run(
        """
        CREATE (p:Provenance {
            id: $id,
            type: $type,
            agent: $agent,
            method: $method,
            inputs: $inputs,
            timestamp: $timestamp,
            signature: $signature,
            metadata: $metadata
        })
        WITH p
        MATCH (c:Claim {id: $claim_id})
        CREATE (c)-[:HAS_PROVENANCE]->(p)
        """,
        id=id,
        claim_id=claim_id,
        type=type_val,
        agent=agent,
        method=method,
        inputs=inputs,
        timestamp=timestamp,
        signature=signature,
        metadata=metadata,
    )


async def _tx_get_dependents(
    tx: neo4j.AsyncTransaction, claim_id: str
) -> list[Claim]:
    result = await tx.run(
        """
        MATCH (dependent:Claim)-[:DEPENDS_ON]->(target:Claim {id: $claim_id})
        RETURN dependent AS c
        """,
        claim_id=claim_id,
    )
    records = await result.data()
    return [_props_to_claim(dict(r["c"])) for r in records]


async def _tx_get_dependencies(
    tx: neo4j.AsyncTransaction, claim_id: str
) -> list[Claim]:
    result = await tx.run(
        """
        MATCH (src:Claim {id: $claim_id})-[:DEPENDS_ON]->(dep:Claim)
        RETURN dep AS c
        """,
        claim_id=claim_id,
    )
    records = await result.data()
    return [_props_to_claim(dict(r["c"])) for r in records]
