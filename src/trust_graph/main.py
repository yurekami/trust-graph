"""FastAPI application entry point for the Scientific Trust Graph."""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from trust_graph.api import (
    attention_router,
    blueprints_router,
    claims_router,
    crypto_router,
    lean_router,
    search_router,
    stream_router,
    trust_router,
)
from trust_graph.attention import AttentionAllocator, AttentionStream, ProfileStore
from trust_graph.graph.engine import TrustGraphEngine
from trust_graph.graph.schema import init_db

_PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
STATIC_DIR = os.path.join(_PROJECT_ROOT, "static")
DIST_DIR = os.path.join(STATIC_DIR, "dist")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    conn = await init_db("trust_graph.db")
    app.state.engine = TrustGraphEngine(conn)
    profile_store = ProfileStore()
    allocator = AttentionAllocator(profile_store)
    app.state.stream = AttentionStream(allocator)
    try:
        yield
    finally:
        await conn.close()


app = FastAPI(
    title="Scientific Trust Graph",
    version="0.1.0",
    description="Entity-centric knowledge platform with continuous trust signals",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(attention_router)
app.include_router(claims_router)
app.include_router(trust_router)
app.include_router(blueprints_router)
app.include_router(search_router)
app.include_router(lean_router)
app.include_router(stream_router)
app.include_router(crypto_router)

app.mount("/assets", StaticFiles(directory=os.path.join(DIST_DIR, "assets")), name="assets")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/api/status")
async def status() -> dict:
    return {
        "name": "Scientific Trust Graph",
        "version": "0.1.0",
        "status": "running",
    }


@app.get("/{full_path:path}")
async def spa_fallback(full_path: str) -> FileResponse:
    """Serve React SPA — all non-API routes return index.html."""
    file_path = os.path.join(DIST_DIR, full_path)
    if os.path.isfile(file_path):
        return FileResponse(file_path)
    return FileResponse(os.path.join(DIST_DIR, "index.html"))
