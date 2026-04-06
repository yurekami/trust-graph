"""Trust signal models — continuous trust as a stream, not a verdict."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum

from pydantic import BaseModel, Field

from .claim import _new_id, _utcnow


class SignalType(str, Enum):
    FORMAL_PROOF = "formal_proof"  # Lean/Isabelle verification
    PEER_REVIEW = "peer_review"  # human expert review
    REPLICATION = "replication"  # independent reproduction
    REFUTATION = "refutation"  # counter-evidence
    ANNOTATION = "annotation"  # community commentary
    CITATION = "citation"  # referenced by other work
    COMPUTATION = "computation"  # computational verification
    CRYPTOGRAPHIC = "cryptographic"  # signed attestation


class TrustSignal(BaseModel):
    """A single trust event contributing to a claim's trust cloud."""

    id: str = Field(default_factory=_new_id)
    claim_id: str
    signal_type: SignalType
    source: str  # who/what produced this signal
    confidence: float = Field(ge=0.0, le=1.0)  # signal strength
    evidence: str | None = None  # pointer to evidence (proof, paper, log)
    timestamp: datetime = Field(default_factory=_utcnow)
    metadata: dict = Field(default_factory=dict)


class TrustCloud(BaseModel):
    """Aggregated trust state for a claim — the continuous trust cloud."""

    claim_id: str
    signals: list[TrustSignal] = Field(default_factory=list)
    composite_score: float = 0.0  # weighted aggregate
    formal_verified: bool = False
    replication_count: int = 0
    refutation_count: int = 0
    last_updated: datetime = Field(default_factory=_utcnow)

    def recompute(self) -> TrustCloud:
        """Recompute composite score from signals. Returns new instance."""
        if not self.signals:
            return self.model_copy(update={"composite_score": 0.0})

        weights = {
            SignalType.FORMAL_PROOF: 1.0,
            SignalType.REPLICATION: 0.8,
            SignalType.COMPUTATION: 0.7,
            SignalType.CRYPTOGRAPHIC: 0.7,
            SignalType.PEER_REVIEW: 0.6,
            SignalType.CITATION: 0.3,
            SignalType.ANNOTATION: 0.2,
            SignalType.REFUTATION: -0.9,
        }

        weighted_sum = sum(
            s.confidence * weights.get(s.signal_type, 0.1) for s in self.signals
        )
        max_possible = sum(
            abs(weights.get(s.signal_type, 0.1)) for s in self.signals
        )
        score = max(0.0, min(1.0, (weighted_sum / max_possible + 1) / 2)) if max_possible else 0.0

        return self.model_copy(
            update={
                "composite_score": round(score, 4),
                "formal_verified": any(
                    s.signal_type == SignalType.FORMAL_PROOF and s.confidence > 0.9
                    for s in self.signals
                ),
                "replication_count": sum(
                    1 for s in self.signals if s.signal_type == SignalType.REPLICATION
                ),
                "refutation_count": sum(
                    1 for s in self.signals if s.signal_type == SignalType.REFUTATION
                ),
                "last_updated": _utcnow(),
            }
        )
