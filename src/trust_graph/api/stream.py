"""WebSocket and HTTP endpoints for the real-time attention stream."""

from __future__ import annotations

from fastapi import APIRouter, Request, WebSocket, WebSocketDisconnect

from trust_graph.attention.stream import GraphEvent, StreamMessage

router = APIRouter(tags=["stream"])


# ---------------------------------------------------------------------------
# WebSocket endpoint
# ---------------------------------------------------------------------------


@router.websocket("/ws/attention/{researcher_id}")
async def attention_websocket(
    researcher_id: str,
    websocket: WebSocket,
    request: Request,
) -> None:
    """Real-time attention stream for a researcher.

    Clients connect and receive live StreamMessage objects whenever new
    entities/claims are added to the graph.  Clients may send keepalive
    pings; any message received is silently consumed.
    """
    stream = request.app.state.stream
    await stream.connect(researcher_id, websocket)
    try:
        while True:
            # Consume any incoming keepalive pings from the client.
            await websocket.receive_text()
    except WebSocketDisconnect:
        await stream.disconnect(researcher_id, websocket)
    except Exception:  # noqa: BLE001
        await stream.disconnect(researcher_id, websocket)


# ---------------------------------------------------------------------------
# HTTP helper endpoints
# ---------------------------------------------------------------------------


@router.post("/api/events", status_code=202)
async def inject_event(event: GraphEvent, request: Request) -> dict:
    """Manually inject a GraphEvent (for testing / admin use).

    Broadcasts the event to all currently connected WebSocket clients.
    """
    stream = request.app.state.stream
    await stream.broadcast_event(event)
    return {"accepted": True, "event_type": event.event_type}


@router.get("/api/stream/status")
async def stream_status(request: Request) -> dict:
    """Return the current stream connection status."""
    stream = request.app.state.stream
    return {
        "connected_count": stream.connected_count,
        "connected_researcher_ids": stream.connected_researcher_ids,
    }
