import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Loader2, ChevronDown, ChevronUp, ArrowDown } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Label } from "@/components/ui/input";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

// ---- Types ----

interface SearchCandidate {
  id: string;
  score: number;
  generation: number;
  program: string;
  parent_id: string | null;
}

interface SearchResult {
  best_score: number;
  best_program: string;
  iterations_run: number;
  total_evaluated: number;
  population_size: number;
  population: SearchCandidate[];
}

interface LineageEntry {
  id: string;
  score: number;
  generation: number;
  program: string;
  parent_id: string | null;
}

// ---- Quick examples ----

interface Example {
  label: string;
  description: string;
  verifier: string;
  programs: string;
}

const EXAMPLES: Example[] = [
  {
    label: "Maximize Sum",
    description: "Simple numeric optimization — maximize the returned value.",
    verifier: `def check(result, stdout):
    if isinstance(result, (int, float)) and result > 0:
        return True, float(result), f"Value: {result}"
    return False, 0.0, "Invalid result"`,
    programs: `RESULT = 1 + 1\n---\nRESULT = 2 * 3`,
  },
  {
    label: "Find Large Value",
    description: "Score equals the value itself — evolve toward large numbers.",
    verifier: `def check(result, stdout):
    try:
        v = float(result)
        return True, v, f"Got {v}"
    except Exception:
        return False, 0.0, "Not a number"`,
    programs: `RESULT = 100\n---\nRESULT = 999`,
  },
  {
    label: "Bit Counting",
    description: "Maximize the number of set bits in an integer result.",
    verifier: `def check(result, stdout):
    try:
        n = int(result)
        bits = bin(n).count('1')
        return True, float(bits), f"{bits} bits set in {n}"
    except Exception:
        return False, 0.0, "Not an integer"`,
    programs: `RESULT = 255\n---\nRESULT = 65535`,
  },
];

// ---- Sub-components ----

function ScoreBar({ score, max }: { score: number; max: number }) {
  const pct = max > 0 ? Math.min((score / max) * 100, 100) : 0;
  const color =
    pct >= 70 ? "bg-green-500" : pct >= 40 ? "bg-yellow-500" : "bg-red-400";
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
        <div className={cn("h-full rounded-full", color)} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs font-mono w-14 text-right">{score.toFixed(3)}</span>
    </div>
  );
}

function CodeBlock({ code, className }: { code: string; className?: string }) {
  return (
    <pre
      className={cn(
        "bg-zinc-900 text-green-400 font-mono text-sm rounded-md p-4 overflow-x-auto whitespace-pre-wrap",
        className
      )}
    >
      {code}
    </pre>
  );
}

// ---- Main Page ----

