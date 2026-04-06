import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Select, Label } from "@/components/ui/input";
import { api } from "@/lib/api";

// ── Types ────────────────────────────────────────────────────────────────────

interface BlueprintSection {
  title: string;
  content: string;
  status: "draft" | "formalized" | "canonized";
  formal_target?: string;
  formalization_result?: string;
}

interface Blueprint {
  id: string;
  title: string;
  author: string;
  domain: string;
  format: string;
  sections: BlueprintSection[];
}

interface CanonEntry {
  blueprint_id: string;
  status: "PENDING" | "IN_REVIEW" | "APPROVED" | "REJECTED" | "INTEGRATED";
  target_library: string;
  reviewer: string;
  notes: string;
}

type BlueprintFormat = "markdown" | "latex" | "lean";

// ── Constants ────────────────────────────────────────────────────────────────

const SAMPLE_BLUEPRINT = `# Fermat's Last Theorem Sketch

## Statement
For any integer n > 2, there are no positive integers x, y, z satisfying xⁿ + yⁿ = zⁿ.

## Proof Outline
We proceed by contradiction using modular elliptic curves.

\`\`\`lean
theorem fermat_last_theorem (n : ℕ) (hn : n > 2)
    (x y z : ℕ) (hx : x > 0) (hy : y > 0) (hz : z > 0) :
    x ^ n + y ^ n ≠ z ^ n := by
  sorry
\`\`\`

## Key Lemmas
The Modularity Theorem implies every semistable elliptic curve over ℚ is modular.`;

const SECTION_STATUS_COLORS: Record<string, string> = {
  draft: "bg-muted text-muted-foreground border-transparent",
  formalized: "bg-blue-500/20 text-blue-400 border-transparent",
  canonized: "bg-green-500/20 text-green-400 border-transparent",
};

const CANON_STATUS_COLORS: Record<string, string> = {
  PENDING: "bg-muted text-muted-foreground border-transparent",
  IN_REVIEW: "bg-blue-500/20 text-blue-400 border-transparent",
  APPROVED: "bg-green-500/20 text-green-400 border-transparent",
  REJECTED: "bg-red-500/20 text-red-400 border-transparent",
  INTEGRATED: "bg-purple-500/20 text-purple-400 border-transparent",
};

// ── Main component ────────────────────────────────────────────────────────────

