"""Cryptographic signing and verification for provenance records."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone

from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)
from cryptography.hazmat.primitives.serialization import (
    Encoding,
    NoEncryption,
    PrivateFormat,
    PublicFormat,
    load_pem_private_key,
    load_pem_public_key,
)
from pydantic import BaseModel, Field

from trust_graph.models.claim import Claim, Provenance, ProvenanceType


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class KeyPair(BaseModel):
    """Serialized Ed25519 key pair."""

    public_key_pem: str
    private_key_pem: str
    algorithm: str = "Ed25519"
    created_at: datetime = Field(default_factory=_utcnow)


class SignedPayload(BaseModel):
    """Metadata about a signed payload."""

    payload_hash: str
    signature_hex: str
    signer_id: str
    algorithm: str
    timestamp: datetime = Field(default_factory=_utcnow)


class VerificationResult(BaseModel):
    """Result of verifying a cryptographic signature."""

    valid: bool
    signer_id: str
    payload_hash: str
    error: str | None = None


class ProvenanceSigner:
    """Signs provenance records and claims with Ed25519."""

    def __init__(self, signer_id: str, private_key_pem: str | None = None) -> None:
        self.signer_id = signer_id
        if private_key_pem is not None:
            loaded = load_pem_private_key(private_key_pem.encode(), password=None)
            if not isinstance(loaded, Ed25519PrivateKey):
                raise ValueError("Provided PEM is not an Ed25519 private key")
            self._private_key: Ed25519PrivateKey = loaded
        else:
            self._private_key = Ed25519PrivateKey.generate()
        self._public_key: Ed25519PublicKey = self._private_key.public_key()

    @classmethod
    def generate_keypair(cls, signer_id: str) -> tuple[ProvenanceSigner, KeyPair]:
        """Generate a new Ed25519 key pair. Returns (signer, serialized KeyPair)."""
        signer = cls(signer_id)
        private_pem = signer._private_key.private_bytes(
            Encoding.PEM,
            PrivateFormat.PKCS8,
            NoEncryption(),
        ).decode()
        public_pem = signer.get_public_key_pem()
        keypair = KeyPair(
            public_key_pem=public_pem,
            private_key_pem=private_pem,
        )
        return signer, keypair

    def get_public_key_pem(self) -> str:
        """Serialize the public key to PEM format."""
        return self._public_key.public_bytes(
            Encoding.PEM,
            PublicFormat.SubjectPublicKeyInfo,
        ).decode()

    def sign_provenance(self, provenance: Provenance) -> Provenance:
        """Sign a provenance record. Returns a NEW Provenance with signature set."""
        payload_bytes = self._canonical_json(
            provenance.model_dump(exclude={"signature"})
        )
        digest = hashlib.sha256(payload_bytes).digest()
        sig_bytes = self._private_key.sign(digest)
        return provenance.model_copy(update={"signature": sig_bytes.hex()})

    def sign_claim(self, claim: Claim) -> Claim:
        """Append a signed CRYPTOGRAPHICALLY_SIGNED provenance record to a claim."""
        prov = Provenance(
            type=ProvenanceType.CRYPTOGRAPHICALLY_SIGNED,
            agent=self.signer_id,
            method="Ed25519 signature over SHA-256 hash of canonical provenance JSON",
            inputs=[p.id for p in claim.provenance],
        )
        signed_prov = self.sign_provenance(prov)
        return claim.model_copy(
            update={"provenance": list(claim.provenance) + [signed_prov]}
        )

    def _canonical_json(self, obj: dict) -> bytes:
        """Produce canonical (sorted-keys, compact) JSON bytes."""
        return json.dumps(obj, sort_keys=True, separators=(",", ":"), default=str).encode(
            "utf-8"
        )


class ProvenanceVerifier:
    """Verifies Ed25519-signed provenance records."""

    def __init__(self) -> None:
        self._trusted_keys: dict[str, Ed25519PublicKey] = {}

    def add_trusted_key(self, signer_id: str, public_key_pem: str) -> None:
        """Register a trusted public key for a signer."""
        loaded = load_pem_public_key(public_key_pem.encode())
        if not isinstance(loaded, Ed25519PublicKey):
            raise ValueError("Provided PEM is not an Ed25519 public key")
        self._trusted_keys[signer_id] = loaded

    def verify_provenance(self, provenance: Provenance) -> VerificationResult:
        """Verify the cryptographic signature on a provenance record."""
        signer_id = provenance.agent
        payload_hash = ""

        if provenance.signature is None:
            return VerificationResult(
                valid=False,
                signer_id=signer_id,
                payload_hash=payload_hash,
                error="No signature present",
            )

        public_key = self._trusted_keys.get(signer_id)
        if public_key is None:
            return VerificationResult(
                valid=False,
                signer_id=signer_id,
                payload_hash=payload_hash,
                error=f"No trusted key registered for signer {signer_id!r}",
            )

        payload_bytes = _canonical_json_for_verify(
            provenance.model_dump(exclude={"signature"})
        )
        digest = hashlib.sha256(payload_bytes).digest()
        payload_hash = digest.hex()

        try:
            sig_bytes = bytes.fromhex(provenance.signature)
            public_key.verify(sig_bytes, digest)
            return VerificationResult(
                valid=True,
                signer_id=signer_id,
                payload_hash=payload_hash,
            )
        except Exception as exc:
            return VerificationResult(
                valid=False,
                signer_id=signer_id,
                payload_hash=payload_hash,
                error=str(exc),
            )

    def verify_chain(self, provenances: list[Provenance]) -> list[VerificationResult]:
        """Verify each provenance in a chain and check chain integrity."""
        results: list[VerificationResult] = []
        previous_ids: set[str] = set()

        for i, prov in enumerate(provenances):
            result = self.verify_provenance(prov)

            # Chain integrity: every input reference in this record must have
            # appeared as the id of a previous record in the chain.
            if result.valid and i > 0 and prov.inputs:
                missing = [inp for inp in prov.inputs if inp not in previous_ids]
                if missing:
                    result = VerificationResult(
                        valid=False,
                        signer_id=result.signer_id,
                        payload_hash=result.payload_hash,
                        error=f"Chain integrity broken: inputs {missing!r} not found in prior provenance IDs",
                    )

            previous_ids.add(prov.id)
            results.append(result)

        return results


def _canonical_json_for_verify(obj: dict) -> bytes:
    """Module-level canonical JSON helper (same algorithm as ProvenanceSigner)."""
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), default=str).encode(
        "utf-8"
    )
