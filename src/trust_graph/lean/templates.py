"""Lean 4 code templates for common formalization patterns."""

from __future__ import annotations

from trust_graph.lean.bridge import LeanProject

LEAN_HEADER = """\
import Mathlib
import Mathlib.Tactic
open Classical
"""


def wrap_theorem(name: str, statement: str, proof: str) -> str:
    """Generate a Lean 4 theorem block."""
    return f"theorem {name} : {statement} := by\n  {proof}\n"


def wrap_definition(name: str, type_sig: str, body: str) -> str:
    """Generate a Lean 4 def block."""
    return f"def {name} : {type_sig} :=\n  {body}\n"


def wrap_check(code: str) -> str:
    """Wrap code in #check for quick verification."""
    return f"#check {code}\n"


def generate_lakefile(project: LeanProject) -> str:
    """Generate lakefile.lean content with mathlib dependency."""
    env_lines = "\n".join(
        f'  "{k}" => "{v}"' for k, v in project.lake_env.items()
    )
    env_block = f"\nenvironment {{\n{env_lines}\n}}" if env_lines else ""
    return f"""\
import Lake
open Lake DSL

package «trust-graph» where
  name := "trust-graph"
  version := "0.1.0"{env_block}

require mathlib from git
  "https://github.com/leanprover-community/mathlib4" @ "master"

lean_lib «TrustGraph» where
  globs := #[.prefix `TrustGraph]
"""