export default function Blueprints() {
  // Submit form
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [domain, setDomain] = useState("");
  const [format, setFormat] = useState<BlueprintFormat>("markdown");
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Result
  const [blueprint, setBlueprint] = useState<Blueprint | null>(null);
  const [formalizing, setFormalizing] = useState<string | null>(null);

  // Canon queue
  const [queue, setQueue] = useState<CanonEntry[]>([]);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);

  // Submit-to-queue form
  const [qBlueprintId, setQBlueprintId] = useState("");
  const [qFormalCode, setQFormalCode] = useState("");
  const [qTargetLib, setQTargetLib] = useState("mathlib");
  const [qSubmitting, setQSubmitting] = useState(false);

  useEffect(() => {
    void loadQueue();
  }, []);

  async function loadQueue() {
    setQueueLoading(true);
    setQueueError(null);
    try {
      const q = (await api.getCanonQueue()) as CanonEntry[];
      setQueue(q);
    } catch (e) {
      setQueueError(e instanceof Error ? e.message : "Failed to load queue");
    } finally {
      setQueueLoading(false);
    }
  }

  async function submitBlueprint() {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const bp = (await api.submitBlueprint({
        title,
        author,
        domain,
        format,
        content,
      })) as Blueprint;
      setBlueprint(bp);
      setQBlueprintId(bp.id);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : "Failed to submit blueprint");
    } finally {
      setSubmitting(false);
    }
  }

  async function formalizeSection(sectionIdx: number) {
    if (!blueprint) return;
    const key = String(sectionIdx);
    setFormalizing(key);
    try {
      const result = (await api.formalizeBlueprint(blueprint.id)) as {
        sections?: BlueprintSection[];
      };
      if (result.sections) {
        setBlueprint({ ...blueprint, sections: result.sections });
      }
    } catch (e) {
      console.error("Formalization failed:", e);
    } finally {
      setFormalizing(null);
    }
  }

  async function submitToQueue() {
    setQSubmitting(true);
    try {
      await api.submitCanon({
        blueprint_id: qBlueprintId,
        formal_code: qFormalCode,
        target_library: qTargetLib,
      });
      setQFormalCode("");
      await loadQueue();
    } catch (e) {
      setQueueError(e instanceof Error ? e.message : "Failed to submit to queue");
    } finally {
      setQSubmitting(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold">Blueprints</h1>
        <p className="text-muted-foreground mt-1">
          Submit and formalize mathematical blueprints for canonization.
        </p>
      </div>

      {/* Section 1: Submit Blueprint */}
      <Card>
        <CardHeader>
          <CardTitle>Submit Blueprint</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label>Title</Label>
              <Input
                placeholder="e.g. Fermat's Last Theorem"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Author</Label>
              <Input
                placeholder="e.g. A. Wiles"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Domain</Label>
              <Input
                placeholder="e.g. Number Theory"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Format</Label>
            <Select
              value={format}
              onChange={(e) => setFormat(e.target.value as BlueprintFormat)}
              className="w-48"
            >
              <option value="markdown">Markdown</option>
              <option value="latex">LaTeX</option>
              <option value="lean">Lean</option>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Blueprint Content</Label>
            <Textarea
              placeholder={SAMPLE_BLUEPRINT}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="min-h-[240px] font-mono text-xs"
            />
          </div>

          {submitError && (
            <div className="rounded-md bg-destructive/10 border border-destructive/30 px-4 py-3 text-sm text-destructive">
              {submitError}
            </div>
          )}

          <Button onClick={submitBlueprint} disabled={submitting || !title.trim()}>
            {submitting ? "Submitting…" : "Submit Blueprint"}
          </Button>
        </CardContent>
      </Card>

      {/* Section 2: Blueprint Result */}
      {blueprint && (
        <div className="space-y-4">
          <div className="flex items-baseline gap-3">
            <h2 className="text-xl font-semibold">{blueprint.title}</h2>
            <span className="text-sm text-muted-foreground">
              by {blueprint.author} · {blueprint.domain}
            </span>
          </div>

          {blueprint.sections.map((section, idx) => (
            <Card key={idx}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-4">
                  <CardTitle className="text-base font-bold">{section.title}</CardTitle>
                  <Badge className={SECTION_STATUS_COLORS[section.status] ?? ""}>
                    {section.status}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground line-clamp-3">{section.content}</p>

                {section.formal_target && (
                  <pre className="bg-zinc-900 rounded-lg p-4 overflow-x-auto text-sm font-mono text-green-400">
                    {section.formal_target}
                  </pre>
                )}

                {section.formalization_result ? (
                  <pre className="bg-zinc-900 rounded-lg p-4 overflow-x-auto text-sm font-mono text-green-400">
                    {section.formalization_result}
                  </pre>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={formalizing === String(idx)}
                    onClick={() => formalizeSection(idx)}
                  >
                    {formalizing === String(idx) ? "Formalizing…" : "Formalize"}
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Section 3: Canonization Queue */}
      <div className="space-y-4">
        <h2 className="text-xl font-semibold">Canonization Queue</h2>

        {queueError && (
          <div className="rounded-md bg-destructive/10 border border-destructive/30 px-4 py-3 text-sm text-destructive">
            {queueError}
          </div>
        )}

        {queueLoading ? (
          <div className="flex items-center justify-center h-24">
            <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary" />
          </div>
        ) : queue.length === 0 ? (
          <Card>
            <CardContent className="pt-6">
              <p className="text-sm text-muted-foreground">No entries in the canonization queue.</p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="pt-6 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="text-left pb-2 font-medium">Blueprint ID</th>
                    <th className="text-left pb-2 font-medium">Status</th>
                    <th className="text-left pb-2 font-medium">Target Library</th>
                    <th className="text-left pb-2 font-medium">Reviewer</th>
                    <th className="text-left pb-2 font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {queue.map((entry, idx) => (
                    <tr key={idx} className="py-2">
                      <td className="py-2 pr-4 font-mono text-xs">{entry.blueprint_id}</td>
                      <td className="py-2 pr-4">
                        <Badge className={CANON_STATUS_COLORS[entry.status] ?? ""}>
                          {entry.status}
                        </Badge>
                      </td>
                      <td className="py-2 pr-4">{entry.target_library}</td>
                      <td className="py-2 pr-4">{entry.reviewer}</td>
                      <td className="py-2 text-muted-foreground">{entry.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}

        {/* Submit to Queue form */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Submit to Canonization Queue</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Blueprint ID</Label>
                <Input
                  placeholder="blueprint-uuid"
                  value={qBlueprintId}
                  onChange={(e) => setQBlueprintId(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Target Library</Label>
                <Input
                  placeholder="mathlib"
                  value={qTargetLib}
                  onChange={(e) => setQTargetLib(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Formal Code</Label>
              <Textarea
                placeholder="-- Paste your Lean 4 formalization here"
                value={qFormalCode}
                onChange={(e) => setQFormalCode(e.target.value)}
                className="font-mono text-xs min-h-[120px]"
              />
            </div>
            <Button
              onClick={submitToQueue}
              disabled={qSubmitting || !qBlueprintId.trim()}
            >
              {qSubmitting ? "Submitting…" : "Submit to Queue"}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
