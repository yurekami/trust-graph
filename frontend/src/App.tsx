import { Routes, Route, NavLink, Navigate } from "react-router-dom";
import { lazy, Suspense } from "react";
import {
  LayoutDashboard,
  Boxes,
  ShieldCheck,
  FileCode2,
  Search,
  Users,
  Radio,
} from "lucide-react";

const Dashboard = lazy(() => import("@/pages/Dashboard"));
const Entities = lazy(() => import("@/pages/Entities"));
const Trust = lazy(() => import("@/pages/Trust"));
const Blueprints = lazy(() => import("@/pages/Blueprints"));
const SearchPage = lazy(() => import("@/pages/Search"));
const Researchers = lazy(() => import("@/pages/Researchers"));
const Feed = lazy(() => import("@/pages/Feed"));

const nav = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/entities", label: "Entities", icon: Boxes },
  { to: "/trust", label: "Trust", icon: ShieldCheck },
  { to: "/blueprints", label: "Blueprints", icon: FileCode2 },
  { to: "/search", label: "Search", icon: Search },
  { to: "/researchers", label: "Researchers", icon: Users },
  { to: "/feed", label: "Live Feed", icon: Radio },
];

function Loading() {
  return (
    <div className="flex items-center justify-center h-64">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
    </div>
  );
}

export default function App() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b sticky top-0 z-50 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="max-w-7xl mx-auto px-4 flex h-14 items-center">
          <div className="flex items-center gap-2 mr-8">
            <ShieldCheck className="h-6 w-6 text-primary" />
            <span className="font-bold text-lg">Trust Graph</span>
          </div>
          <nav className="flex items-center gap-1 overflow-x-auto">
            {nav.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm transition-colors ${
                    isActive
                      ? "bg-primary/10 text-primary font-medium"
                      : "text-muted-foreground hover:text-foreground hover:bg-accent"
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                <span className="hidden sm:inline">{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6">
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/entities" element={<Entities />} />
            <Route path="/trust" element={<Trust />} />
            <Route path="/blueprints" element={<Blueprints />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/researchers" element={<Researchers />} />
            <Route path="/feed" element={<Feed />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </Suspense>
      </main>

      <footer className="border-t mt-12 py-4 text-center text-sm text-muted-foreground">
        Scientific Trust Graph v0.1.0
      </footer>
    </div>
  );
}
