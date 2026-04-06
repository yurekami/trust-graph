import { useState } from "react";
import { motion } from "framer-motion";
import {
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronUp, Plus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Select, Label } from "@/components/ui/input";
import { api } from "@/lib/api";
import { cn, timeAgo, trustColor } from "@/lib/utils";

// ── Types ────────────────────────────────────────────────────────────────────

interface Signal {
  id: string;
  signal_type: string;
  source: string;
  confidence: number;
  evidence: string;
  timestamp: string;
}

interface TrustCloud {
  claim_id: string;
  claim_statement: string;
  composite_score: number;
  formally_verified: boolean;
  replication_count: number;
  refutation_count: number;
  signals: Signal[];
}

interface ClaimRef {
  claim_id: string;
  statement: string;
  status: string;
}

// ── Constants ────────────────────────────────────────────────────────────────

const SIGNAL_TYPES = [
  "formal_proof",
  "peer_review",
  "replication",
  "refutation",
  "citation",
  "computation",
  "cryptographic",
  "annotation",
] as const;

type SignalType = (typeof SIGNAL_TYPES)[number];

const SIGNAL_COLORS: Record<string, string> = {
  formal_proof: "bg-green-500/20 text-green-400",
  peer_review: "bg-blue-500/20 text-blue-400",
  replication: "bg-purple-500/20 text-purple-400",
  refutation: "bg-red-500/20 text-red-400",
  citation: "bg-cyan-500/20 text-cyan-400",
  computation: "bg-orange-500/20 text-orange-400",
  cryptographic: "bg-yellow-500/20 text-yellow-400",
  annotation: "bg-gray-500/20 text-gray-400",
};

const RADAR_AXES: SignalType[] = [
  "formal_proof",
  "peer_review",
  "replication",
  "citation",
  "computation",
  "cryptographic",
  "annotation",
];

// ── Helpers ──────────────────────────────────────────────────────────────────

function avgConfidence(signals: Signal[], type: string): number {
  const filtered = signals.filter((s) => s.signal_type === type);
  if (!filtered.length) return 0;
  return filtered.reduce((sum, s) => sum + s.confidence, 0) / filtered.length;
}

function buildRadarData(signals: Signal[]) {
  return RADAR_AXES.map((axis) => ({
    axis: axis.replace(/_/g, " "),
    value: avgConfidence(signals, axis),
  }));
}

function buildLineData(signals: Signal[]) {
  const sorted = [...signals].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
  let running = 0;
  return sorted.map((s) => {
    running += s.confidence;
    return {
      time: new Date(s.timestamp).toLocaleDateString(),
      cumulative: Math.round(running * 100) / 100,
    };
  });
}

// ── Animated ring ─────────────────────────────────────────────────────────────

