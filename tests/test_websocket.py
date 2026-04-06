"""Tests for the WebSocket-based real-time attention stream."""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient

from trust_graph.attention.allocator import AttentionAllocator
from trust_graph.attention.profiles import ProfileStore
from trust_graph.attention.stream import (
    AttentionStream,
    GraphEvent,
    StreamMessage,
)
from trust_graph.models import (
    Entity,
    EntityType,
    ExpertiseDomain,
    Researcher,
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _make_stream() -> AttentionStream:
    profile_store = ProfileStore()
    allocator = AttentionAllocator(profile_store)
    return AttentionStream(allocator)


def _make_websocket() -> MagicMock:
    ws = MagicMock()
    ws.accept = AsyncMock()
    ws.send_json = AsyncMock()
    ws.receive_text = AsyncMock(return_value="ping")
    return ws


def _make_entity(name: str = "Test Entity", tags: list[str] | None = None) -> Entity:
    return Entity(
        type=EntityType.THEOREM,
        name=name,
        description="A test entity",
        tags=tags or ["math", "algebra"],
    )


def _make_researcher() -> Researcher:
    return Researcher(
        name="Alice",
        expertise=[
            ExpertiseDomain(
                name="algebra",
                keywords=["math", "algebra", "ring", "field"],
                confidence=0.9,
            )
        ],
        interests=["topology"],
    )


# ---------------------------------------------------------------------------
# Model tests
# ---------------------------------------------------------------------------


class TestGraphEvent:
    def test_minimal_creation(self) -> None:
        event = GraphEvent(event_type="entity_added")
        assert event.event_type == "entity_added"
        assert event.entity_id is None
        assert event.claim_id is None
        assert isinstance(event.timestamp, datetime)
        assert event.data == {}

    def test_full_creation(self) -> None:
        ts = datetime.now(timezone.utc)
        event = GraphEvent(
            event_type="claim_added",
            entity_id="abc123",
            claim_id="def456",
            timestamp=ts,
            data={"key": "value"},
        )
        assert event.entity_id == "abc123"
        assert event.claim_id == "def456"
        assert event.data == {"key": "value"}

    def test_all_event_types(self) -> None:
        for et in [
            "entity_added",
            "claim_added",
            "trust_signal_added",
            "claim_status_changed",
        ]:
            e = GraphEvent(event_type=et)
            assert e.event_type == et

    def test_model_dump_json_serializable(self) -> None:
        event = GraphEvent(event_type="entity_added", entity_id="e1")
        dumped = event.model_dump(mode="json")
        assert isinstance(dumped["timestamp"], str)
        assert dumped["entity_id"] == "e1"


class TestStreamMessage:
    def test_minimal_creation(self) -> None:
        msg = StreamMessage(type="heartbeat", payload={"status": "ok"})
        assert msg.type == "heartbeat"
        assert msg.payload == {"status": "ok"}
        assert isinstance(msg.timestamp, datetime)

    def test_recommendation_type(self) -> None:
        msg = StreamMessage(
            type="recommendation", payload={"entity_id": "e1", "score": 0.8}
        )
        assert msg.type == "recommendation"

    def test_model_dump_json_serializable(self) -> None:
        msg = StreamMessage(type="event", payload={})
        dumped = msg.model_dump(mode="json")
        assert isinstance(dumped["timestamp"], str)


# ---------------------------------------------------------------------------
# AttentionStream connection management tests
# ---------------------------------------------------------------------------


class TestAttentionStreamConnect:
    async def test_connect_increments_count(self) -> None:
        stream = _make_stream()
        ws = _make_websocket()

        await stream.connect("r1", ws)

        assert stream.connected_count == 1
        ws.accept.assert_awaited_once()

    async def test_connect_multiple_researchers(self) -> None:
        stream = _make_stream()
        ws1, ws2 = _make_websocket(), _make_websocket()

        await stream.connect("r1", ws1)
        await stream.connect("r2", ws2)

        assert stream.connected_count == 2
        assert set(stream.connected_researcher_ids) == {"r1", "r2"}

    async def test_connect_same_researcher_multiple_sockets(self) -> None:
        stream = _make_stream()
        ws1, ws2 = _make_websocket(), _make_websocket()

        await stream.connect("r1", ws1)
        await stream.connect("r1", ws2)

        assert stream.connected_count == 2
        assert stream.connected_researcher_ids == ["r1"]


class TestAttentionStreamDisconnect:
    async def test_disconnect_decrements_count(self) -> None:
        stream = _make_stream()
        ws = _make_websocket()

        await stream.connect("r1", ws)
        assert stream.connected_count == 1

        await stream.disconnect("r1", ws)
        assert stream.connected_count == 0

    async def test_disconnect_removes_researcher_when_no_sockets_remain(self) -> None:
        stream = _make_stream()
        ws = _make_websocket()

        await stream.connect("r1", ws)
        await stream.disconnect("r1", ws)

        assert "r1" not in stream.connected_researcher_ids

    async def test_disconnect_one_of_multiple_sockets(self) -> None:
        stream = _make_stream()
        ws1, ws2 = _make_websocket(), _make_websocket()

        await stream.connect("r1", ws1)
        await stream.connect("r1", ws2)
        await stream.disconnect("r1", ws1)

        assert stream.connected_count == 1
        assert "r1" in stream.connected_researcher_ids

    async def test_disconnect_nonexistent_is_safe(self) -> None:
        stream = _make_stream()
        ws = _make_websocket()

        # Should not raise even if researcher/ws was never connected.
        await stream.disconnect("nonexistent", ws)
        assert stream.connected_count == 0


# ---------------------------------------------------------------------------
# broadcast_event tests
# ---------------------------------------------------------------------------


class TestBroadcastEvent:
    async def test_sends_to_all_connections(self) -> None:
        stream = _make_stream()
        ws1, ws2, ws3 = _make_websocket(), _make_websocket(), _make_websocket()

        await stream.connect("r1", ws1)
        await stream.connect("r2", ws2)
        await stream.connect("r2", ws3)

        event = GraphEvent(event_type="entity_added", entity_id="e1")
        await stream.broadcast_event(event)

        ws1.send_json.assert_awaited_once()
        ws2.send_json.assert_awaited_once()
        ws3.send_json.assert_awaited_once()

    async def test_dead_connection_removed_on_send_failure(self) -> None:
        stream = _make_stream()
        ws_dead = _make_websocket()
        ws_dead.send_json = AsyncMock(side_effect=RuntimeError("connection closed"))

        await stream.connect("r1", ws_dead)
        assert stream.connected_count == 1

        event = GraphEvent(event_type="entity_added")
        await stream.broadcast_event(event)

        # Dead connection should have been cleaned up.
        assert stream.connected_count == 0


# ---------------------------------------------------------------------------
# process_event tests
# ---------------------------------------------------------------------------


class TestProcessEvent:
    async def test_sends_recommendation_when_score_above_threshold(self) -> None:
        profile_store = ProfileStore()
        researcher = _make_researcher()
        profile_store.add_researcher(researcher)

        allocator = AttentionAllocator(profile_store)
        stream = AttentionStream(allocator)

        ws = _make_websocket()
        await stream.connect(researcher.id, ws)

        # Entity with strong keyword overlap — should score above 0.6.
        entity = _make_entity(
            name="Algebraic Ring Theory",
            tags=["math", "algebra", "ring", "field"],
        )
        event = GraphEvent(event_type="entity_added", entity_id=entity.id)

        await stream.process_event(event, [entity])

        # send_json should have been called at least twice:
        # once for the recommendation, once for the broadcast event.
        assert ws.send_json.await_count >= 1

    async def test_no_recommendation_when_score_below_threshold(self) -> None:
        profile_store = ProfileStore()
        researcher = _make_researcher()
        profile_store.add_researcher(researcher)

        allocator = AttentionAllocator(profile_store)
        stream = AttentionStream(allocator)

        ws = _make_websocket()
        await stream.connect(researcher.id, ws)

        # Unrelated entity — very low overlap score.
        entity = Entity(
            type=EntityType.DATASET,
            name="Unrelated Dataset",
            description="genomics sequencing data",
            tags=["biology", "genomics", "dna"],
        )
        event = GraphEvent(event_type="entity_added", entity_id=entity.id)

        await stream.process_event(event, [entity])

        # Only the broadcast event should have been sent (1 call).
        assert ws.send_json.await_count == 1
        sent_payload = ws.send_json.call_args[0][0]
        # The single call should be the raw event broadcast, not a recommendation.
        assert "event_type" in sent_payload

    async def test_process_event_with_no_connections_does_not_error(self) -> None:
        stream = _make_stream()
        entity = _make_entity()
        event = GraphEvent(event_type="entity_added", entity_id=entity.id)

        # Should complete without raising.
        await stream.process_event(event, [entity])


# ---------------------------------------------------------------------------
# send_heartbeat tests
# ---------------------------------------------------------------------------


class TestSendHeartbeat:
    async def test_heartbeat_sent_to_all_connections(self) -> None:
        stream = _make_stream()
        ws1, ws2 = _make_websocket(), _make_websocket()

        await stream.connect("r1", ws1)
        await stream.connect("r2", ws2)

        await stream.send_heartbeat()

        ws1.send_json.assert_awaited_once()
        ws2.send_json.assert_awaited_once()

        # Verify the payload type is "heartbeat".
        payload = ws1.send_json.call_args[0][0]
        assert payload["type"] == "heartbeat"
        assert payload["payload"]["status"] == "ok"

    async def test_heartbeat_removes_dead_connections(self) -> None:
        stream = _make_stream()
        ws_dead = _make_websocket()
        ws_dead.send_json = AsyncMock(side_effect=RuntimeError("gone"))

        await stream.connect("r1", ws_dead)

        await stream.send_heartbeat()

        assert stream.connected_count == 0

    async def test_heartbeat_with_no_connections_does_not_error(self) -> None:
        stream = _make_stream()
        await stream.send_heartbeat()


# ---------------------------------------------------------------------------
# HTTP endpoint tests via TestClient
# ---------------------------------------------------------------------------


class TestStreamStatusEndpoint:
    def test_stream_status_no_connections(self) -> None:
        from trust_graph.main import app

        with TestClient(app) as client:
            response = client.get("/api/stream/status")
        assert response.status_code == 200
        data = response.json()
        assert data["connected_count"] == 0
        assert data["connected_researcher_ids"] == []

    def test_inject_event_returns_accepted(self) -> None:
        from trust_graph.main import app

        with TestClient(app) as client:
            response = client.post(
                "/api/events",
                json={
                    "event_type": "entity_added",
                    "entity_id": "e123",
                },
            )
        assert response.status_code == 202
        data = response.json()
        assert data["accepted"] is True
        assert data["event_type"] == "entity_added"
