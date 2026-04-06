import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Sparkles } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Dialog, DialogHeader, DialogTitle, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

interface ExpertiseDomain {
  name: string;
  keywords: string[];
  confidence: number;
}

interface Researcher {
  id: string;
  name: string;
  affiliation: string;
  interests: string[];
  expertise_domains: ExpertiseDomain[];
}

interface Recommendation {
  entity_id?: string;
  entity_name?: string;
  name?: string;
  relevance_score: number;
  reason: string;
  is_serendipitous?: boolean;
}

interface DigestData {
  recommendations: Recommendation[];
  serendipity_picks: Recommendation[];
}

const DOMAIN_COLORS = [
  "bg-blue-500/20 text-blue-700 dark:text-blue-300",
  "bg-purple-500/20 text-purple-700 dark:text-purple-300",
  "bg-green-500/20 text-green-700 dark:text-green-300",
  "bg-amber-500/20 text-amber-700 dark:text-amber-300",
  "bg-rose-500/20 text-rose-700 dark:text-rose-300",
  "bg-cyan-500/20 text-cyan-700 dark:text-cyan-300",
];

interface DomainRow {
  name: string;
  keywords: string;
  confidence: number;
}

function CreateResearcherDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [affiliation, setAffiliation] = useState("");
  const [interests, setInterests] = useState("");
  const [domains, setDomains] = useState<DomainRow[]>([{ name: "", keywords: "", confidence: 0.8 }]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function reset() {
    setName("");
    setAffiliation("");
    setInterests("");
    setDomains([{ name: "", keywords: "", confidence: 0.8 }]);
    setError("");
  }

  function updateDomain(i: number, field: keyof DomainRow, value: string | number) {
    setDomains((prev) => prev.map((d, idx) => (idx === i ? { ...d, [field]: value } : d)));
  }

  function addDomain() {
    setDomains((prev) => [...prev, { name: "", keywords: "", confidence: 0.8 }]);
  }

  function removeDomain(i: number) {
    setDomains((prev) => prev.filter((_, idx) => idx !== i));
  }

  async function handleSubmit() {
    if (!name.trim()) { setError("Name is required."); return; }
    setLoading(true);
    setError("");
    try {
      const expertiseDomains = domains
        .filter((d) => d.name.trim())
        .map((d) => ({
          name: d.name.trim(),
          keywords: d.keywords.split(",").map((k) => k.trim()).filter(Boolean),
          confidence: d.confidence,
        }));
      await api.createResearcher({
        name: name.trim(),
        affiliation: affiliation.trim(),
        interests: interests.split(",").map((i) => i.trim()).filter(Boolean),
        expertise_domains: expertiseDomains,
      });
      reset();
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create researcher.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onClose={() => { reset(); onClose(); }} className="max-w-xl">
      <DialogHeader>
        <DialogTitle>New Researcher</DialogTitle>
      </DialogHeader>
      <DialogContent className="space-y-4 max-h-[70vh] overflow-y-auto">
        <div className="space-y-1">
          <Label htmlFor="r-name">Name *</Label>
          <Input id="r-name" placeholder="Dr. Jane Smith" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="r-affil">Affiliation</Label>
          <Input id="r-affil" placeholder="MIT CSAIL" value={affiliation} onChange={(e) => setAffiliation(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="r-interests">Interests (comma-separated)</Label>
          <Input id="r-interests" placeholder="formal verification, type theory, …" value={interests} onChange={(e) => setInterests(e.target.value)} />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Expertise Domains</Label>
            <Button type="button" size="sm" variant="outline" onClick={addDomain}>
              <Plus className="h-3 w-3 mr-1" />
              Add Domain
            </Button>
          </div>
          {domains.map((d, i) => (
            <div key={i} className="rounded-md border p-3 space-y-2 bg-muted/20">
              <div className="flex gap-2">
                <Input
                  placeholder="Domain name"
                  value={d.name}
                  onChange={(e) => updateDomain(i, "name", e.target.value)}
                  className="flex-1"
                />
                {domains.length > 1 && (
                  <Button type="button" size="sm" variant="ghost" onClick={() => removeDomain(i)} className="shrink-0 text-destructive hover:text-destructive">
                    ×
                  </Button>
                )}
              </div>
              <Input
                placeholder="Keywords (comma-separated)"
                value={d.keywords}
                onChange={(e) => updateDomain(i, "keywords", e.target.value)}
              />
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Confidence</span>
                  <span>{d.confidence.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={d.confidence}
                  onChange={(e) => updateDomain(i, "confidence", parseFloat(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>
            </div>
          ))}
        </div>

        {error && <p className="text-xs text-destructive">{error}</p>}
      </DialogContent>
      <DialogFooter>
        <Button variant="outline" onClick={() => { reset(); onClose(); }} disabled={loading}>Cancel</Button>
        <Button onClick={() => void handleSubmit()} disabled={loading}>
          {loading ? "Creating…" : "Create Researcher"}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

function RecommendationCard({ rec, serendipitous }: { rec: Recommendation; serendipitous?: boolean }) {
  const label = rec.entity_name ?? rec.name ?? rec.entity_id ?? "Unknown";
  const score = Math.round(rec.relevance_score * 100);
  return (
    <div className={cn("rounded-md border p-3 space-y-2", serendipitous && "border-purple-500/50 bg-purple-500/5")}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        {serendipitous && <Sparkles className="h-3.5 w-3.5 text-purple-500 shrink-0" />}
        <span className="text-xs font-mono text-muted-foreground shrink-0">{score}%</span>
      </div>
      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
        <motion.div
          className={cn("h-full rounded-full", serendipitous ? "bg-purple-500" : "bg-primary")}
          initial={{ width: 0 }}
          animate={{ width: `${score}%` }}
          transition={{ duration: 0.6, ease: "easeOut" }}
        />
      </div>
      {rec.reason && <p className="text-xs text-muted-foreground italic">{rec.reason}</p>}
    </div>
  );
}

function ResearcherDetail({ researcher }: { researcher: Researcher }) {
  const [recs, setRecs] = useState<Recommendation[]>([]);
  const [recsLoading, setRecsLoading] = useState(false);
  const [digest, setDigest] = useState<DigestData | null>(null);
  const [digestLoading, setDigestLoading] = useState(false);
  const [showDigest, setShowDigest] = useState(false);

  async function loadRecs() {
    setRecsLoading(true);
    try {
      const data = await api.getRecommendations(researcher.id) as Recommendation[];
      setRecs(data);
    } catch {
      setRecs([]);
    } finally {
      setRecsLoading(false);
    }
  }

  async function loadDigest() {
    setDigestLoading(true);
    setShowDigest(true);
    try {
      const data = await api.getDigest(researcher.id) as DigestData;
      setDigest(data);
    } catch {
      setDigest(null);
    } finally {
      setDigestLoading(false);
    }
  }

  return (
    <motion.div
      key={researcher.id}
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-4"
    >
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{researcher.name}</CardTitle>
          {researcher.affiliation && <CardDescription>{researcher.affiliation}</CardDescription>}
        </CardHeader>
        <CardContent className="space-y-4">
          {researcher.interests.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Interests</p>
              <div className="flex flex-wrap gap-1.5">
                {researcher.interests.map((interest) => (
                  <Badge key={interest} variant="outline" className="text-xs">
                    {interest}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {researcher.expertise_domains.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Expertise Domains</p>
              {researcher.expertise_domains.map((domain, i) => (
                <div key={domain.name} className="rounded-md border p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Badge className={cn("text-xs border-0", DOMAIN_COLORS[i % DOMAIN_COLORS.length])}>
                      {domain.name}
                    </Badge>
                    <span className="text-xs text-muted-foreground font-mono">{Math.round(domain.confidence * 100)}%</span>
                  </div>
                  {domain.keywords.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {domain.keywords.map((kw) => (
                        <Badge key={kw} variant="outline" className="text-xs px-1.5 py-0">
                          {kw}
                        </Badge>
                      ))}
                    </div>
                  )}
                  <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${Math.round(domain.confidence * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recommendations */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base">Recommendations</CardTitle>
            <Button size="sm" onClick={() => void loadRecs()} disabled={recsLoading}>
              {recsLoading ? "Loading…" : "Get Recommendations"}
            </Button>
          </div>
        </CardHeader>
        {recs.length > 0 && (
          <CardContent className="space-y-2">
            {recs.map((rec, i) => (
              <RecommendationCard key={rec.entity_id ?? i} rec={rec} />
            ))}
          </CardContent>
        )}
      </Card>

      {/* Daily Digest */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-purple-500" />
              Daily Digest
            </CardTitle>
            <Button size="sm" variant="outline" onClick={() => void loadDigest()} disabled={digestLoading}>
              {digestLoading ? "Loading…" : "Get Digest"}
            </Button>
          </div>
        </CardHeader>
        {showDigest && digest && (
          <CardContent className="space-y-4">
            {digest.recommendations && digest.recommendations.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Recommended</p>
                {digest.recommendations.map((rec, i) => (
                  <RecommendationCard key={rec.entity_id ?? i} rec={rec} />
                ))}
              </div>
            )}
            {digest.serendipity_picks && digest.serendipity_picks.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-purple-500 uppercase tracking-wide flex items-center gap-1">
                  <Sparkles className="h-3 w-3" />
                  Serendipity Picks
                </p>
                {digest.serendipity_picks.map((rec, i) => (
                  <RecommendationCard key={rec.entity_id ?? i} rec={rec} serendipitous />
                ))}
              </div>
            )}
          </CardContent>
        )}
      </Card>
    </motion.div>
  );
}

function ResearcherListCard({
  researcher,
  selected,
  onClick,
}: {
  researcher: Researcher;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <Card
      className={cn(
        "cursor-pointer transition-colors hover:border-primary/40",
        selected && "border-primary bg-primary/5"
      )}
      onClick={onClick}
    >
      <CardHeader className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold text-sm leading-snug">{researcher.name}</p>
            {researcher.affiliation && (
              <p className="text-xs text-muted-foreground mt-0.5 truncate">{researcher.affiliation}</p>
            )}
          </div>
        </div>
        {researcher.expertise_domains.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-2">
            {researcher.expertise_domains.map((d, i) => (
              <Badge key={d.name} className={cn("text-xs border-0", DOMAIN_COLORS[i % DOMAIN_COLORS.length])}>
                {d.name}
              </Badge>
            ))}
          </div>
        )}
        {researcher.interests.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1">
            {researcher.interests.slice(0, 4).map((interest) => (
              <Badge key={interest} variant="outline" className="text-xs px-1.5 py-0">
                {interest}
              </Badge>
            ))}
          </div>
        )}
      </CardHeader>
    </Card>
  );
}

export default function Researchers() {
  const [researchers, setResearchers] = useState<Researcher[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Researcher | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  async function loadResearchers() {
    setLoading(true);
    try {
      const data = await api.listResearchers() as Researcher[];
      setResearchers(data);
    } catch {
      setResearchers([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadResearchers(); }, []);

  return (
    <div className="flex gap-6 h-[calc(100vh-10rem)]">
      {/* Left panel: list */}
      <div className="w-1/3 flex flex-col gap-3 overflow-hidden">
        <div className="flex items-center justify-between gap-2 shrink-0">
          <h2 className="text-lg font-semibold">Researchers</h2>
          <Button size="sm" onClick={() => setShowCreate(true)}>
            <Plus className="h-3.5 w-3.5 mr-1" />
            New
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {loading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-24 rounded-lg border bg-card animate-pulse" />
            ))
          ) : researchers.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground text-sm">
              No researchers yet. Add the first one.
            </div>
          ) : (
            researchers.map((r) => (
              <ResearcherListCard
                key={r.id}
                researcher={r}
                selected={selected?.id === r.id}
                onClick={() => setSelected(r)}
              />
            ))
          )}
        </div>
      </div>

      {/* Right panel: detail */}
      <div className="flex-1 overflow-y-auto">
        <AnimatePresence mode="wait">
          {selected ? (
            <ResearcherDetail key={selected.id} researcher={selected} />
          ) : (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex items-center justify-center h-full text-muted-foreground text-sm"
            >
              Select a researcher to view details
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <CreateResearcherDialog
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={() => void loadResearchers()}
      />
    </div>
  );
}
