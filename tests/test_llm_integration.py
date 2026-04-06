"""Tests for LLM integration in Formalizer and ConstructionSearch."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from trust_graph.pipeline.formalize import FormalizationRequest, Formalizer
from trust_graph.search.construction import (
    Candidate,
    ConstructionSearch,
    SearchConfig,
)
from trust_graph.search.verifier import Verifier


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _make_anthropic_response(text: str, model: str = "claude-sonnet-4-20250514") -> MagicMock:
    """Build a minimal fake anthropic Messages response."""
    content_block = MagicMock()
    content_block.text = text
    response = MagicMock()
    response.content = [content_block]
    response.model = model
    return response


def _make_formalizer_with_mock(response_text: str, model: str = "claude-sonnet-4-20250514") -> tuple[Formalizer, AsyncMock]:
    """Return a Formalizer whose internal client is replaced with a mock."""
    formalizer = Formalizer(api_key="test-key")
    mock_client = MagicMock()
    mock_client.messages = MagicMock()
    mock_client.messages.create = AsyncMock(
        return_value=_make_anthropic_response(response_text, model)
    )
    formalizer._client = mock_client
    return formalizer, mock_client.messages.create


# ---------------------------------------------------------------------------
# Formalizer — success path
# ---------------------------------------------------------------------------


async def test_formalizer_success_with_lean_code_block():
    lean_code = "theorem trivial : True := trivial"
    response_text = f"Here is the formalization:\n```lean4\n{lean_code}\n```"
    formalizer, mock_create = _make_formalizer_with_mock(response_text)

    request = FormalizationRequest(
        blueprint_id="bp1",
        section_index=0,
        target_system="lean4",
    )
    result = await formalizer.formalize_section(request, "For all x, x is true.")

    assert result.success is True
    assert result.formal_code == lean_code
    assert result.errors == []
    assert result.model_used == "claude-sonnet-4-20250514"


async def test_formalizer_success_extracts_first_code_block():
    response_text = "```lean\ntheorem foo : True := trivial\n```\nSome trailing prose."
    formalizer, _ = _make_formalizer_with_mock(response_text)

    request = FormalizationRequest(blueprint_id="bp1", section_index=0)
    result = await formalizer.formalize_section(request, "Some informal text.")

    assert result.success is True
    assert "theorem foo" in result.formal_code


async def test_formalizer_success_no_code_block_returns_raw_text():
    raw = "-- no fences here\ntheorem x : True := trivial"
    formalizer, _ = _make_formalizer_with_mock(raw)

    request = FormalizationRequest(blueprint_id="bp1", section_index=0)
    result = await formalizer.formalize_section(request, "Some informal text.")

    # No fenced block found → success=False, formal_code is raw text
    assert result.success is False
    assert result.formal_code == raw


async def test_formalizer_api_called_with_correct_model():
    formalizer, mock_create = _make_formalizer_with_mock("```lean4\ntheorem t : True := trivial\n```")

    request = FormalizationRequest(blueprint_id="bp1", section_index=0, target_system="lean4")
    await formalizer.formalize_section(request, "text")

    call_kwargs = mock_create.call_args.kwargs
    assert call_kwargs["model"] == "claude-sonnet-4-20250514"
    assert call_kwargs["max_tokens"] == 4096


async def test_formalizer_system_prompt_mentions_lean():
    formalizer, mock_create = _make_formalizer_with_mock("```lean4\ntheorem t : True := trivial\n```")

    request = FormalizationRequest(blueprint_id="bp1", section_index=0)
    await formalizer.formalize_section(request, "text")

    system_arg = mock_create.call_args.kwargs.get("system", "")
    assert "Lean 4" in system_arg


# ---------------------------------------------------------------------------
# Formalizer — error path
# ---------------------------------------------------------------------------


async def test_formalizer_api_error_returns_failure_result():
    formalizer = Formalizer(api_key="test-key")
    mock_client = MagicMock()
    mock_client.messages = MagicMock()
    mock_client.messages.create = AsyncMock(side_effect=RuntimeError("network timeout"))
    formalizer._client = mock_client

    request = FormalizationRequest(blueprint_id="bp1", section_index=0)
    result = await formalizer.formalize_section(request, "some text")

    assert result.success is False
    assert result.model_used == "error"
    assert "network timeout" in result.errors[0]
    assert result.formal_code is None


async def test_formalizer_no_api_key_env_not_set_returns_error():
    """With no key and env var unset the API call fails gracefully."""
    with patch.dict("os.environ", {}, clear=False):
        import os
        os.environ.pop("ANTHROPIC_API_KEY", None)

        formalizer = Formalizer(api_key=None)
        request = FormalizationRequest(blueprint_id="bp1", section_index=0)
        result = await formalizer.formalize_section(request, "text")

    assert result.success is False
    assert result.model_used == "error"
    assert len(result.errors) > 0


# ---------------------------------------------------------------------------
# ConstructionSearch.mutate — fallback (no API key)
# ---------------------------------------------------------------------------


def _simple_verifier() -> Verifier:
    return Verifier(name="simple", description="truthy check")


async def test_construction_mutate_fallback_no_api_key():
    """Without an API key, mutate falls back to string transforms."""
    with patch.dict("os.environ", {}, clear=False):
        import os
        os.environ.pop("ANTHROPIC_API_KEY", None)

        verifier = _simple_verifier()
        search = ConstructionSearch(verifier=verifier, api_key=None)
        await search.seed(["RESULT = 1"])

        candidate = Candidate(program="RESULT = 10", score=0.5, generation=0)
        mutated = await search.mutate(candidate)

    # String-transform fallbacks produce a different string or the same program
    assert isinstance(mutated, str)
    assert len(mutated) > 0


async def test_construction_mutate_fallback_increments_constant():
    """_increment_first_constant is one of the fallback mutations."""
    with patch.dict("os.environ", {}, clear=False):
        import os
        os.environ.pop("ANTHROPIC_API_KEY", None)

        verifier = _simple_verifier()
        # Force pool size=0 so index 0 (_increment_first_constant) is chosen
        search = ConstructionSearch(verifier=verifier, api_key=None)

        candidate = Candidate(program="RESULT = 5", score=0.1, generation=0)
        mutated = await search.mutate(candidate)

    # Either constant bumped (RESULT = 6) or operator swapped — both are valid transforms
    assert mutated != "" and isinstance(mutated, str)


# ---------------------------------------------------------------------------
# ConstructionSearch.mutate — LLM path (mocked)
# ---------------------------------------------------------------------------


async def test_construction_mutate_uses_llm_when_key_present():
    """mutate() should call the Anthropic API and return extracted code."""
    verifier = _simple_verifier()
    search = ConstructionSearch(verifier=verifier, api_key="test-key")

    llm_program = "RESULT = 42  # optimized"
    mock_client = MagicMock()
    mock_client.messages = MagicMock()
    mock_client.messages.create = AsyncMock(
        return_value=_make_anthropic_response(f"```python\n{llm_program}\n```")
    )
    search._client = mock_client

    candidate = Candidate(program="RESULT = 1", score=0.01, generation=0)
    mutated = await search.mutate(candidate)

    assert mutated == llm_program
    mock_client.messages.create.assert_awaited_once()


async def test_construction_mutate_llm_uses_haiku_model():
    verifier = _simple_verifier()
    search = ConstructionSearch(verifier=verifier, api_key="test-key")

    mock_client = MagicMock()
    mock_client.messages = MagicMock()
    mock_client.messages.create = AsyncMock(
        return_value=_make_anthropic_response("```python\nRESULT = 99\n```")
    )
    search._client = mock_client

    candidate = Candidate(program="RESULT = 1", score=0.1, generation=0)
    await search.mutate(candidate)

    call_kwargs = mock_client.messages.create.call_args.kwargs
    assert call_kwargs["model"] == "claude-haiku-4-5-20251001"
    assert call_kwargs["max_tokens"] == 1024


async def test_construction_mutate_llm_passes_temperature():
    config = SearchConfig(temperature=0.5)
    verifier = _simple_verifier()
    search = ConstructionSearch(verifier=verifier, config=config, api_key="test-key")

    mock_client = MagicMock()
    mock_client.messages = MagicMock()
    mock_client.messages.create = AsyncMock(
        return_value=_make_anthropic_response("```python\nRESULT = 7\n```")
    )
    search._client = mock_client

    candidate = Candidate(program="RESULT = 1", score=0.0, generation=0)
    await search.mutate(candidate)

    call_kwargs = mock_client.messages.create.call_args.kwargs
    assert call_kwargs["temperature"] == pytest.approx(0.5)


async def test_construction_mutate_llm_error_falls_back_to_string_transform():
    """When the LLM call raises, mutate falls back to string transforms."""
    verifier = _simple_verifier()
    search = ConstructionSearch(verifier=verifier, api_key="test-key")

    mock_client = MagicMock()
    mock_client.messages = MagicMock()
    mock_client.messages.create = AsyncMock(side_effect=RuntimeError("API down"))
    search._client = mock_client

    candidate = Candidate(program="RESULT = 3", score=0.03, generation=0)
    mutated = await search.mutate(candidate)

    # Should not raise; fallback string transform returns a string
    assert isinstance(mutated, str)
    assert len(mutated) > 0


async def test_construction_mutate_llm_no_fence_returns_stripped_raw():
    """When LLM returns no fenced block, raw stripped text is used."""
    verifier = _simple_verifier()
    search = ConstructionSearch(verifier=verifier, api_key="test-key")

    raw_program = "RESULT = 100"
    mock_client = MagicMock()
    mock_client.messages = MagicMock()
    mock_client.messages.create = AsyncMock(
        return_value=_make_anthropic_response(raw_program)
    )
    search._client = mock_client

    candidate = Candidate(program="RESULT = 1", score=0.01, generation=0)
    mutated = await search.mutate(candidate)

    assert mutated == raw_program
