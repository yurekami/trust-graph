"""Core domain models: Claims, Entities, and Provenance."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from uuid import uuid4

from pydantic import BaseModel, Field


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _new_id() -> str:
    return uuid4().hex[:16]


class EntityType(str, Enum):
    THEOREM = "theorem"
    DEFINITION = "definition"
    LEMMA = "lemma"
    CONJECTURE = "conjecture"
    CONSTRUCTION = "construction"
    DATASET = "dataset"
    METHOD = "method"
    RESULT = "result"


class ClaimStatus(str, Enum):
    PROPOSED = "proposed"
    UNDER_REVIEW = "under_review"
    VERIFIED = "verified"
    CONTESTED = "contested"
    REFUTED = "refuted"


class ProvenanceType(str, Enum):
    HUMAN_AUTHORED = "human_authored"
    AI_GENERATED = "ai_generated"
    AI_ASSISTED = "ai_assisted"
    FORMALLY_VERIFIED = "formally_verified"
    COMPUTATIONALLY_VERIFIED = "computationally_verified"
    CRYPTOGRAPHICALLY_SIGNED = "cryptographically_signed"


class Provenance(BaseModel):
    """Chain-of-custody for a claim: who generated it, how, on what."""

    id: str = Field(default_factory=_new_id)
    type: ProvenanceType
    agent: str  # human name, model ID, or system identifier
    method: str  # description of how the claim was produced
    inputs: list[str] = Field(default_factory=list)  # IDs of input claims/data
    timestamp: datetime = Field(default_factory=_utcnow)
    signature: str | None = None  # cryptographic signature if available
    metadata: dict = Field(default_factory=dict)


class Entity(BaseModel):
    """An atomic unit of mathematical/scientific knowledge."""

    id: str = Field(default_factory=_new_id)
    type: EntityType
    name: str
    description: str
    formal_statement: str | None = None  # Lean/Isabelle if available
    source_paper: str | None = None  # DOI or arXiv ID
    created_at: datetime = Field(default_factory=_utcnow)
    tags: list[str] = Field(default_factory=list)


class Claim(BaseModel):
    """A verifiable assertion linking entities with trust signals."""

    id: str = Field(default_factory=_new_id)
    entity_id: str  # the entity this claim is about
    statement: str  # natural language assertion
    formal_statement: str | None = None  # formal version if available
    status: ClaimStatus = ClaimStatus.PROPOSED
    provenance: list[Provenance] = Field(default_factory=list)
    depends_on: list[str] = Field(default_factory=list)  # IDs of claims this depends on
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)
    metadata: dict = Field(default_factory=dict)


class Relation(BaseModel):
    """A typed edge between entities in the trust graph."""

    id: str = Field(default_factory=_new_id)
    source_id: str
    target_id: str
    relation_type: str  # "depends_on", "generalizes", "refutes", "formalizes", etc.
    weight: float = 1.0
    provenance: Provenance | None = None
    created_at: datetime = Field(default_factory=_utcnow)
