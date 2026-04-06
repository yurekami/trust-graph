"""Blueprint ingestion: parse and validate structured informal arguments."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from trust_graph.models.claim import _new_id, _utcnow

SectionStatus = Literal["draft", "formalized", "canonized"]
SourceFormat = Literal["markdown", "latex", "lean"]


class BlueprintSection(BaseModel):
    title: str
    content: str
    formal_target: str | None = None
    status: SectionStatus = "draft"


class Blueprint(BaseModel):
    id: str = Field(default_factory=_new_id)
    title: str
    author: str = ""
    domain: str = ""
    created_at: datetime = Field(default_factory=_utcnow)
    sections: list[BlueprintSection] = Field(default_factory=list)
    source_format: SourceFormat = "markdown"
    metadata: dict = Field(default_factory=dict)


def _extract_formal_target(content: str) -> str | None:
    """Extract the first lean or formal fenced code block from section content."""
    pattern = re.compile(r"```(?:lean|formal)\s*\n(.*?)```", re.DOTALL)
    match = pattern.search(content)
    if match:
        return match.group(1).strip()
    return None


def parse_blueprint(text: str, format: str = "markdown") -> Blueprint:
    """Parse a markdown (or other format) document into a structured Blueprint.

    Sections are split on ``## `` headings. The first non-heading block before
    any ``## `` heading is used to extract the document title (from a ``# ``
    heading) plus author/domain metadata lines.
    """
    # Normalise line endings
    text = text.replace("\r\n", "\n").replace("\r", "\n")

    title = ""
    author = ""
    domain = ""
    metadata: dict = {}

    # Extract top-level ``# Title`` if present
    title_match = re.match(r"^#\s+(.+)$", text, re.MULTILINE)
    if title_match:
        title = title_match.group(1).strip()

    # Extract simple key: value metadata lines (author, domain, etc.)
    for key, attr in (("author", "author"), ("domain", "domain")):
        kv_match = re.search(rf"^{key}:\s*(.+)$", text, re.MULTILINE | re.IGNORECASE)
        if kv_match:
            if attr == "author":
                author = kv_match.group(1).strip()
            else:
                domain = kv_match.group(1).strip()

    # Split text into sections on ``## `` headings
    raw_sections = re.split(r"^## ", text, flags=re.MULTILINE)

    sections: list[BlueprintSection] = []
    for raw in raw_sections[1:]:  # skip preamble before first ``## ``
        lines = raw.split("\n", 1)
        section_title = lines[0].strip()
        section_content = lines[1].strip() if len(lines) > 1 else ""
        formal_target = _extract_formal_target(section_content)
        status: SectionStatus = "formalized" if formal_target else "draft"
        sections.append(
            BlueprintSection(
                title=section_title,
                content=section_content,
                formal_target=formal_target,
                status=status,
            )
        )

    return Blueprint(
        title=title or "Untitled",
        author=author,
        domain=domain,
        sections=sections,
        source_format=format,  # type: ignore[arg-type]
        metadata=metadata,
    )


def validate_blueprint(bp: Blueprint) -> list[str]:
    """Return a list of validation issues for the blueprint (empty = valid)."""
    issues: list[str] = []

    if not bp.title or bp.title == "Untitled":
        issues.append("Blueprint has no title")

    if not bp.sections:
        issues.append("Blueprint has no sections")

    for i, section in enumerate(bp.sections):
        if not section.title.strip():
            issues.append(f"Section {i} has an empty title")
        if not section.content.strip():
            issues.append(f"Section '{section.title}' has empty content")

    return issues
