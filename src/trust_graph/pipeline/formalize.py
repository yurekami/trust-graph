"""Formalization interface: convert informal blueprint sections to formal proofs."""

from __future__ import annotations

import os
import re
from datetime import datetime
from typing import TYPE_CHECKING, Literal

from pydantic import BaseModel, Field

from trust_graph.models.claim import _new_id, _utcnow
from trust_graph.pipeline.blueprint import Blueprint, BlueprintSection

if TYPE_CHECKING:
    import anthropic as _anthropic_types

TargetSystem = Literal["lean4", "isabelle", "coq"]

FORMALIZATION_PROMPT = """\
You are a formal methods expert. Your task is to formalize the following informal
mathematical or scientific text into {target_system} syntax.

Context:
{context}

Informal text to formalize:
{informal_text}

Produce only valid {target_system} code. Include brief comments explaining each
definition or lemma. Do not include prose outside of code comments.
"""

_CODE_BLOCK_RE = re.compile(
    r"```(?:lean4|lean|coq|isabelle)?\s*\n(.*?)```",
    re.DOTALL,
)


class FormalizationRequest(BaseModel):
    blueprint_id: str
    section_index: int
    target_system: TargetSystem = "lean4"
    context: str = ""


class FormalizationResult(BaseModel):
    request_id: str = Field(default_factory=_new_id)
    success: bool
    formal_code: str | None = None
    errors: list[str] = Field(default_factory=list)
    model_used: str
    timestamp: datetime = Field(default_factory=_utcnow)


class Formalizer:
    """Translates informal blueprint sections into formal proof-assistant syntax.

    LLM client creation is deferred; only ``api_key`` is stored at init time.
    """

    def __init__(self, api_key: str | None = None) -> None:
        self._api_key = api_key
        self._client: _anthropic_types.AsyncAnthropic | None = None

    def _get_client(self) -> _anthropic_types.AsyncAnthropic:
        """Return the cached Anthropic client, creating it on first call."""
        if self._client is None:
            import anthropic

            key = self._api_key or os.environ.get("ANTHROPIC_API_KEY")
            self._client = anthropic.AsyncAnthropic(api_key=key)
        return self._client

    def _build_prompt(
        self,
        request: FormalizationRequest,
        informal_text: str,
    ) -> str:
        return FORMALIZATION_PROMPT.format(
            target_system=request.target_system,
            context=request.context or "(none provided)",
            informal_text=informal_text,
        )

    @staticmethod
    def _extract_code(text: str) -> str | None:
        """Return the first fenced code block found in *text*, or None."""
        match = _CODE_BLOCK_RE.search(text)
        if match:
            return match.group(1).strip()
        return None

    async def formalize_section(
        self,
        request: FormalizationRequest,
        informal_text: str,
    ) -> FormalizationResult:
        """Formalize a single section via the Anthropic API.

        On success returns a FormalizationResult with success=True and the
        extracted formal code.  On any exception returns success=False with
        the error message captured in ``errors``.
        """
        prompt = self._build_prompt(request, informal_text)
        try:
            client = self._get_client()
            response = await client.messages.create(
                model="claude-sonnet-4-20250514",
                system=(
                    "You are a formal methods expert specializing in Lean 4, "
                    "Isabelle, and Coq. You produce precise, compilable formal code."
                ),
                messages=[{"role": "user", "content": prompt}],
                max_tokens=4096,
            )
            raw_text: str = response.content[0].text
            formal_code = self._extract_code(raw_text) or raw_text
            success = bool(self._extract_code(raw_text))
            return FormalizationResult(
                success=success,
                formal_code=formal_code,
                errors=[],
                model_used=response.model,
            )
        except Exception as exc:  # noqa: BLE001
            return FormalizationResult(
                success=False,
                formal_code=None,
                errors=[str(exc)],
                model_used="error",
            )

    async def formalize_blueprint(
        self,
        blueprint: Blueprint,
        target: TargetSystem = "lean4",
    ) -> list[FormalizationResult]:
        """Formalize each non-formalized section of a blueprint sequentially."""
        results: list[FormalizationResult] = []
        for index, section in enumerate(blueprint.sections):
            if section.status in ("formalized", "canonized"):
                continue
            request = FormalizationRequest(
                blueprint_id=blueprint.id,
                section_index=index,
                target_system=target,
                context=f"Blueprint: {blueprint.title}. Domain: {blueprint.domain}.",
            )
            result = await self.formalize_section(request, section.content)
            results.append(result)
        return results
