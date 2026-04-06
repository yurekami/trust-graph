"""TrustGraphEngine — async CRUD layer over the SQLite trust graph."""

from __future__ import annotations

import json
from datetime import datetime, timezone

import aiosqlite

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


def _row_to_entity(row: aiosqlite.Row) -> Entity:
    return Entity(
        id=row["id"],
        type=EntityType(row["type"]),
        name=row["name"],
        description=row["description"],
        formal_statement=row["formal_statement"],
        source_paper=row["source_paper"],
        created_at=_dt(row["created_at"]),
        tags=_jloads(row["tags"]),
    )


def _row_to_claim(row: aiosqlite.Row) -> Claim:
    return Claim(
        id=row["id"],
        entity_id=row["entity_id"],
        statement=row["statement"],
        formal_statement=row["formal_statement"],
        status=ClaimStatus(row["status"]),
        depends_on=_jloads(row["depends_on"]),
        created_at=_dt(row["created_at"]),
        updated_at=_dt(row["updated_at"]),
        metadata=_jloads(row["metadata"]),
    )


def _row_to_relation(row: aiosqlite.Row) -> Relation:
    return Relation(
        id=row["id"],
        source_id=row["source_id"],
        target_id=row["target_id"],
        relation_type=row["relation_type"],
        weight=row["weight"],
        created_at=_dt(row["created_at"]),
    )


def _row_to_trust_signal(row: aiosqlite.Row) -> TrustSignal:
    return TrustSignal(
        id=row["id"],
        claim_id=row["claim_id"],
        signal_type=SignalType(row["signal_type"]),
        source=row["source"],
        confidence=row["confidence"],
        evidence=row["evidence"],
        timestamp=_dt(row["timestamp"]),
        metadata=_jloads(row["metadata"]),
    )


def _row_to_provenance(row: aiosqlite.Row) -> Provenance:
    return Provenance(
        id=row["id"],
        type=ProvenanceType(row["type"]),
        agent=row["agent"],
        method=row["method"],
        inputs=_jloads(row["inputs"]),
        timestamp=_dt(row["timestamp"]),
        signature=row["signature"],
        metadata=_jloads(row["metadata"]),
    )


