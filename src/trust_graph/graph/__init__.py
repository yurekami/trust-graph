"""Graph storage layer: schema initialisation and CRUD engine."""

from .engine import TrustGraphEngine
from .neo4j_engine import Neo4jGraphEngine
from .schema import init_db

__all__ = ["TrustGraphEngine", "Neo4jGraphEngine", "init_db", "create_engine"]


async def create_engine(backend: str = "sqlite", **kwargs):
    """Factory that returns a configured graph engine for the given backend.

    Parameters
    ----------
    backend:
        ``"sqlite"`` (default) or ``"neo4j"``.
    **kwargs:
        For SQLite: ``db_path`` (default ``"trust_graph.db"``).
        For Neo4j: ``uri`` and ``auth`` (tuple of username, password).
    """
    if backend == "neo4j":
        return await Neo4jGraphEngine.create(kwargs["uri"], kwargs["auth"])
    conn = await init_db(kwargs.get("db_path", "trust_graph.db"))
    return TrustGraphEngine(conn)
