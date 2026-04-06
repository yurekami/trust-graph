import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { api } from "@/lib/api";
import { cn, timeAgo } from "@/lib/utils";

interface Researcher {
  id: string;
  name: string;
}

interface FeedEvent {
  _id: string;
  event_type: string;
  timestamp?: string;
  entity_id?: string;
  claim_id?: string;
  relevance_score?: number;
  reason?: string;
  [key: string]: unknown;
}

const EVENT_TYPES = [
  { value: "entity_added", label: "Entity Added", color: "bg-blue-500/20 text-blue-700 dark:text-blue-300" },
  { value: "claim_added", label: "Claim Added", color: "bg-green-500/20 text-green-700 dark:text-green-300" },
  { value: "trust_signal_added", label: "Trust Signal", color: "bg-amber-500/20 text-amber-700 dark:text-amber-300" },
  { value: "claim_status_changed", label: "Status Changed", color: "bg-purple-500/20 text-purple-700 dark:text-purple-300" },
];

function eventBadgeClass(eventType: string): string {
  return EVENT_TYPES.find((t) => t.value === eventType)?.color ?? "bg-secondary text-secondary-foreground";
}

function eventLabel(eventType: string): string {
  return EVENT_TYPES.find((t) => t.value === eventType)?.label ?? eventType;
}

function isRecommendationEvent(event: FeedEvent): boolean {
  return event.event_type === "recommendation" || typeof event.relevance_score === "number";
}

function EventCard({ event }: { event: FeedEvent }) {
  const isRec = isRecommendationEvent(event);
  const score = typeof event.relevance_score === "number" ? Math.round(event.relevance_score * 100) : null;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
    >
      <Card
        className={cn(
          "transition-colors",
          isRec && "border-primary bg-primary/5 shadow-sm"
        )}
      >
        <CardHeader className={cn("pb-2", isRec ? "p-4" : "p-3")}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge className={cn("text-xs border-0", eventBadgeClass(event.event_type))}>
                {eventLabel(event.event_type)}
              </Badge>
              {event.entity_id && (
                <span className="text-xs text-muted-foreground font-mono truncate max-w-[160px]">
                  {String(event.entity_id)}
                </span>
              )}
              {event.claim_id && (
                <span className="text-xs text-muted-foreground font-mono truncate max-w-[160px]">
                  claim: {String(event.claim_id)}
                </span>
              )}
            </div>
            {event.timestamp && (
              <span className="text-xs text-muted-foreground shrink-0">{timeAgo(String(event.timestamp))}</span>
            )}
          </div>

          {isRec && score !== null && (
            <div className="mt-2 space-y-1.5">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Relevance</span>
                <span className="font-mono">{score}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                <motion.div
                  className="h-full rounded-full bg-primary"
                  initial={{ width: 0 }}
                  animate={{ width: `${score}%` }}
                  transition={{ duration: 0.5, ease: "easeOut" }}
                />
              </div>
            </div>
          )}

          {isRec && event.reason && (
            <p className="text-xs text-muted-foreground italic mt-1">{String(event.reason)}</p>
          )}
        </CardHeader>
      </Card>
    </motion.div>
  );
}

let _eventCounter = 0;
function makeId(): string {
  return `evt-${Date.now()}-${++_eventCounter}`;
}

