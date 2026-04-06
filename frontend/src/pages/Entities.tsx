import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Search, Plus, ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Select, Label } from "@/components/ui/input";
import { Dialog, DialogHeader, DialogTitle, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { api } from "@/lib/api";

interface Entity {
  id: string;
  name: string;
  entity_type: string;
  description: string;
  formal_statement?: string;
  source_paper?: string;
  tags: string[];
  created_at: string;
}

interface Claim {
  id: string;
  statement: string;
  formal_statement?: string;
  status: string;
}

const ENTITY_TYPES = ["theorem", "definition", "lemma", "conjecture", "construction", "dataset", "method", "result"];

const statusVariant = (s: string): "verified" | "proposed" | "contested" | "refuted" | "secondary" => {
  if (s === "verified") return "verified";
  if (s === "proposed") return "proposed";
  if (s === "contested") return "contested";
  if (s === "refuted") return "refuted";
  return "secondary";
};

function EntityCard({
  entity,
  onClaimCreated,
}: {
  entity: Entity;
  onClaimCreated: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [claimsLoading, setClaimsLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [showClaimDialog, setShowClaimDialog] = useState(false);

  async function loadClaims() {
    setClaimsLoading(true);
    try {
      const data = await api.listClaims({ entity_id: entity.id }) as Claim[];
      setClaims(data);
    } catch {
      setClaims([]);
    } finally {
      setClaimsLoading(false);
    }
  }

  function handleToggle() {
    if (!expanded) void loadClaims();
    setExpanded((v) => !v);
  }

  const filteredClaims = statusFilter === "all" ? claims : claims.filter((c) => c.status === statusFilter);

  return (
    <>
      <Card className="cursor-pointer hover:border-primary/30 transition-colors">
        <CardHeader className="pb-2" onClick={handleToggle}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <Badge variant="secondary" className="capitalize text-xs shrink-0">
                  {entity.entity_type}
                </Badge>
                {entity.source_paper && (
                  <a
                    href={entity.source_paper}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="text-xs text-muted-foreground hover:text-primary flex items-center gap-0.5"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Paper
                  </a>
                )}
              </div>
              <h3 className="font-semibold text-sm leading-snug">{entity.name}</h3>
            </div>
            <button className="text-muted-foreground shrink-0 mt-0.5">
              {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
          </div>
          {entity.description && (
            <p className="text-xs text-muted-foreground line-clamp-2 mt-1">{entity.description}</p>
          )}
          {entity.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {entity.tags.map((tag) => (
                <Badge key={tag} variant="outline" className="text-xs px-1.5 py-0">
                  {tag}
                </Badge>
              ))}
            </div>
          )}
        </CardHeader>

        <AnimatePresence>
          {expanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <CardContent className="pt-0 border-t">
                <div className="flex items-center justify-between gap-2 mt-3 mb-3">
                  <Select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="h-8 text-xs w-36"
                  >
                    <option value="all">All statuses</option>
                    <option value="verified">Verified</option>
                    <option value="proposed">Proposed</option>
                    <option value="contested">Contested</option>
                    <option value="refuted">Refuted</option>
                    <option value="under_review">Under Review</option>
                  </Select>
                  <Button size="sm" onClick={() => setShowClaimDialog(true)}>
                    <Plus className="h-3 w-3 mr-1" />
                    New Claim
                  </Button>
                </div>

                {claimsLoading ? (
                  <div className="space-y-2">
                    {Array.from({ length: 2 }).map((_, i) => (
                      <div key={i} className="h-12 rounded bg-muted animate-pulse" />
                    ))}
                  </div>
                ) : filteredClaims.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-2">No claims found.</p>
                ) : (
                  <div className="space-y-2">
                    {filteredClaims.map((claim) => (
                      <div key={claim.id} className="rounded-md border p-2.5 space-y-1">
                        <div className="flex items-start gap-2">
                          <Badge variant={statusVariant(claim.status)} className="capitalize text-xs shrink-0 mt-0.5">
                            {claim.status}
                          </Badge>
                          <p className="text-xs text-foreground/80">{claim.statement}</p>
                        </div>
                        {claim.formal_statement && (
                          <pre className="text-xs bg-muted rounded p-2 overflow-x-auto font-mono">
                            {claim.formal_statement}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </motion.div>
          )}
        </AnimatePresence>
      </Card>

      <CreateClaimDialog
        open={showClaimDialog}
        entityId={entity.id}
        onClose={() => setShowClaimDialog(false)}
        onCreated={() => {
          void loadClaims();
          onClaimCreated();
        }}
      />
    </>
  );
}

function CreateClaimDialog({
  open,
  entityId,
  onClose,
  onCreated,
}: {
  open: boolean;
  entityId: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [statement, setStatement] = useState("");
  const [formalStatement, setFormalStatement] = useState("");
  const [dependsOn, setDependsOn] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function reset() {
    setStatement("");
    setFormalStatement("");
    setDependsOn("");
    setError("");
  }

  async function handleSubmit() {
    if (!statement.trim()) { setError("Statement is required."); return; }
    setLoading(true);
    setError("");
    try {
      await api.createClaim({
        entity_id: entityId,
        statement: statement.trim(),
        formal_statement: formalStatement.trim() || undefined,
        depends_on: dependsOn.split(",").map((s) => s.trim()).filter(Boolean),
      });
      reset();
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create claim.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onClose={() => { reset(); onClose(); }}>
      <DialogHeader>
        <DialogTitle>New Claim</DialogTitle>
      </DialogHeader>
      <DialogContent className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="claim-statement">Statement *</Label>
          <Textarea
            id="claim-statement"
            placeholder="Describe the claim…"
            value={statement}
            onChange={(e) => setStatement(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="claim-formal">Formal statement (optional)</Label>
          <Textarea
            id="claim-formal"
            placeholder="Lean 4 / formal notation…"
            value={formalStatement}
            onChange={(e) => setFormalStatement(e.target.value)}
            className="font-mono text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="claim-depends">Depends on (comma-separated IDs, optional)</Label>
          <Input
            id="claim-depends"
            placeholder="id1, id2, …"
            value={dependsOn}
            onChange={(e) => setDependsOn(e.target.value)}
          />
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
      </DialogContent>
      <DialogFooter>
        <Button variant="outline" onClick={() => { reset(); onClose(); }} disabled={loading}>
          Cancel
        </Button>
        <Button onClick={() => void handleSubmit()} disabled={loading}>
          {loading ? "Creating…" : "Create Claim"}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

function CreateEntityDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [entityType, setEntityType] = useState("theorem");
  const [description, setDescription] = useState("");
  const [formalStatement, setFormalStatement] = useState("");
  const [sourcePaper, setSourcePaper] = useState("");
  const [tags, setTags] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function reset() {
    setName("");
    setEntityType("theorem");
    setDescription("");
    setFormalStatement("");
    setSourcePaper("");
    setTags("");
    setError("");
  }

  async function handleSubmit() {
    if (!name.trim()) { setError("Name is required."); return; }
    setLoading(true);
    setError("");
    try {
      await api.createEntity({
        name: name.trim(),
        entity_type: entityType,
        description: description.trim(),
        formal_statement: formalStatement.trim() || undefined,
        source_paper: sourcePaper.trim() || undefined,
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      });
      reset();
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create entity.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onClose={() => { reset(); onClose(); }}>
      <DialogHeader>
        <DialogTitle>New Entity</DialogTitle>
      </DialogHeader>
      <DialogContent className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="ent-name">Name *</Label>
          <Input
            id="ent-name"
            placeholder="e.g. Pythagorean Theorem"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ent-type">Type</Label>
          <Select id="ent-type" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
            {ENTITY_TYPES.map((t) => (
              <option key={t} value={t} className="capitalize">
                {t.charAt(0).toUpperCase() + t.slice(1)}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="ent-desc">Description</Label>
          <Textarea
            id="ent-desc"
            placeholder="Brief description…"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ent-formal">Formal statement (optional)</Label>
          <Textarea
            id="ent-formal"
            placeholder="Lean 4 / formal notation…"
            value={formalStatement}
            onChange={(e) => setFormalStatement(e.target.value)}
            className="font-mono text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ent-source">Source paper URL (optional)</Label>
          <Input
            id="ent-source"
            placeholder="https://arxiv.org/…"
            value={sourcePaper}
            onChange={(e) => setSourcePaper(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ent-tags">Tags (comma-separated, optional)</Label>
          <Input
            id="ent-tags"
            placeholder="algebra, number-theory, …"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
          />
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
      </DialogContent>
      <DialogFooter>
        <Button variant="outline" onClick={() => { reset(); onClose(); }} disabled={loading}>
          Cancel
        </Button>
        <Button onClick={() => void handleSubmit()} disabled={loading}>
          {loading ? "Creating…" : "Create Entity"}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

export default function Entities() {
  const [entities, setEntities] = useState<Entity[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [showCreateDialog, setShowCreateDialog] = useState(false);

  async function loadEntities() {
    setLoading(true);
    try {
      const data = await api.listEntities() as Entity[];
      setEntities(data);
    } catch {
      setEntities([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadEntities(); }, []);

  const filtered = entities.filter((e) => {
    const matchSearch =
      search.trim() === "" ||
      e.name.toLowerCase().includes(search.toLowerCase()) ||
      e.description.toLowerCase().includes(search.toLowerCase());
    const matchType = typeFilter === "all" || e.entity_type === typeFilter;
    return matchSearch && matchType;
  });

  return (
    <div className="space-y-6">
      {/* Search + Filter bar */}
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search entities…"
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="w-44"
        >
          <option value="all">All types</option>
          {ENTITY_TYPES.map((t) => (
            <option key={t} value={t} className="capitalize">
              {t.charAt(0).toUpperCase() + t.slice(1)}
            </option>
          ))}
        </Select>
        <Button onClick={() => setShowCreateDialog(true)}>
          <Plus className="h-4 w-4 mr-1.5" />
          New Entity
        </Button>
      </div>

      {/* Entity grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-36 rounded-lg border bg-card animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          {entities.length === 0 ? (
            <p>No entities yet. Create your first one.</p>
          ) : (
            <p>No entities match your filters.</p>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((entity) => (
            <EntityCard key={entity.id} entity={entity} onClaimCreated={() => {}} />
          ))}
        </div>
      )}

      <CreateEntityDialog
        open={showCreateDialog}
        onClose={() => setShowCreateDialog(false)}
        onCreated={() => void loadEntities()}
      />
    </div>
  );
}
