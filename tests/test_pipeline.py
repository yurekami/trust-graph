"""Tests for blueprint pipeline: parsing, validation, formalization, canonization."""

from __future__ import annotations

import pytest

from trust_graph.pipeline.blueprint import Blueprint, BlueprintSection, parse_blueprint, validate_blueprint
from trust_graph.pipeline.canonize import CanonizationEntry, CanonizationQueue, CanonizationStatus
from trust_graph.pipeline.formalize import FormalizationRequest, Formalizer


# ---------------------------------------------------------------------------
# parse_blueprint
# ---------------------------------------------------------------------------


SAMPLE_MD = """\
# My Great Theorem
author: Alice
domain: Algebra

## Introduction

This is the introduction section with some informal text.

## Main Result

The main result states that for all n > 2 there are no positive integers.

```lean
theorem fermat_last : ∀ n : ℕ, n > 2 → True := by trivial
```

## Conclusion

We conclude that the result holds.
"""


def test_parse_blueprint_title():
    bp = parse_blueprint(SAMPLE_MD)
    assert bp.title == "My Great Theorem"


def test_parse_blueprint_author():
    bp = parse_blueprint(SAMPLE_MD)
    assert bp.author == "Alice"


def test_parse_blueprint_domain():
    bp = parse_blueprint(SAMPLE_MD)
    assert bp.domain == "Algebra"


def test_parse_blueprint_section_count():
    bp = parse_blueprint(SAMPLE_MD)
    assert len(bp.sections) == 3


def test_parse_blueprint_section_titles():
    bp = parse_blueprint(SAMPLE_MD)
    titles = [s.title for s in bp.sections]
    assert "Introduction" in titles
    assert "Main Result" in titles
    assert "Conclusion" in titles


def test_parse_blueprint_lean_block_extracted():
    bp = parse_blueprint(SAMPLE_MD)
    main_section = next(s for s in bp.sections if s.title == "Main Result")
    assert main_section.formal_target is not None
    assert "fermat_last" in main_section.formal_target


def test_parse_blueprint_lean_section_status_formalized():
    bp = parse_blueprint(SAMPLE_MD)
    main_section = next(s for s in bp.sections if s.title == "Main Result")
    assert main_section.status == "formalized"


def test_parse_blueprint_draft_section_no_formal_target():
    bp = parse_blueprint(SAMPLE_MD)
    intro = next(s for s in bp.sections if s.title == "Introduction")
    assert intro.formal_target is None
    assert intro.status == "draft"


def test_parse_blueprint_no_title_falls_back_to_untitled():
    text = "## Section One\n\nSome content here.\n"
    bp = parse_blueprint(text)
    assert bp.title == "Untitled"


def test_parse_blueprint_source_format_passed_through():
    bp = parse_blueprint(SAMPLE_MD, format="markdown")
    assert bp.source_format == "markdown"


def test_parse_blueprint_sections_have_content():
    bp = parse_blueprint(SAMPLE_MD)
    for section in bp.sections:
        assert section.content.strip() != ""


# ---------------------------------------------------------------------------
# validate_blueprint
# ---------------------------------------------------------------------------


def test_validate_blueprint_valid():
    bp = parse_blueprint(SAMPLE_MD)
    issues = validate_blueprint(bp)
    assert issues == []


def test_validate_blueprint_no_title():
    bp = Blueprint(title="Untitled", sections=[BlueprintSection(title="S", content="c")])
    issues = validate_blueprint(bp)
    assert any("title" in issue.lower() for issue in issues)


def test_validate_blueprint_no_sections():
    bp = Blueprint(title="Valid Title", sections=[])
    issues = validate_blueprint(bp)
    assert any("section" in issue.lower() for issue in issues)


def test_validate_blueprint_empty_section_content():
    bp = Blueprint(
        title="Valid Title",
        sections=[BlueprintSection(title="Good Section", content="   ")],
    )
    issues = validate_blueprint(bp)
    assert any("empty content" in issue.lower() for issue in issues)


def test_validate_blueprint_empty_section_title():
    bp = Blueprint(
        title="Valid Title",
        sections=[BlueprintSection(title="  ", content="some content")],
    )
    issues = validate_blueprint(bp)
    assert any("empty title" in issue.lower() for issue in issues)


# ---------------------------------------------------------------------------
# Formalizer
# ---------------------------------------------------------------------------


