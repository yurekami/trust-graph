"""API routers for the Scientific Trust Graph."""

from trust_graph.api.attention import router as attention_router
from trust_graph.api.blueprints import router as blueprints_router
from trust_graph.api.claims import router as claims_router
from trust_graph.api.crypto import router as crypto_router
from trust_graph.api.lean import router as lean_router
from trust_graph.api.search import router as search_router
from trust_graph.api.stream import router as stream_router
from trust_graph.api.trust import router as trust_router

__all__ = [
    "attention_router",
    "claims_router",
    "trust_router",
    "blueprints_router",
    "search_router",
    "lean_router",
    "stream_router",
    "crypto_router",
]
