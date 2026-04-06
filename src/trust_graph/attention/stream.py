"""WebSocket-based real-time attention stream for the trust graph."""

from __future__ import annotations

from datetime import datetime

from fastapi import WebSocket
from pydantic import BaseModel, Field

from trust_graph.models.claim import Claim, Entity, _utcnow

from .allocator import AttentionAllocator

# Minimum relevance score to push a live recommendation.
_RECOMMENDATION_THRESHOLD = 0.6


class GraphEvent(BaseModel):
    """An event representing a change in the trust graph."""

    event_type: str  # "entity_added" | "claim_added" | "trust_signal_added" | "claim_status_changed"
    entity_id: str | None = None
    claim_id: str | None = None
    timestamp: datetime = Field(default_factory=_utcnow)
    data: dict = Field(default_factory=dict)


class StreamMessage(BaseModel):
    """A message sent over the WebSocket stream to a researcher."""

    type: str  # "recommendation" | "event" | "digest" | "heartbeat"
    payload: dict
    timestamp: datetime = Field(default_factory=_utcnow)


class AttentionStream:
    """Manages WebSocket connections and broadcasts attention recommendations."""

    def __init__(self, allocator: AttentionAllocator) -> None:
        self._allocator = allocator
        # researcher_id -> list of active WebSocket connections
        self._connections: dict[str, list[WebSocket]] = {}

    # ------------------------------------------------------------------
    # Connection management
    # ------------------------------------------------------------------

    async def connect(self, researcher_id: str, websocket: WebSocket) -> None:
        """Accept and register a WebSocket connection for a researcher."""
        await websocket.accept()
        existing = self._connections.get(researcher_id, [])
        self._connections = {
            **self._connections,
            researcher_id: existing + [websocket],
        }

    async def disconnect(self, researcher_id: str, websocket: WebSocket) -> None:
        """Remove a WebSocket connection for a researcher."""
        existing = self._connections.get(researcher_id, [])
        updated = [ws for ws in existing if ws is not websocket]
        if updated:
            self._connections = {**self._connections, researcher_id: updated}
        else:
            self._connections = {
                k: v for k, v in self._connections.items() if k != researcher_id
            }

    # ------------------------------------------------------------------
    # Broadcasting
    # ------------------------------------------------------------------

    async def broadcast_event(self, event: GraphEvent) -> None:
        """Send a GraphEvent as JSON to ALL connected clients."""
        payload = event.model_dump(mode="json")
        dead: list[tuple[str, WebSocket]] = []

        for researcher_id, sockets in self._connections.items():
            for ws in sockets:
                try:
                    await ws.send_json(payload)
                except Exception:  # noqa: BLE001
                    dead.append((researcher_id, ws))

        for researcher_id, ws in dead:
            await self.disconnect(researcher_id, ws)

    async def notify_researcher(
        self, researcher_id: str, message: StreamMessage
    ) -> None:
        """Send a StreamMessage to all connections belonging to one researcher."""
        sockets = self._connections.get(researcher_id, [])
        payload = message.model_dump(mode="json")
        dead: list[WebSocket] = []

        for ws in sockets:
            try:
                await ws.send_json(payload)
            except Exception:  # noqa: BLE001
                dead.append(ws)

        for ws in dead:
            await self.disconnect(researcher_id, ws)

    # ------------------------------------------------------------------
    # Event processing
    # ------------------------------------------------------------------

    async def process_event(
        self,
        event: GraphEvent,
        entities: list[Entity],
        claims: list[Claim] | None = None,
    ) -> None:
        """Process a graph event: push recommendations to interested researchers.

        For each connected researcher whose top recommendation scores above the
        threshold, send a StreamMessage of type "recommendation".  The raw
        event is always broadcast to all connections regardless.
        """
        # 1. Compute and push targeted recommendations per researcher.
        for researcher_id in list(self._connections.keys()):
            recommendations = self._allocator.recommend(
                researcher_id, entities, claims, n=5
            )
            top = recommendations[0] if recommendations else None
            if top is not None and top.relevance_score > _RECOMMENDATION_THRESHOLD:
                message = StreamMessage(
                    type="recommendation",
                    payload=top.model_dump(mode="json"),
                )
                await self.notify_researcher(researcher_id, message)

        # 2. Broadcast the raw event to every connection.
        await self.broadcast_event(event)

    async def send_heartbeat(self) -> None:
        """Send a heartbeat message to all connections for keepalive."""
        message = StreamMessage(
            type="heartbeat",
            payload={"status": "ok"},
        )
        payload = message.model_dump(mode="json")
        dead: list[tuple[str, WebSocket]] = []

        for researcher_id, sockets in self._connections.items():
            for ws in sockets:
                try:
                    await ws.send_json(payload)
                except Exception:  # noqa: BLE001
                    dead.append((researcher_id, ws))

        for researcher_id, ws in dead:
            await self.disconnect(researcher_id, ws)

    # ------------------------------------------------------------------
    # Properties
    # ------------------------------------------------------------------

    @property
    def connected_count(self) -> int:
        """Total number of active WebSocket connections across all researchers."""
        return sum(len(sockets) for sockets in self._connections.values())

    @property
    def connected_researcher_ids(self) -> list[str]:
        """List of researcher IDs that have at least one active connection."""
        return list(self._connections.keys())