async def test_formalizer_no_api_key_returns_error_result():
    formalizer = Formalizer(api_key=None)
    request = FormalizationRequest(
        blueprint_id="bp1",
        section_index=0,
        target_system="lean4",
        context="Some context",
    )
    # Without a real API key the call fails; success=False and errors populated.
    result = await formalizer.formalize_section(request, "Informal text to formalize.")
    assert result.success is False
    assert result.model_used == "error"
    assert len(result.errors) > 0


async def test_formalize_blueprint_skips_already_formalized():
    bp = parse_blueprint(SAMPLE_MD)
    # Main Result section is already "formalized" (has lean block)
    formalizer = Formalizer()
    results = await formalizer.formalize_blueprint(bp)

    # Only draft sections should be processed (Introduction, Conclusion)
    # Main Result (formalized) should be skipped
    assert len(results) == 2


async def test_formalize_blueprint_all_draft():
    bp = Blueprint(
        title="All Draft",
        sections=[
            BlueprintSection(title="S1", content="Content one"),
            BlueprintSection(title="S2", content="Content two"),
        ],
    )
    formalizer = Formalizer()
    results = await formalizer.formalize_blueprint(bp)
    # Each section produces a result (success or not) — count matters
    assert len(results) == 2


async def test_formalize_blueprint_all_canonized_skipped():
    bp = Blueprint(
        title="All Canonized",
        sections=[
            BlueprintSection(title="S1", content="Content", status="canonized"),
        ],
    )
    formalizer = Formalizer()
    results = await formalizer.formalize_blueprint(bp)
    assert results == []


# ---------------------------------------------------------------------------
# CanonizationQueue
# ---------------------------------------------------------------------------


def _entry(blueprint_id: str = "bp1", code: str = "theorem x : True := trivial") -> CanonizationEntry:
    return CanonizationEntry(blueprint_id=blueprint_id, formal_code=code)


def test_canonization_queue_submit():
    queue = CanonizationQueue()
    entry = _entry()
    returned = queue.submit(entry)
    assert returned.id == entry.id
    assert returned.status == CanonizationStatus.PENDING


def test_canonization_queue_list_pending():
    queue = CanonizationQueue()
    e1 = queue.submit(_entry("bp1"))
    e2 = queue.submit(_entry("bp2"))

    pending = queue.list_pending()
    pending_ids = {e.id for e in pending}
    assert e1.id in pending_ids
    assert e2.id in pending_ids


def test_canonization_queue_review_approved():
    queue = CanonizationQueue()
    entry = queue.submit(_entry())

    updated = queue.review(
        entry_id=entry.id,
        approved=True,
        reviewer="Dr. Reviewer",
        notes="Looks good",
    )
    assert updated.status == CanonizationStatus.APPROVED
    assert updated.reviewer == "Dr. Reviewer"
    assert updated.review_notes == "Looks good"


def test_canonization_queue_review_rejected():
    queue = CanonizationQueue()
    entry = queue.submit(_entry())

    updated = queue.review(
        entry_id=entry.id,
        approved=False,
        reviewer="Dr. Critic",
        notes="Proof is incomplete",
    )
    assert updated.status == CanonizationStatus.REJECTED


def test_canonization_queue_after_review_not_in_pending():
    queue = CanonizationQueue()
    entry = queue.submit(_entry())
    queue.review(entry.id, approved=True, reviewer="rev", notes="ok")

    pending = queue.list_pending()
    pending_ids = {e.id for e in pending}
    assert entry.id not in pending_ids


def test_canonization_queue_review_unknown_id_raises():
    queue = CanonizationQueue()
    with pytest.raises(KeyError):
        queue.review("nonexistent-id", approved=True, reviewer="x", notes="y")


def test_canonization_queue_immutability():
    """submit() and review() must not mutate the original entry."""
    queue = CanonizationQueue()
    entry = _entry()
    original_status = entry.status

    queue.submit(entry)
    assert entry.status == original_status  # original unchanged

    updated = queue.review(entry.id, approved=True, reviewer="r", notes="n")
    assert entry.status == original_status  # still unchanged
    assert updated.status == CanonizationStatus.APPROVED


def test_canonization_queue_get_stats():
    queue = CanonizationQueue()
    e1 = queue.submit(_entry("bp1"))
    e2 = queue.submit(_entry("bp2"))
    queue.review(e1.id, approved=True, reviewer="r", notes="ok")

    stats = queue.get_stats()
    assert stats["total"] == 2
    assert stats["by_status"]["approved"] == 1
    assert stats["by_status"]["pending"] == 1