class TrustGraphEngine:
    """Async CRUD engine for the Scientific Trust Graph."""

    def __init__(self, conn: aiosqlite.Connection) -> None:
        self._conn = conn

    # ------------------------------------------------------------------
    # Entity operations
    # ------------------------------------------------------------------

    async def add_entity(self, entity: Entity) -> Entity:
        await self._conn.execute(
            """
            INSERT INTO entities
                (id, type, name, description, formal_statement, source_paper, created_at, tags)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                entity.id,
                entity.type.value,
                entity.name,
                entity.description,
                entity.formal_statement,
                entity.source_paper,
                _iso(entity.created_at),
                _jdumps(entity.tags),
            ),
        )
        await self._conn.commit()
        return entity

    async def get_entity(self, id: str) -> Entity | None:
        async with self._conn.execute(
            "SELECT * FROM entities WHERE id = ?", (id,)
        ) as cur:
            row = await cur.fetchone()
        return _row_to_entity(row) if row else None

    async def list_entities(
        self,
        type_filter: EntityType | None = None,
        limit: int = 50,
    ) -> list[Entity]:
        if type_filter is not None:
            async with self._conn.execute(
                "SELECT * FROM entities WHERE type = ? LIMIT ?",
                (type_filter.value, limit),
            ) as cur:
                rows = await cur.fetchall()
        else:
            async with self._conn.execute(
                "SELECT * FROM entities LIMIT ?", (limit,)
            ) as cur:
                rows = await cur.fetchall()
        return [_row_to_entity(r) for r in rows]

    async def search_entities(self, query: str) -> list[Entity]:
        pattern = f"%{query}%"
        async with self._conn.execute(
            "SELECT * FROM entities WHERE name LIKE ? OR description LIKE ?",
            (pattern, pattern),
        ) as cur:
            rows = await cur.fetchall()
        return [_row_to_entity(r) for r in rows]

    # ------------------------------------------------------------------
    # Claim operations
    # ------------------------------------------------------------------

    async def add_claim(self, claim: Claim) -> Claim:
        await self._conn.execute(
            """
            INSERT INTO claims
                (id, entity_id, statement, formal_statement, status,
                 depends_on, created_at, updated_at, metadata)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                claim.id,
                claim.entity_id,
                claim.statement,
                claim.formal_statement,
                claim.status.value,
                _jdumps(claim.depends_on),
                _iso(claim.created_at),
                _iso(claim.updated_at),
                _jdumps(claim.metadata),
            ),
        )
        await self._conn.commit()
        return claim

    async def get_claim(self, id: str) -> Claim | None:
        async with self._conn.execute(
            "SELECT * FROM claims WHERE id = ?", (id,)
        ) as cur:
            row = await cur.fetchone()
        return _row_to_claim(row) if row else None

    async def list_claims(
        self,
        entity_id: str | None = None,
        status: ClaimStatus | None = None,
        limit: int = 50,
    ) -> list[Claim]:
        conditions: list[str] = []
        params: list[object] = []

        if entity_id is not None:
            conditions.append("entity_id = ?")
            params.append(entity_id)
        if status is not None:
            conditions.append("status = ?")
            params.append(status.value)

        where = ("WHERE " + " AND ".join(conditions)) if conditions else ""
        params.append(limit)

        async with self._conn.execute(
            f"SELECT * FROM claims {where} LIMIT ?", params
        ) as cur:
            rows = await cur.fetchall()
        return [_row_to_claim(r) for r in rows]

    # ------------------------------------------------------------------
    # Relation operations
    # ------------------------------------------------------------------

    async def add_relation(self, relation: Relation) -> Relation:
        await self._conn.execute(
            """
            INSERT INTO relations
                (id, source_id, target_id, relation_type, weight, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                relation.id,
                relation.source_id,
                relation.target_id,
                relation.relation_type,
                relation.weight,
                _iso(relation.created_at),
            ),
        )
        await self._conn.commit()
        return relation

    async def get_relations(self, entity_id: str) -> list[Relation]:
        async with self._conn.execute(
            "SELECT * FROM relations WHERE source_id = ? OR target_id = ?",
            (entity_id, entity_id),
        ) as cur:
            rows = await cur.fetchall()
        return [_row_to_relation(r) for r in rows]

    # ------------------------------------------------------------------
    # Trust signal operations
    # ------------------------------------------------------------------

    async def add_trust_signal(self, signal: TrustSignal) -> TrustSignal:
        await self._conn.execute(
            """
            INSERT INTO trust_signals
                (id, claim_id, signal_type, source, confidence, evidence, timestamp, metadata)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                signal.id,
                signal.claim_id,
                signal.signal_type.value,
                signal.source,
                signal.confidence,
                signal.evidence,
                _iso(signal.timestamp),
                _jdumps(signal.metadata),
            ),
        )
        await self._conn.commit()
        return signal

    async def get_trust_cloud(self, claim_id: str) -> TrustCloud:
        async with self._conn.execute(
            "SELECT * FROM trust_signals WHERE claim_id = ?", (claim_id,)
        ) as cur:
            rows = await cur.fetchall()
        signals = [_row_to_trust_signal(r) for r in rows]
        cloud = TrustCloud(claim_id=claim_id, signals=signals)
        return cloud.recompute()

    # ------------------------------------------------------------------
    # Provenance operations
    # ------------------------------------------------------------------

    async def add_provenance(self, claim_id: str, provenance: Provenance) -> Provenance:
        await self._conn.execute(
            """
            INSERT INTO provenance
                (id, claim_id, type, agent, method, inputs, timestamp, signature, metadata)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                provenance.id,
                claim_id,
                provenance.type.value,
                provenance.agent,
                provenance.method,
                _jdumps(provenance.inputs),
                _iso(provenance.timestamp),
                provenance.signature,
                _jdumps(provenance.metadata),
            ),
        )
        await self._conn.commit()
        return provenance

    # ------------------------------------------------------------------
    # Dependency graph operations
    # ------------------------------------------------------------------

    async def get_dependents(self, claim_id: str) -> list[Claim]:
        """Return all claims whose depends_on list includes claim_id."""
        # SQLite JSON: use json_each to search the depends_on array
        async with self._conn.execute(
            """
            SELECT DISTINCT c.*
            FROM claims c, json_each(c.depends_on) dep
            WHERE dep.value = ?
            """,
            (claim_id,),
        ) as cur:
            rows = await cur.fetchall()
        return [_row_to_claim(r) for r in rows]

    async def get_dependencies(self, claim_id: str) -> list[Claim]:
        """Return all claims that claim_id depends on."""
        async with self._conn.execute(
            "SELECT depends_on FROM claims WHERE id = ?", (claim_id,)
        ) as cur:
            row = await cur.fetchone()
        if not row:
            return []
        dep_ids: list[str] = _jloads(row["depends_on"])
        if not dep_ids:
            return []
        placeholders = ",".join("?" * len(dep_ids))
        async with self._conn.execute(
            f"SELECT * FROM claims WHERE id IN ({placeholders})", dep_ids
        ) as cur:
            rows = await cur.fetchall()
        return [_row_to_claim(r) for r in rows]
