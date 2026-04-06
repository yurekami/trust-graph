# Scientific Trust Graph — Specification

## Overview

The Scientific Trust Graph is an entity-centric knowledge platform where the atomic unit is the **claim** — a verifiable assertion about a named entity — rather than the paper or document. Each claim accumulates a continuous stream of trust signals (formal proofs, replications, refutations, peer reviews, citations, cryptographic attestations) that compose into a **trust cloud**: a live, multi-dimensional credibility state rather than a binary peer-review verdict. Claims carry full provenance chains recording who or what produced them, by what method, and from which prior inputs.

The platform layers four concerns on top of this core: a **blueprint pipeline** for ingesting informal mathematical arguments and advancing them toward formal verification; a **construction search engine** for discovering novel mathematical objects via LLM-driven program mutation and sandboxed evaluation; and an **attention allocator** that scores entity relevance per researcher and injects serendipity picks to counteract domain insularity. Together these layers address the gap between rapid AI-assisted knowledge generation and the trust infrastructure required for that knowledge to be reliably used.

---

## Problem Statement

Generation of scientific content — including formal proofs, datasets, and mathematical constructions — has been dramatically accelerated by large language models. Verification tooling (proof checkers, automated theorem provers, replication pipelines) is partially available but fragmented. The unsolved layer is the **infrastructure connecting generation → trust → attention**:

- There is no persistent, machine-readable record of *why* a claim is trusted or contested.
- Peer review produces a binary verdict on documents, not on the individual entities inside them.
- Researchers have no principled mechanism for allocating scarce reading time across a rapidly expanding knowledge frontier.
- AI-generated content lacks provenance metadata distinguishing human authorship, AI assistance, formal verification, and cryptographic signing.
- The dependency graph between claims — which results downstream validity depends on — is not surfaced at query time.

The trust graph is the connective tissue for this infrastructure.

---

## Intellectual Foundation

Each architectural component traces to specific ideas from the academic talks that informed the project:

**Trust as a continuous cloud, not a peer-review verdict** (bioRxiv / open-science infrastructure talks): Peer review is a point-in-time binary gate. In practice, community confidence in a result evolves over years through replications, annotations, refutations, and citations. The `TrustCloud` model captures this directly: a claim's credibility is a weighted aggregate of heterogeneous signal events, re-computed on demand, never frozen.

**Entity-centric indexing, not document-centric** (zbMATH / Buzzard formalization infrastructure talks): Mathematical knowledge lives in theorems, definitions, and constructions — not in papers. Papers are containers. Indexing by entity rather than document enables precise dependency tracking, re-use across proofs, and incremental trust accumulation. The `Entity` model (theorem, definition, lemma, conjecture, construction, dataset, method, result) is the primary node type.

**Cryptographic provenance** (Dietterich talks on scientific integrity): In a world where AI can generate plausible-looking results, provenance — who produced this, with what method, from which inputs — becomes a first-class field. The `Provenance` chain and `ProvenanceType` enum (`human_authored`, `ai_generated`, `ai_assisted`, `formally_verified`, `computationally_verified`, `cryptographically_signed`) make provenance explicit and queryable, with optional cryptographic signature fields.

**Blueprint → formalization → canonization pipeline** (Kontorovich / Gowers / formalization talks): The path from an informal mathematical argument to a machine-checkable proof has three stages: the human writes a structured informal blueprint; an LLM or human translator produces formal code (Lean/Isabelle); the formal code is submitted to a canonization queue for merge into a library (e.g., Mathlib). The `Blueprint`, `Formalizer`, and `CanonizationQueue` components implement this pipeline as first-class infrastructure.

**Construction search via LLM program mutation** (FunSearch talk, Fawzi et al.): Mathematical objects (extremal graphs, combinatorial constructions, algorithmic strategies) can be discovered by treating candidate programs as strings, evaluating them via a verifier, and iteratively mutating high-scoring candidates. The `ConstructionSearch` engine implements this evolutionary loop: seed population → evaluate → mutate top-k → trim pool → repeat, with lineage tracking of the mutation ancestry chain.