export default function Search() {
  // Form state
  const [verifier, setVerifier] = useState("");
  const [programs, setPrograms] = useState("");
  const [maxIterations, setMaxIterations] = useState(5);
  const [populationSize, setPopulationSize] = useState(10);
  const [temperature, setTemperature] = useState(0.7);

  // Run state
  const [status, setStatus] = useState<"idle" | "loading" | "results" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResult | null>(null);

  // Population table — expanded row
  const [expandedRow, setExpandedRow] = useState<string | null>(null);

  // Lineage state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lineage, setLineage] = useState<LineageEntry[]>([]);
  const [lineageLoading, setLineageLoading] = useState(false);

  // Quick examples — collapsed
  const [examplesOpen, setExamplesOpen] = useState(false);

  function applyExample(ex: Example) {
    setVerifier(ex.verifier);
    setPrograms(ex.programs);
  }

  async function handleRun() {
    setStatus("loading");
    setError(null);
    setResults(null);
    setSelectedId(null);
    setLineage([]);

    const initialPrograms = programs
      .split("---")
      .map((p) => p.trim())
      .filter(Boolean);

    try {
      const result = await api.runSearch({
        check_function: verifier,
        initial_programs: initialPrograms,
        max_iterations: maxIterations,
        population_size: populationSize,
        temperature,
      }) as SearchResult;
      setResults(result);
      setStatus("results");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("error");
    }
  }

  async function handleSelectCandidate(id: string) {
    if (selectedId === id) {
      setSelectedId(null);
      setLineage([]);
      return;
    }
    setSelectedId(id);
    setLineageLoading(true);
    try {
      const data = await api.getLineage(id) as LineageEntry[];
      setLineage(data);
    } catch {
      setLineage([]);
    } finally {
      setLineageLoading(false);
    }
  }

  const bestScore = results?.best_score ?? 0;
  const maxPop = results
    ? Math.max(...results.population.map((c) => c.score))
    : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Construction Search</h1>
        <p className="text-muted-foreground mt-1">
          FunSearch-inspired evolutionary program search — define a verifier and let the system evolve programs.
        </p>
      </div>

      {/* Section 1: Configure */}
      <Card className="relative">
        {status === "loading" && (
          <div className="absolute inset-0 bg-background/70 backdrop-blur-sm rounded-lg flex items-center justify-center z-10">
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <span className="text-sm text-muted-foreground">Running search…</span>
            </div>
          </div>
        )}
        <CardHeader>
          <CardTitle className="text-lg">Configure Search</CardTitle>
          <CardDescription>Define a Python verifier function and seed programs, then tune parameters.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="verifier">Verifier Function</Label>
            <Textarea
              id="verifier"
              className="font-mono min-h-[140px]"
              placeholder={`def check(result, stdout):\n    if isinstance(result, (int, float)) and result > 0:\n        return True, float(result), f"Value: {result}"\n    return False, 0.0, "Invalid result"`}
              value={verifier}
              onChange={(e) => setVerifier(e.target.value)}
              disabled={status === "loading"}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="programs">Initial Programs</Label>
            <Textarea
              id="programs"
              className="font-mono min-h-[100px]"
              placeholder={`RESULT = 1 + 1\n---\nRESULT = 2 * 3`}
              value={programs}
              onChange={(e) => setPrograms(e.target.value)}
              disabled={status === "loading"}
            />
            <p className="text-xs text-muted-foreground">Separate programs with <code className="font-mono">---</code> on its own line.</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 items-end">
            <div className="space-y-1">
              <Label htmlFor="max-iter">Max Iterations</Label>
              <Input
                id="max-iter"
                type="number"
                min={1}
                max={100}
                value={maxIterations}
                onChange={(e) => setMaxIterations(Number(e.target.value))}
                disabled={status === "loading"}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pop-size">Population Size</Label>
              <Input
                id="pop-size"
                type="number"
                min={2}
                max={200}
                value={populationSize}
                onChange={(e) => setPopulationSize(Number(e.target.value))}
                disabled={status === "loading"}
              />
            </div>
            <div className="space-y-1 col-span-2">
              <Label htmlFor="temp">
                Temperature: <span className="font-mono text-primary">{temperature.toFixed(1)}</span>
              </Label>
              <input
                id="temp"
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                disabled={status === "loading"}
                className="w-full accent-primary"
              />
            </div>
          </div>

          {status === "error" && error && (
            <p className="text-sm text-destructive bg-destructive/10 rounded-md px-3 py-2">{error}</p>
          )}

          <Button onClick={handleRun} disabled={status === "loading" || !verifier.trim()} className="w-full sm:w-auto">
            {status === "loading" ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Running…
              </>
            ) : (
              "Run Search"
            )}
          </Button>
        </CardContent>
      </Card>

      {/* Section 2: Results */}
      <AnimatePresence>
        {status === "results" && results && (
          <motion.div
            key="results"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            transition={{ duration: 0.3 }}
            className="space-y-4"
          >
            {/* Hero stats */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[
                { label: "Best Score", value: bestScore.toFixed(4), highlight: true },
                { label: "Iterations Run", value: String(results.iterations_run) },
                { label: "Total Evaluated", value: String(results.total_evaluated) },
                { label: "Population Size", value: String(results.population_size) },
              ].map(({ label, value, highlight }) => (
                <Card key={label} className="p-4 text-center">
                  <p className="text-xs text-muted-foreground uppercase tracking-wide">{label}</p>
                  <p className={cn("text-2xl font-bold mt-1", highlight ? "text-green-500" : "")}>{value}</p>
                </Card>
              ))}
            </div>

            {/* Best program */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Best Program</CardTitle>
              </CardHeader>
              <CardContent>
                <CodeBlock code={results.best_program} />
              </CardContent>
            </Card>

            {/* Population table */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Population</CardTitle>
                <CardDescription>Click a row to view its lineage.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/40">
                        <th className="px-4 py-2 text-left font-medium w-12">#</th>
                        <th className="px-4 py-2 text-left font-medium">Score</th>
                        <th className="px-4 py-2 text-left font-medium w-24">Gen</th>
                        <th className="px-4 py-2 text-left font-medium">Program</th>
                        <th className="px-4 py-2 text-left font-medium hidden sm:table-cell">Parent</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.population.map((candidate, idx) => {
                        const isExpanded = expandedRow === candidate.id;
                        const isSelected = selectedId === candidate.id;
                        return (
                          <>
                            <tr
                              key={candidate.id}
                              className={cn(
                                "border-b cursor-pointer transition-colors hover:bg-muted/30",
                                isSelected && "bg-primary/5"
                              )}
                              onClick={() => {
                                setExpandedRow(isExpanded ? null : candidate.id);
                                void handleSelectCandidate(candidate.id);
                              }}
                            >
                              <td className="px-4 py-2 text-muted-foreground">{idx + 1}</td>
                              <td className="px-4 py-2 min-w-[140px]">
                                <ScoreBar score={candidate.score} max={maxPop} />
                              </td>
                              <td className="px-4 py-2 font-mono text-xs">{candidate.generation}</td>
                              <td className="px-4 py-2 font-mono text-xs max-w-[240px] truncate">
                                {candidate.program}
                              </td>
                              <td className="px-4 py-2 font-mono text-xs text-muted-foreground hidden sm:table-cell">
                                {candidate.parent_id ?? "—"}
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr key={`${candidate.id}-expanded`} className="bg-muted/20">
                                <td colSpan={5} className="px-4 py-3">
                                  <CodeBlock code={candidate.program} className="text-xs" />
                                </td>
                              </tr>
                            )}
                          </>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Section 3: Lineage Viewer */}
      <AnimatePresence>
        {selectedId && (lineage.length > 0 || lineageLoading) && (
          <motion.div
            key="lineage"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            transition={{ duration: 0.3 }}
          >
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Lineage</CardTitle>
                <CardDescription>Ancestry chain for selected candidate.</CardDescription>
              </CardHeader>
              <CardContent>
                {lineageLoading ? (
                  <div className="flex items-center gap-2 text-muted-foreground text-sm">
                    <Loader2 className="h-4 w-4 animate-spin" /> Loading lineage…
                  </div>
                ) : (
                  <div className="space-y-2">
                    {lineage.map((entry, idx) => {
                      const isTarget = entry.id === selectedId;
                      return (
                        <motion.div
                          key={entry.id}
                          initial={{ opacity: 0, x: -16 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: idx * 0.06 }}
                          className="relative"
                        >
                          <Card
                            className={cn(
                              "border transition-colors",
                              isTarget && "border-primary/50 bg-primary/5"
                            )}
                          >
                            <CardContent className="p-4 space-y-2">
                              <div className="flex items-center gap-3 text-sm">
                                <span className="font-mono text-xs text-muted-foreground">Gen {entry.generation}</span>
                                <span className={cn("font-semibold", isTarget ? "text-green-500" : "")}>
                                  Score: {entry.score.toFixed(4)}
                                </span>
                                {isTarget && (
                                  <span className="text-xs bg-primary/10 text-primary rounded px-1.5 py-0.5">Selected</span>
                                )}
                              </div>
                              <CodeBlock code={entry.program} className="text-xs" />
                            </CardContent>
                          </Card>
                          {idx < lineage.length - 1 && (
                            <div className="flex justify-center my-1">
                              <ArrowDown className="h-4 w-4 text-muted-foreground" />
                            </div>
                          )}
                        </motion.div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Section 4: Quick Examples */}
      <Card>
        <CardHeader
          className="cursor-pointer select-none"
          onClick={() => setExamplesOpen((o) => !o)}
        >
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base">Quick Examples</CardTitle>
              <CardDescription>Pre-built verifiers to get started.</CardDescription>
            </div>
            {examplesOpen ? (
              <ChevronUp className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            )}
          </div>
        </CardHeader>
        <AnimatePresence initial={false}>
          {examplesOpen && (
            <motion.div
              key="examples-body"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <CardContent className="grid sm:grid-cols-3 gap-4 pt-0">
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex.label}
                    type="button"
                    onClick={() => {
                      applyExample(ex);
                      setExamplesOpen(false);
                    }}
                    className="text-left rounded-lg border p-4 hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <p className="font-semibold text-sm">{ex.label}</p>
                    <p className="text-xs text-muted-foreground mt-1">{ex.description}</p>
                  </button>
                ))}
              </CardContent>
            </motion.div>
          )}
        </AnimatePresence>
      </Card>
    </div>
  );
}
