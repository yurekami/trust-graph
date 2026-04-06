"""Cryptographic signing and verification endpoints."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from trust_graph.crypto.signing import (
    KeyPair,
    ProvenanceSigner,
    ProvenanceVerifier,
    VerificationResult,
)
from trust_graph.models.claim import Provenance

router = APIRouter(prefix="/api/crypto", tags=["crypto"])


# ---------------------------------------------------------------------------
# Request/response models
# ---------------------------------------------------------------------------


class GenerateKeyPairResponse(BaseModel):
    signer_id: str
    public_key_pem: str
    algorithm: str = "Ed25519"


class SignProvenanceRequest(BaseModel):
    provenance: Provenance
    signer_id: str
    private_key_pem: str


class VerifyProvenanceRequest(BaseModel):
    provenance: Provenance
    public_key_pem: str


class VerifyChainRequest(BaseModel):
    provenances: list[Provenance]
    public_key_pem: str


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.post("/keys/generate", response_model=GenerateKeyPairResponse, status_code=201)
async def generate_keypair(signer_id: str) -> GenerateKeyPairResponse:
    """Generate a new Ed25519 key pair. Returns public key only — never the private key."""
    signer, keypair = ProvenanceSigner.generate_keypair(signer_id)
    return GenerateKeyPairResponse(
        signer_id=signer_id,
        public_key_pem=keypair.public_key_pem,
    )


@router.post("/sign/provenance", response_model=Provenance)
async def sign_provenance(body: SignProvenanceRequest) -> Provenance:
    """Sign a provenance record with the supplied private key."""
    try:
        signer = ProvenanceSigner(body.signer_id, private_key_pem=body.private_key_pem)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid private key: {exc}") from exc
    return signer.sign_provenance(body.provenance)


@router.post("/verify/provenance", response_model=VerificationResult)
async def verify_provenance(body: VerifyProvenanceRequest) -> VerificationResult:
    """Verify the signature on a provenance record."""
    verifier = ProvenanceVerifier()
    signer_id = body.provenance.agent
    try:
        verifier.add_trusted_key(signer_id, body.public_key_pem)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid public key: {exc}") from exc
    return verifier.verify_provenance(body.provenance)


@router.post("/verify/chain", response_model=list[VerificationResult])
async def verify_chain(body: VerifyChainRequest) -> list[VerificationResult]:
    """Verify a chain of provenance records."""
    verifier = ProvenanceVerifier()
    # Collect all unique signer IDs from the chain and register the public key for each.
    signer_ids = {p.agent for p in body.provenances}
    try:
        for sid in signer_ids:
            verifier.add_trusted_key(sid, body.public_key_pem)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid public key: {exc}") from exc
    return verifier.verify_chain(body.provenances)