**Attention as scarce resource shaping knowledge production** (epistemology / science-of-science talks): What researchers read determines what gets built on, what gets cited, and what becomes canonical. An attention allocator that surfaces relevant high-trust claims while injecting serendipity picks across domain boundaries is infrastructure for shaping knowledge flow, not just convenience. The `AttentionAllocator` directly implements this, with `recommend()` for relevance-ranked feeds and `daily_digest()` for serendipity-injected digests.

**Taste bottleneck as final invariant** (Overleaf / editorial infrastructure talks): Automation can handle routine verification and surfacing, but the final judgment about what is interesting, important, or worth pursuing remains a human function. This is the design rationale for keeping humans in the loop at blueprint authoring, formalization review, and canonization submission rather than automating the full pipeline end-to-end.

**Correctness ≠ relevance** (attention allocation talks): A formally verified result that no one in a field reads has zero impact. Trust score and relevance score are orthogonal dimensions. The attention allocator scores both independently: `composite_score` from the trust cloud measures credibility; Jaccard keyword similarity between researcher expertise and entity keywords measures relevance.

---

## Architecture

### Layer 1 — Models (`src/trust_graph/models/`)

The domain model layer. All models are immutable Pydantic `BaseModel` instances — updates return new instances.

**`Entity`** — an atomic unit of knowledge. Fields: `id`, `type` (EntityType enum), `name`, `description`, `formal_statement` (optional Lean/Isabelle), `source_paper` (DOI or arXiv ID), `tags`, `created_at`.

**`Claim`** — a verifiable assertion about an entity. Fields: `entity_id`, `statement`, `formal_statement`, `status` (ClaimStatus enum: proposed → under_review → verified / contested / refuted), `provenance` (list of Provenance), `depends_on` (list of claim IDs), `metadata`.

**`Provenance`** — one step in the chain of custody. Fields: `type` (ProvenanceType enum), `agent` (human name, model ID, or system), `method`, `inputs` (IDs of source claims/data), `signature` (optional cryptographic signature), `metadata`.

**`Relation`** — a typed, weighted directed edge between entities. Relation types include `depends_on`, `generalizes`, `refutes`, `formalizes`, and are open-ended strings. Weight defaults to 1.0.

**`TrustSignal`** — a single trust event. Fields: `claim_id`, `signal_type` (formal_proof, peer_review, replication, refutation, annotation, citation, computation, cryptographic), `source`, `confidence` [0,1], `evidence` (pointer to proof/paper/log), `metadata`.

**`TrustCloud`** — aggregated trust state for a claim. Fields: `signals` (list of TrustSignal), `composite_score`, `formal_verified` (bool), `replication_count`, `refutation_count`. The `recompute()` method returns a new instance with updated derived fields.

**`Researcher`** — attention allocation profile. Fields: `expertise` (list of ExpertiseDomain with keyword sets and confidence), `interests` (free-text tags), `reading_history` (entity/claim IDs engaged with).

**`AttentionRecommendation`** — a surfaced entity/claim for a researcher, with `relevance_score` and a human-readable `reason` string.

### Layer 2 — Graph Engine (`src/trust_graph/graph/`)

SQLite-backed async persistence using `aiosqlite`. The `TrustGraphEngine` class exposes typed async CRUD methods. Schema is initialized in `schema.py` via `init_db()`. All JSON fields (tags, depends_on, inputs, metadata) are stored as JSON strings and deserialized on read.

Tables: `entities`, `claims`, `relations`, `trust_signals`, `provenance`.

Key operations beyond basic CRUD:
- `search_entities(query)` — LIKE search over name and description
- `get_trust_cloud(claim_id)` — fetches all signals, constructs and recomputes TrustCloud
- `get_dependencies(claim_id)` — resolves the depends_on array to full Claim objects
- `get_dependents(claim_id)` — uses SQLite `json_each` to find all claims that list this ID in their depends_on

### Layer 3 — Blueprint Pipeline (`src/trust_graph/pipeline/`)

Three-stage pipeline from informal argument to library-ready formal proof.

