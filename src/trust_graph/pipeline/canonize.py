"""Canonization queue: review and integrate formalized proofs into libraries."""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any

from pydantic import BaseModel, Field

from trust_graph.models.claim import _new_id, _utcnow


class CanonizationStatus(str, Enum):
    PENDING = "pending"
    IN_REVIEW = "in_review"
    APPROVED = "approved"
    REJECTED = "rejected"
    INTEGRATED = "integrated"


class CanonizationEntry(BaseModel):
    id: str = Field(default_factory=_new_id)
    blueprint_id: str
    formal_code: str
    target_library: str = "mathlib"
    status: CanonizationStatus = CanonizationStatus.PENDING
    reviewer: str | None = None
    review_notes: str | None = None
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)


class CanonizationQueue:
    """In-memory queue for managing canonization of formalized proofs."""

    def __init__(self) -> None:
        self._entries: list[CanonizationEntry] = []

    def submit(self, entry: CanonizationEntry) -> CanonizationEntry:
        """Add an entry to the queue and return it unchanged."""
        self._entries = [*self._entries, entry]
        return entry

    def list_pending(self) -> list[CanonizationEntry]:
        """Return all entries with PENDING status."""
        return [e for e in self._entries if e.status == CanonizationStatus.PENDING]

    def review(
        self,
        entry_id: str,
        approved: bool,
        reviewer: str,
        notes: str,
    ) -> CanonizationEntry:
        """Update an entry's review outcome and return the updated entry.

        Raises ``KeyError`` if no entry with ``entry_id`` exists.
        """
        for existing in self._entries:
            if existing.id == entry_id:
                new_status = (
                    CanonizationStatus.APPROVED
                    if approved
                    else CanonizationStatus.REJECTED
                )
                updated = existing.model_copy(
                    update={
                        "status": new_status,
                        "reviewer": reviewer,
                        "review_notes": notes,
                        "updated_at": _utcnow(),
                    }
                )
                self._entries = [
                    updated if e.id == entry_id else e for e in self._entries
                ]
                return updated
        raise KeyError(f"No canonization entry with id={entry_id!r}")

    def get_stats(self) -> dict[str, Any]:
        """Return counts of entries grouped by status."""
        counts: dict[str, int] = {s.value: 0 for s in CanonizationStatus}
        for entry in self._entries:
            counts[entry.status.value] += 1
        return {"total": len(self._entries), "by_status": counts}