export default function Feed() {
  const [researchers, setResearchers] = useState<Researcher[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [connected, setConnected] = useState(false);
  const [ws, setWs] = useState<WebSocket | null>(null);
  const [events, setEvents] = useState<FeedEvent[]>([]);
  const [eventsCount, setEventsCount] = useState(0);
  const [recsCount, setRecsCount] = useState(0);

  // Inject panel
  const [injectOpen, setInjectOpen] = useState(false);
  const [injectType, setInjectType] = useState("entity_added");
  const [injectEntityId, setInjectEntityId] = useState("");
  const [injectClaimId, setInjectClaimId] = useState("");
  const [injectLoading, setInjectLoading] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    api.listResearchers().then((data) => setResearchers(data as Researcher[])).catch(() => {});
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      wsRef.current?.close();
    };
  }, []);

  function connect(researcherId: string) {
    if (wsRef.current) {
      wsRef.current.close();
    }
    const socket = api.connectStream(researcherId, (msg) => {
      const event = msg as FeedEvent;
      const tagged = { ...event, _id: makeId() };
      setEvents((prev) => [tagged, ...prev].slice(0, 100));
      setEventsCount((n) => n + 1);
      if (isRecommendationEvent(tagged)) setRecsCount((n) => n + 1);
    });
    socket.onopen = () => setConnected(true);
    socket.onclose = () => setConnected(false);
    wsRef.current = socket;
    setWs(socket);
  }

  function disconnect() {
    wsRef.current?.close();
    wsRef.current = null;
    setWs(null);
    setConnected(false);
  }

  async function handleInject() {
    if (!injectEntityId.trim()) return;
    setInjectLoading(true);
    try {
      await api.injectEvent({
        event_type: injectType,
        entity_id: injectEntityId.trim() || undefined,
        claim_id: injectClaimId.trim() || undefined,
      });
    } catch {
      // silent — event may still be injected
    } finally {
      setInjectLoading(false);
    }
  }

  const canConnect = selectedId !== "" && !connected;

  return (
    <div className="space-y-4">
      {/* Connection bar */}
      <div className="sticky top-[3.5rem] z-40 bg-background/95 backdrop-blur border rounded-lg p-3 flex flex-wrap items-center gap-3">
        <Select
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
          className="w-52 h-9 text-sm"
          disabled={connected}
        >
          <option value="">Select researcher…</option>
          {researchers.map((r) => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </Select>

        {connected ? (
          <Button size="sm" variant="destructive" onClick={disconnect}>
            Disconnect
          </Button>
        ) : (
          <Button size="sm" onClick={() => connect(selectedId)} disabled={!canConnect}>
            Connect
          </Button>
        )}

        {/* Status dot */}
        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              "h-2.5 w-2.5 rounded-full",
              connected ? "bg-green-500 animate-pulse" : "bg-destructive"
            )}
          />
          <span className="text-xs text-muted-foreground">{connected ? "Connected" : "Disconnected"}</span>
        </div>

        <div className="flex items-center gap-3 ml-auto text-xs text-muted-foreground">
          <span>Events: <strong className="text-foreground">{eventsCount}</strong></span>
          <span>Recs: <strong className="text-foreground">{recsCount}</strong></span>
        </div>
      </div>

      {/* Live feed */}
      <div className="space-y-2 min-h-[200px]">
        {events.length === 0 ? (
          <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
            {connected ? "Waiting for events…" : "Connect to a researcher stream to see live events."}
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {events.map((event) => (
              <EventCard key={event._id} event={event} />
            ))}
          </AnimatePresence>
        )}
      </div>

      {/* Inject panel */}
      <div className="border rounded-lg overflow-hidden">
        <button
          className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-medium bg-muted/40 hover:bg-muted/60 transition-colors"
          onClick={() => setInjectOpen((v) => !v)}
        >
          <span>Inject Test Event</span>
          {injectOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        <AnimatePresence>
          {injectOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="inject-type">Event Type</Label>
                    <Select
                      id="inject-type"
                      value={injectType}
                      onChange={(e) => setInjectType(e.target.value)}
                    >
                      {EVENT_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>{t.label}</option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="inject-entity">Entity ID *</Label>
                    <Input
                      id="inject-entity"
                      placeholder="entity-uuid"
                      value={injectEntityId}
                      onChange={(e) => setInjectEntityId(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="inject-claim">Claim ID (optional)</Label>
                    <Input
                      id="inject-claim"
                      placeholder="claim-uuid"
                      value={injectClaimId}
                      onChange={(e) => setInjectClaimId(e.target.value)}
                    />
                  </div>
                </div>
                <Button
                  size="sm"
                  onClick={() => void handleInject()}
                  disabled={injectLoading || !injectEntityId.trim()}
                >
                  {injectLoading ? "Injecting…" : "Inject"}
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Suppress unused ws warning — ws is used for tracking state */}
      {ws === null && null}
    </div>
  );
}
