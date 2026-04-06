import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Boxes, FileText, ShieldCheck, Radio, CheckCircle2, XCircle, ArrowRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/utils";

interface Entity {
  id: string;
  name: string;
  entity_type: string;
  created_at: string;
}

interface Claim {
  id: string;
  statement: string;
  status: string;
  created_at: string;
}

interface StreamStatus {
  connected_clients: number;
}

interface LeanStatus {
  available: boolean;
}

interface ApiStatus {
  status: string;
}

const statusVariant = (s: string): "verified" | "proposed" | "contested" | "refuted" | "secondary" => {
  if (s === "verified") return "verified";
  if (s === "proposed") return "proposed";
  if (s === "contested") return "contested";
  if (s === "refuted") return "refuted";
  return "secondary";
};

const cardEntrance = {
  hidden: { opacity: 0, y: 20 },
  visible: (i: number) => ({ opacity: 1, y: 0, transition: { delay: i * 0.08, duration: 0.35 } }),
};

export default function Dashboard() {
  const [entities, setEntities] = useState<Entity[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [streamClients, setStreamClients] = useState<number | null>(null);
  const [leanOk, setLeanOk] = useState<boolean | null>(null);
  const [apiOk, setApiOk] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [ents, cls, stream, lean, status] = await Promise.allSettled([
          api.listEntities() as Promise<Entity[]>,
          api.listClaims() as Promise<Claim[]>,
          api.streamStatus() as Promise<StreamStatus>,
          api.leanStatus() as Promise<LeanStatus>,
          api.status() as Promise<ApiStatus>,
        ]);
        if (cancelled) return;
        if (ents.status === "fulfilled") setEntities(ents.value);
        if (cls.status === "fulfilled") setClaims(cls.value);
        if (stream.status === "fulfilled") setStreamClients(stream.value.connected_clients);
        setLeanOk(lean.status === "fulfilled" && lean.value.available);
        setApiOk(status.status === "fulfilled" && status.value.status === "ok");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, []);

  const verifiedCount = claims.filter((c) => c.status === "verified").length;
  const recentEntities = [...entities].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);
  const recentClaims = [...claims].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);

  const stats = [
    { label: "Total Entities", value: entities.length, icon: Boxes, gradient: "from-primary/10 to-primary/5" },
    { label: "Total Claims", value: claims.length, icon: FileText, gradient: "from-contested/10 to-contested/5" },
    { label: "Verified Claims", value: verifiedCount, icon: ShieldCheck, gradient: "from-verified/10 to-verified/5" },
    { label: "Stream Clients", value: streamClients ?? "—", icon: Radio, gradient: "from-secondary/40 to-secondary/20" },
  ];

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-lg border bg-card animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="h-64 rounded-lg border bg-card animate-pulse" />
          <div className="h-64 rounded-lg border bg-card animate-pulse" />
        </div>
      </div>
    );
  }

  if (entities.length === 0 && claims.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-6 text-center">
        <ShieldCheck className="h-16 w-16 text-primary/40" />
        <div>
          <h2 className="text-2xl font-bold mb-2">Welcome to Scientific Trust Graph</h2>
          <p className="text-muted-foreground max-w-md">
            No entities or claims yet. Start by adding your first scientific entity or blueprint.
          </p>
        </div>
        <div className="flex gap-3">
          <Link to="/entities"><Button>Add Entity</Button></Link>
          <Link to="/blueprints"><Button variant="outline">Submit Blueprint</Button></Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Stats row */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((s, i) => (
          <motion.div key={s.label} custom={i} initial="hidden" animate="visible" variants={cardEntrance}>
            <Card className={`bg-gradient-to-br ${s.gradient} border-primary/10`}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm font-medium text-muted-foreground">{s.label}</CardTitle>
                  <s.icon className="h-4 w-4 text-muted-foreground" />
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-bold">{s.value}</p>
              </CardContent>
            </Card>
          </motion.div>
        ))}
      </div>

      {/* Recent Activity */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Recent Entities */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Recent Entities</CardTitle>
              <Link to="/entities" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                View all <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {recentEntities.length === 0 ? (
              <p className="text-sm text-muted-foreground">No entities yet.</p>
            ) : (
              recentEntities.map((e) => (
                <div key={e.id} className="flex items-center justify-between py-1.5 border-b last:border-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <Badge variant="secondary" className="shrink-0 capitalize text-xs">
                      {e.entity_type}
                    </Badge>
                    <span className="text-sm font-medium truncate">{e.name}</span>
                  </div>
                  <span className="text-xs text-muted-foreground shrink-0 ml-2">{timeAgo(e.created_at)}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Recent Claims */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Recent Claims</CardTitle>
              <Link to="/entities" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                View all <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {recentClaims.length === 0 ? (
              <p className="text-sm text-muted-foreground">No claims yet.</p>
            ) : (
              recentClaims.map((c) => (
                <div key={c.id} className="py-1.5 border-b last:border-0">
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <Badge variant={statusVariant(c.status)} className="shrink-0 capitalize text-xs">
                      {c.status}
                    </Badge>
                    <span className="text-xs text-muted-foreground">{timeAgo(c.created_at)}</span>
                  </div>
                  <p className="text-sm text-foreground/80 truncate">
                    {c.statement.length > 80 ? c.statement.slice(0, 80) + "…" : c.statement}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* System Status */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">System Status</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-6 mb-4">
            <div className="flex items-center gap-2">
              {leanOk ? (
                <CheckCircle2 className="h-4 w-4 text-verified" />
              ) : (
                <XCircle className="h-4 w-4 text-destructive" />
              )}
              <span className="text-sm">Lean 4</span>
              <span className={`text-xs font-medium ${leanOk ? "text-verified" : "text-destructive"}`}>
                {leanOk === null ? "checking…" : leanOk ? "Available" : "Unavailable"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {apiOk ? (
                <CheckCircle2 className="h-4 w-4 text-verified" />
              ) : (
                <XCircle className="h-4 w-4 text-destructive" />
              )}
              <span className="text-sm">API</span>
              <span className={`text-xs font-medium ${apiOk ? "text-verified" : "text-destructive"}`}>
                {apiOk === null ? "checking…" : apiOk ? "Online" : "Offline"}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/entities"><Button size="sm" variant="outline">Explore Entities</Button></Link>
            <Link to="/trust"><Button size="sm" variant="outline">Trust Cloud</Button></Link>
            <Link to="/blueprints"><Button size="sm" variant="outline">Blueprints</Button></Link>
            <Link to="/feed"><Button size="sm" variant="outline">Live Feed</Button></Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
