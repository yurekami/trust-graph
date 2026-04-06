"""SQL schema and database initialization for the Scientific Trust Graph."""

from __future__ import annotations

import aiosqlite

_DDL = """
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS entities (
    id              TEXT PRIMARY KEY,
    type            TEXT NOT NULL,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL,
    formal_statement TEXT,
    source_paper    TEXT,
    created_at      TEXT NOT NULL,
    tags            TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_entities_type ON entities (type);

CREATE TABLE IF NOT EXISTS claims (
    id               TEXT PRIMARY KEY,
    entity_id        TEXT NOT NULL REFERENCES entities(id),
    statement        TEXT NOT NULL,
    formal_statement TEXT,
    status           TEXT NOT NULL DEFAULT 'proposed',
    depends_on       TEXT NOT NULL DEFAULT '[]',
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL,
    metadata         TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_claims_entity_id ON claims (entity_id);
CREATE INDEX IF NOT EXISTS idx_claims_status    ON claims (status);

CREATE TABLE IF NOT EXISTS relations (
    id            TEXT PRIMARY KEY,
    source_id     TEXT NOT NULL REFERENCES entities(id),
    target_id     TEXT NOT NULL REFERENCES entities(id),
    relation_type TEXT NOT NULL,
    weight        REAL NOT NULL DEFAULT 1.0,
    created_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_relations_source_id ON relations (source_id);
CREATE INDEX IF NOT EXISTS idx_relations_target_id ON relations (target_id);

CREATE TABLE IF NOT EXISTS provenance (
    id        TEXT PRIMARY KEY,
    claim_id  TEXT NOT NULL REFERENCES claims(id),
    type      TEXT NOT NULL,
    agent     TEXT NOT NULL,
    method    TEXT NOT NULL,
    inputs    TEXT NOT NULL DEFAULT '[]',
    timestamp TEXT NOT NULL,
    signature TEXT,
    metadata  TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_provenance_claim_id ON provenance (claim_id);

CREATE TABLE IF NOT EXISTS trust_signals (
    id          TEXT PRIMARY KEY,
    claim_id    TEXT NOT NULL REFERENCES claims(id),
    signal_type TEXT NOT NULL,
    source      TEXT NOT NULL,
    confidence  REAL NOT NULL,
    evidence    TEXT,
    timestamp   TEXT NOT NULL,
    metadata    TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_trust_signals_claim_id ON trust_signals (claim_id);
"""


async def init_db(db_path: str) -> aiosqlite.Connection:
    """Open (or create) the SQLite database and apply the schema.

    Returns an open aiosqlite.Connection with row_factory set so that
    rows behave like dicts.
    """
    conn = await aiosqlite.connect(db_path)
    conn.row_factory = aiosqlite.Row
    await conn.executescript(_DDL)
    await conn.commit()
    return conn