function ScoreRing({ score }: { score: number }) {
  const r = 52;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - score);

  return (
    <div className="relative inline-flex items-center justify-center">
      <svg width={128} height={128} className="-rotate-90">
        <circle cx={64} cy={64} r={r} stroke="currentColor" strokeWidth={8} fill="none" className="text-border" />
        <motion.circle
          cx={64}
          cy={64}
          r={r}
          stroke="currentColor"
          strokeWidth={8}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circ}
          className="text-primary"
          initial={{ strokeDashoffset: circ }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 1.2, ease: "easeOut" }}
        />
      </svg>
      <div className="absolute flex flex-col items-center">
        <span className={cn("text-2xl font-bold tabular-nums", trustColor(score))}>
          {score.toFixed(3)}
        </span>
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function Trust() {
  const [claimId, setClaimId] = useState("");
  const [trust, setTrust] = useState<TrustCloud | null>(null);
  const [deps, setDeps] = useState<ClaimRef[]>([]);
  const [dependents, setDependents] = useState<ClaimRef[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Add signal form
  const [addOpen, setAddOpen] = useState(false);
  const [sigType, setSigType] = useState<SignalType>("peer_review");
  const [sigSource, setSigSource] = useState("");
  const [sigConfidence, setSigConfidence] = useState(0.5);
  const [sigEvidence, setSigEvidence] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function loadTrust() {
    if (!claimId.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const [tc, d, dt] = await Promise.all([
        api.getTrustCloud(claimId.trim()) as Promise<TrustCloud>,
        api.getDependencies(claimId.trim()) as Promise<ClaimRef[]>,
        api.getDependents(claimId.trim()) as Promise<ClaimRef[]>,
      ]);
      setTrust(tc);
      setDeps(d);
      setDependents(dt);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }

  async function submitSignal() {
    if (!trust) return;
    setSubmitting(true);
    try {
      await api.addSignal(trust.claim_id, {
        signal_type: sigType,
        source: sigSource,
        confidence: sigConfidence,
        evidence: sigEvidence,
      });
      setSigSource("");
      setSigEvidence("");
      setSigConfidence(0.5);
      setAddOpen(false);
      await loadTrust();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to submit signal");
    } finally {
      setSubmitting(false);
    }
  }

  const radarData = trust ? buildRadarData(trust.signals) : [];
  const lineData = trust ? buildLineData(trust.signals) : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Trust Cloud</h1>
        <p className="text-muted-foreground mt-1">
          Visualize the composite trust score for any claim.
        </p>
      </div>

      {/* Claim Loader */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex gap-3">
            <Input
              placeholder="Enter claim ID…"
              value={claimId}
              onChange={(e) => setClaimId(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && loadTrust()}
              className="flex-1"
            />
            <Button onClick={loadTrust} disabled={loading}>
              {loading ? "Loading…" : "Load Trust Cloud"}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground mt-2">
            Or{" "}
            <Link to="/entities" className="text-primary underline underline-offset-4">
              Browse Claims
            </Link>{" "}
            to find a claim ID.
          </p>
        </CardContent>
      </Card>

      {error && (
        <div className="rounded-md bg-destructive/10 border border-destructive/30 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {trust && (
        <div className="space-y-6">
          {/* Score Hero */}
          <Card>
            <CardContent className="pt-6">
              <div className="flex flex-col items-center gap-4">
                <p className="text-sm text-muted-foreground font-medium truncate max-w-xl text-center">
                  {trust.claim_statement}
                </p>
                <ScoreRing score={trust.composite_score} />
                <p className="text-sm text-muted-foreground">Composite Trust Score</p>
                <div className="flex flex-wrap gap-2 justify-center">
                  <Badge variant={trust.formally_verified ? "verified" : "refuted"}>
                    Formally Verified {trust.formally_verified ? "✓" : "✗"}
                  </Badge>
                  <Badge variant="secondary">{trust.replication_count} replications</Badge>
                  <Badge variant={trust.refutation_count > 0 ? "contested" : "secondary"}>
                    {trust.refutation_count} refutations
                  </Badge>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Charts */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Signal Confidence by Type</CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={260}>
                  <RadarChart data={radarData}>
                    <PolarGrid />
                    <PolarAngleAxis dataKey="axis" tick={{ fontSize: 11 }} />
                    <Radar
                      dataKey="value"
                      stroke="hsl(var(--primary))"
                      fill="hsl(var(--primary))"
                      fillOpacity={0.3}
                    />
                  </RadarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Cumulative Confidence Over Time</CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={lineData}>
                    <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Line
                      type="monotone"
                      dataKey="cumulative"
                      stroke="hsl(var(--primary))"
                      strokeWidth={2}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          {/* Signal List */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Trust Signals ({trust.signals.length})</CardTitle>
            </CardHeader>
            <CardContent>
              {trust.signals.length === 0 ? (
                <p className="text-sm text-muted-foreground">No signals yet.</p>
              ) : (
                <div className="space-y-2">
                  {trust.signals.map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-md border p-3"
                    >
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
                          SIGNAL_COLORS[s.signal_type] ?? "bg-muted/20 text-muted-foreground"
                        )}
                      >
                        {s.signal_type.replace(/_/g, " ")}
                      </span>
                      <span className="text-sm font-medium flex-1 truncate">{s.source}</span>
                      <div className="flex items-center gap-2 min-w-[120px]">
                        <div className="flex-1 h-1.5 rounded-full bg-border overflow-hidden">
                          <div
                            className="h-full bg-primary rounded-full"
                            style={{ width: `${s.confidence * 100}%` }}
                          />
                        </div>
                        <span className="text-xs tabular-nums text-muted-foreground w-8 text-right">
                          {s.confidence.toFixed(2)}
                        </span>
                      </div>
                      <span className="text-xs text-muted-foreground truncate max-w-[200px]">
                        {s.evidence}
                      </span>
                      <span className="text-xs text-muted-foreground whitespace-nowrap">
                        {timeAgo(s.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Add Signal (collapsible) */}
          <Card>
            <button
              className="w-full flex items-center justify-between px-6 py-4"
              onClick={() => setAddOpen((o) => !o)}
            >
              <span className="font-semibold flex items-center gap-2">
                <Plus className="h-4 w-4" /> Add Signal
              </span>
              {addOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {addOpen && (
              <CardContent className="border-t pt-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label>Signal Type</Label>
                    <Select
                      value={sigType}
                      onChange={(e) => setSigType(e.target.value as SignalType)}
                    >
                      {SIGNAL_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t.replace(/_/g, " ")}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Source</Label>
                    <Input
                      placeholder="e.g. arxiv:2401.00001"
                      value={sigSource}
                      onChange={(e) => setSigSource(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Confidence: {sigConfidence.toFixed(2)}</Label>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={sigConfidence}
                      onChange={(e) => setSigConfidence(parseFloat(e.target.value))}
                      className="w-full accent-primary"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Evidence</Label>
                    <Textarea
                      placeholder="Describe the evidence supporting this signal…"
                      value={sigEvidence}
                      onChange={(e) => setSigEvidence(e.target.value)}
                    />
                  </div>
                </div>
                <Button className="mt-4" onClick={submitSignal} disabled={submitting}>
                  {submitting ? "Submitting…" : "Submit Signal"}
                </Button>
              </CardContent>
            )}
          </Card>

          {/* Dependencies */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Depends On</CardTitle>
              </CardHeader>
              <CardContent>
                {deps.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No dependencies.</p>
                ) : (
                  <div className="space-y-2">
                    {deps.map((d) => (
                      <button
                        key={d.claim_id}
                        className="w-full text-left rounded-md border p-3 hover:bg-accent transition-colors"
                        onClick={() => {
                          setClaimId(d.claim_id);
                          loadTrust();
                        }}
                      >
                        <div className="flex items-start gap-2">
                          <Badge
                            className={cn(
                              "mt-0.5 shrink-0",
                              d.status === "verified"
                                ? "bg-verified/20 text-verified border-transparent"
                                : d.status === "refuted"
                                  ? "bg-destructive/20 text-destructive border-transparent"
                                  : ""
                            )}
                          >
                            {d.status}
                          </Badge>
                          <span className="text-sm">{d.statement}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Depended On By</CardTitle>
              </CardHeader>
              <CardContent>
                {dependents.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nothing depends on this claim.</p>
                ) : (
                  <div className="space-y-2">
                    {dependents.map((d) => (
                      <button
                        key={d.claim_id}
                        className="w-full text-left rounded-md border p-3 hover:bg-accent transition-colors"
                        onClick={() => {
                          setClaimId(d.claim_id);
                          loadTrust();
                        }}
                      >
                        <div className="flex items-start gap-2">
                          <Badge
                            className={cn(
                              "mt-0.5 shrink-0",
                              d.status === "verified"
                                ? "bg-verified/20 text-verified border-transparent"
                                : d.status === "refuted"
                                  ? "bg-destructive/20 text-destructive border-transparent"
                                  : ""
                            )}
                          >
                            {d.status}
                          </Badge>
                          <span className="text-sm">{d.statement}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
