"""Tests for cryptographic provenance signing and verification."""

from __future__ import annotations

import json

import pytest

from trust_graph.crypto.signing import (
    KeyPair,
    ProvenanceSigner,
    ProvenanceVerifier,
    VerificationResult,
)
from trust_graph.models.claim import (
    Claim,
    EntityType,
    Provenance,
    ProvenanceType,
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _make_provenance(agent: str = "test-agent") -> Provenance:
    return Provenance(
        type=ProvenanceType.CRYPTOGRAPHICALLY_SIGNED,
        agent=agent,
        method="test method",
    )


def _make_claim(agent: str = "test-agent") -> Claim:
    return Claim(
        entity_id="entity-001",
        statement="Test statement",
    )


# ---------------------------------------------------------------------------
# KeyPair generation
# ---------------------------------------------------------------------------


def test_generate_keypair_returns_signer_and_keypair() -> None:
    signer, keypair = ProvenanceSigner.generate_keypair("alice")
    assert isinstance(keypair, KeyPair)
    assert keypair.algorithm == "Ed25519"
    assert "BEGIN PUBLIC KEY" in keypair.public_key_pem
    assert "BEGIN PRIVATE KEY" in keypair.private_key_pem
    assert signer.signer_id == "alice"


def test_get_public_key_pem_matches_keypair() -> None:
    signer, keypair = ProvenanceSigner.generate_keypair("alice")
    assert signer.get_public_key_pem() == keypair.public_key_pem


# ---------------------------------------------------------------------------
# sign_provenance
# ---------------------------------------------------------------------------


def test_sign_provenance_produces_signature() -> None:
    signer, _ = ProvenanceSigner.generate_keypair("alice")
    prov = _make_provenance("alice")
    signed = signer.sign_provenance(prov)
    assert signed.signature is not None
    assert len(signed.signature) > 0


def test_sign_provenance_does_not_mutate_original() -> None:
    signer, _ = ProvenanceSigner.generate_keypair("alice")
    prov = _make_provenance("alice")
    signed = signer.sign_provenance(prov)
    assert prov.signature is None
    assert signed is not prov


def test_sign_provenance_is_deterministic_for_same_key() -> None:
    """Two signings of the same provenance with the same key produce the same signature
    because Ed25519 is deterministic."""
    signer, keypair = ProvenanceSigner.generate_keypair("alice")
    prov = _make_provenance("alice")
    sig1 = signer.sign_provenance(prov).signature
    sig2 = signer.sign_provenance(prov).signature
    assert sig1 == sig2


# ---------------------------------------------------------------------------
# verify_provenance — happy path
# ---------------------------------------------------------------------------


def test_signed_provenance_verifies_correctly() -> None:
    signer, keypair = ProvenanceSigner.generate_keypair("alice")
    prov = _make_provenance("alice")
    signed = signer.sign_provenance(prov)

    verifier = ProvenanceVerifier()
    verifier.add_trusted_key("alice", keypair.public_key_pem)
    result = verifier.verify_provenance(signed)

    assert result.valid is True
    assert result.signer_id == "alice"
    assert result.error is None


# ---------------------------------------------------------------------------
# verify_provenance — failure cases
# ---------------------------------------------------------------------------


def test_verify_fails_with_wrong_public_key() -> None:
    signer, _ = ProvenanceSigner.generate_keypair("alice")
    _, wrong_keypair = ProvenanceSigner.generate_keypair("bob")

    prov = _make_provenance("alice")
    signed = signer.sign_provenance(prov)

    verifier = ProvenanceVerifier()
    verifier.add_trusted_key("alice", wrong_keypair.public_key_pem)
    result = verifier.verify_provenance(signed)

    assert result.valid is False
    assert result.error is not None


def test_verify_fails_with_tampered_agent() -> None:
    signer, keypair = ProvenanceSigner.generate_keypair("alice")
    prov = _make_provenance("alice")
    signed = signer.sign_provenance(prov)

    # Tamper: change agent after signing
    tampered = signed.model_copy(update={"agent": "mallory"})

    verifier = ProvenanceVerifier()
    verifier.add_trusted_key("mallory", keypair.public_key_pem)
    result = verifier.verify_provenance(tampered)

    assert result.valid is False


def test_verify_fails_with_no_signature() -> None:
    signer, keypair = ProvenanceSigner.generate_keypair("alice")
    prov = _make_provenance("alice")  # no signature

    verifier = ProvenanceVerifier()
    verifier.add_trusted_key("alice", keypair.public_key_pem)
    result = verifier.verify_provenance(prov)

    assert result.valid is False
    assert "No signature" in (result.error or "")


def test_verify_fails_with_unknown_signer() -> None:
    signer, keypair = ProvenanceSigner.generate_keypair("alice")
    prov = _make_provenance("alice")
    signed = signer.sign_provenance(prov)

    verifier = ProvenanceVerifier()
    # Do NOT register alice's key
    result = verifier.verify_provenance(signed)

    assert result.valid is False
    assert result.error is not None


# ---------------------------------------------------------------------------
# verify_chain
# ---------------------------------------------------------------------------


def _build_chain(signer: ProvenanceSigner, length: int = 3) -> list[Provenance]:
    """Build a valid signed provenance chain."""
    chain: list[Provenance] = []
    prev_ids: list[str] = []
    for i in range(length):
        prov = Provenance(
            type=ProvenanceType.CRYPTOGRAPHICALLY_SIGNED,
            agent=signer.signer_id,
            method=f"step {i}",
            inputs=list(prev_ids),
        )
        signed = signer.sign_provenance(prov)
        prev_ids = [signed.id]
        chain.append(signed)
    return chain


def test_verify_chain_valid() -> None:
    signer, keypair = ProvenanceSigner.generate_keypair("alice")
    chain = _build_chain(signer, 3)

    verifier = ProvenanceVerifier()
    verifier.add_trusted_key("alice", keypair.public_key_pem)
    results = verifier.verify_chain(chain)

    assert len(results) == 3
    assert all(r.valid for r in results)


def test_verify_chain_detects_tampered_middle_element() -> None:
    signer, keypair = ProvenanceSigner.generate_keypair("alice")
    chain = _build_chain(signer, 3)

    # Tamper with the middle record's method after signing
    tampered_middle = chain[1].model_copy(update={"method": "TAMPERED"})
    broken_chain = [chain[0], tampered_middle, chain[2]]

    verifier = ProvenanceVerifier()
    verifier.add_trusted_key("alice", keypair.public_key_pem)
    results = verifier.verify_chain(broken_chain)

    # Middle element should fail verification
    assert results[0].valid is True
    assert results[1].valid is False


def test_verify_chain_detects_broken_input_reference() -> None:
    """A provenance record whose inputs reference IDs not in the chain is invalid."""
    signer, keypair = ProvenanceSigner.generate_keypair("alice")

    # Build two independent records (no input linkage)
    p1 = signer.sign_provenance(
        Provenance(
            type=ProvenanceType.CRYPTOGRAPHICALLY_SIGNED,
            agent=signer.signer_id,
            method="step 0",
            inputs=[],
        )
    )
    # p2 claims to depend on a nonexistent ID
    p2_unsigned = Provenance(
        type=ProvenanceType.CRYPTOGRAPHICALLY_SIGNED,
        agent=signer.signer_id,
        method="step 1",
        inputs=["nonexistent-id-000"],
    )
    p2 = signer.sign_provenance(p2_unsigned)

    verifier = ProvenanceVerifier()
    verifier.add_trusted_key("alice", keypair.public_key_pem)
    results = verifier.verify_chain([p1, p2])

    assert results[0].valid is True
    assert results[1].valid is False
    assert "Chain integrity broken" in (results[1].error or "")


# ---------------------------------------------------------------------------
# sign_claim
# ---------------------------------------------------------------------------


def test_sign_claim_adds_signed_provenance() -> None:
    signer, keypair = ProvenanceSigner.generate_keypair("alice")
    claim = _make_claim()
    signed_claim = signer.sign_claim(claim)

    assert len(signed_claim.provenance) == len(claim.provenance) + 1
    new_prov = signed_claim.provenance[-1]
    assert new_prov.type == ProvenanceType.CRYPTOGRAPHICALLY_SIGNED
    assert new_prov.agent == "alice"
    assert new_prov.signature is not None


def test_sign_claim_is_immutable() -> None:
    signer, _ = ProvenanceSigner.generate_keypair("alice")
    claim = _make_claim()
    signed_claim = signer.sign_claim(claim)

    assert claim is not signed_claim
    assert len(claim.provenance) == 0


def test_sign_claim_signed_provenance_verifies() -> None:
    signer, keypair = ProvenanceSigner.generate_keypair("alice")
    claim = _make_claim()
    signed_claim = signer.sign_claim(claim)
    new_prov = signed_claim.provenance[-1]

    verifier = ProvenanceVerifier()
    verifier.add_trusted_key("alice", keypair.public_key_pem)
    result = verifier.verify_provenance(new_prov)

    assert result.valid is True


# ---------------------------------------------------------------------------
# _canonical_json
# ---------------------------------------------------------------------------


def test_canonical_json_is_deterministic() -> None:
    signer, _ = ProvenanceSigner.generate_keypair("alice")
    obj = {"z": 1, "a": 2, "m": [3, 1, 2]}

    out1 = signer._canonical_json(obj)
    out2 = signer._canonical_json(obj)
    assert out1 == out2


def test_canonical_json_sorts_keys() -> None:
    signer, _ = ProvenanceSigner.generate_keypair("alice")
    obj_a = {"b": 1, "a": 2}
    obj_b = {"a": 2, "b": 1}

    assert signer._canonical_json(obj_a) == signer._canonical_json(obj_b)


def test_canonical_json_is_compact() -> None:
    signer, _ = ProvenanceSigner.generate_keypair("alice")
    result = signer._canonical_json({"key": "value"}).decode()
    assert " " not in result