**`parse_blueprint(text, format)`** — parses a Markdown document into a `Blueprint` with structured `BlueprintSection` objects. Extracts `# Title` headings, `author:` / `domain:` metadata lines, splits on `## ` section headings, and auto-detects `formal_target` from fenced ` ```lean ` or ` ```formal ` blocks. Sections with an extracted formal target are marked `formalized`; others are `draft`.

**`validate_blueprint(bp)`** — returns a list of validation issues (missing title, empty sections, empty content). Empty list means valid.

**`CanonizationQueue`** — in-memory queue for `CanonizationEntry` objects representing submissions to a target library (default: mathlib). Entries carry `blueprint_id`, `formal_code`, `target_library`, and `status` (pending / accepted / rejected).

**`Formalizer`** — placeholder for LLM-assisted formalization. The API endpoint returns a `pending` status; real LLM integration is deferred.

### Layer 4 — Construction Search (`src/trust_graph/search/`)

FunSearch-inspired evolutionary search over program populations.

**`Verifier`** — sandboxed program evaluator. Constructed from caller-supplied Python source defining a `check(result, stdout) -> float` function. Executes candidate programs in a subprocess with a timeout, captures `RESULT` binding, calls the check function, and returns a `VerifierResult` with score and output.

**`ConstructionSearch`** — maintains a `_pool` dict of `Candidate` objects (id → Candidate). Public API:
- `seed(initial_programs)` — evaluate seed programs, add to pool
- `mutate(candidate)` — apply a string transformation (placeholder: constant increment, operator swap; real LLM mutation deferred)
- `step()` — one generation: mutate top-k, evaluate children, trim pool to 2× population_size
- `run(initial_programs)` — full loop: seed + N steps, returns `SearchResult`
- `get_lineage(candidate_id)` — traces parent_id chain from root to the given candidate

**`SearchConfig`** — hyperparameters: `max_iterations`, `population_size`, `mutation_prompt` (future LLM prompt), `temperature`.

### Layer 5 — Attention Allocator (`src/trust_graph/attention/`)

**`AttentionAllocator`** — relevance scoring and recommendation engine backed by a `ProfileStore`.

`score_relevance(researcher, entity, claim)` computes a score in [0, 1] from:
- Jaccard similarity between researcher expertise keywords and entity keyword set (tags + name tokens + description tokens)
- +0.15 domain-name boost if entity type matches an expertise domain name
- +0.10 if claim is verified, +0.05 if under review
- +0.10 if any provenance entry is `formally_verified`
- ×0.5 penalty if entity is in reading_history

`recommend(researcher_id, entities, claims, n)` — returns top-n `AttentionRecommendation` objects with human-readable reason strings.

`daily_digest(researcher_id, entities, claims)` — top-5 relevance picks plus 1-2 serendipity picks. Serendipity picks are high-trust entities (composite score ≥ 0.65) with low keyword overlap (<0.1 Jaccard) with the researcher's profile, shuffled for variety.

---

## API Surface

All endpoints are prefixed with `/api` and served by FastAPI. OpenAPI docs available at `/docs`.

### Entities

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/entities` | Create entity |
| GET | `/api/entities` | List entities (filter by type, limit) |
| GET | `/api/entities/{id}` | Get entity by ID |
| GET | `/api/entities/search?q=` | Full-text search over name + description |

### Claims

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/claims` | Create claim |
| GET | `/api/claims` | List claims (filter by entity_id, status, limit) |
| GET | `/api/claims/{id}` | Get claim by ID |

### Trust

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/claims/{claim_id}/signals` | Add trust signal to claim |
| GET | `/api/claims/{claim_id}/trust` | Get computed TrustCloud for claim |
| POST | `/api/claims/{claim_id}/provenance` | Append provenance record |
| GET | `/api/claims/{claim_id}/dependencies` | Resolve depends_on to full Claims |
| GET | `/api/claims/{claim_id}/dependents` | Find all claims depending on this one |

### Blueprints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/blueprints/` | Parse and validate a blueprint document |
| POST | `/api/blueprints/{id}/formalize` | Trigger formalization (queued, LLM deferred) |
| GET | `/api/blueprints/canonization/queue` | List pending canonization entries |
| POST | `/api/blueprints/canonization/submit` | Submit formal code for canonization |

### Construction Search

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/search/constructions` | Start a construction search (verifier code + seeds) |
| GET | `/api/search/constructions/{id}/lineage` | Trace mutation ancestry for a candidate |

---

## Data Model

```
Entity ──< Claim >── depends_on ──> Claim
              │
              ├──< TrustSignal (many)
              │       └── signal_type, confidence, evidence, source
              │
              └──< Provenance (many)
                      └── type, agent, method, inputs[], signature

Entity ──< Relation ──> Entity
              └── relation_type (depends_on, generalizes, refutes, formalizes, ...)

Researcher ──< ExpertiseDomain[]
            └── reading_history → Entity.id[]

Blueprint ──< BlueprintSection[]
              └── formal_target (Lean snippet if present)

CanonizationEntry → blueprint_id, formal_code, target_library

Candidate ──> parent_id → Candidate (mutation lineage)
```

---

## Trust Model

The `TrustCloud` is computed on demand from all `TrustSignal` records associated with a claim.

**Signal weights:**

| Signal Type | Weight |
|-------------|--------|
| formal_proof | 1.0 |
| replication | 0.8 |
| computation | 0.7 |
| cryptographic | 0.7 |
| peer_review | 0.6 |
| citation | 0.3 |
| annotation | 0.2 |
| refutation | −0.9 |

**Composite score formula:**

```
weighted_sum = Σ (signal.confidence × weight(signal.type))
max_possible = Σ |weight(signal.type)|
composite_score = clamp((weighted_sum / max_possible + 1) / 2, 0.0, 1.0)
```

The normalization maps the range [−1, 1] to [0, 1]. A claim with only refutations converges toward 0; a formally proven claim with high-confidence proof signals converges toward 1.

**Derived boolean: `formal_verified`** is set true if any signal has `type == formal_proof` and `confidence > 0.9`.

**Anchor effect:** Formal proof signals (weight 1.0) dominate all other signal types. A single high-confidence formal proof outweighs many peer review signals, which models the epistemological reality that machine-checked proofs are qualitatively stronger evidence than expert opinion.

---

## Future Directions

- **Real LLM integration for formalization:** Replace the placeholder `Formalizer` with actual Lean 4 or Isabelle tactic generation via Claude or GPT-4, with feedback loops from proof-checker output.
- **LLM-driven construction mutation:** Replace the string-manipulation placeholder in `ConstructionSearch.mutate()` with LLM calls using a structured mutation prompt, enabling semantics-aware program variation.
- **Neo4j migration:** Replace the SQLite `aiosqlite` backend with a native graph database for efficient multi-hop traversal queries (dependency chains, citation networks, entity neighborhoods).
- **Lean 4 integration for formal verification signals:** Wire a Lean server subprocess to automatically generate `formal_proof` TrustSignals when a `CanonizationEntry` is accepted.
- **Real-time attention stream:** Replace the pull-based `/recommend` endpoint with a WebSocket push stream so researchers receive attention updates as new trust signals arrive.
- **Cryptographic signing of provenance chains:** Implement actual Ed25519 signing in the `Provenance.signature` field so provenance records are tamper-evident.
- **Federation across institutions:** Define a protocol for merging trust graphs from different organizations — shared entity IDs via canonical identifiers (DOI, arXiv, ORCID), federated trust signal aggregation.
- **Blueprint publishing protocol:** Standardize the Blueprint format as a domain-expert-facing interchange format, enabling authors to publish structured informal arguments independently of any specific proof assistant.

---

## Out of Scope (v0.1)

- Full Lean kernel integration (proof verification is stubbed)
- Production deployment, scalability tuning, or persistence beyond local SQLite
- User authentication and authorization
- Real cryptographic signature generation or verification
- Cross-institutional federation or shared entity namespaces
- Real LLM calls in the formalization or mutation pipelines
- Persistent attention recommendations (no database table for recommendations)
- Webhook or event system for trust signal propagation to dependents
