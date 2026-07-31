import { useEffect, useState } from 'react';
import {
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useNavigate,
} from 'react-router-dom';
import { api, ApiError } from './api';
import CommandPalette from './CommandPalette';
import { Loading, Logo } from './components';
import Access from './pages/Access';
import ConfigView from './pages/ConfigView';
import CustomResources from './pages/CustomResources';
import Dashboard from './pages/Dashboard';
import EnvironmentView from './pages/EnvironmentView';
import Events from './pages/Events';
import Helm from './pages/Helm';
import Login from './pages/Login';
import Namespaces from './pages/Namespaces';
import Network from './pages/Network';
import NodeDetail from './pages/NodeDetail';
import Nodes from './pages/Nodes';
import PodDetailView from './pages/PodDetail';
import Policies from './pages/Policies';
import Storage from './pages/Storage';
import WorkloadDetail from './pages/WorkloadDetail';
import Workloads from './pages/Workloads';
import type { SessionInfo } from './types';

export default function App() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .me()
      .then(setSession)
      .catch(() => setSession(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Loading what="Checking session" />;
  if (!session || !session.user) return <Login onConnected={setSession} />;

  return (
    <div className="app-shell">
      <Header session={session} onSignOut={() => setSession(null)} />
      <main className="app-main">
        <div className="container">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/env/:envId" element={<EnvironmentView />} />
            <Route path="/env/:envId/workloads" element={<Workloads />} />
            <Route
              path="/env/:envId/workloads/:kind/:namespace/:name"
              element={<WorkloadDetail />}
            />
            <Route path="/env/:envId/network" element={<Network />} />
            <Route path="/env/:envId/storage" element={<Storage />} />
            <Route path="/env/:envId/nodes" element={<Nodes />} />
            <Route path="/env/:envId/nodes/:name" element={<NodeDetail />} />
            <Route path="/env/:envId/namespaces" element={<Namespaces />} />
            <Route path="/env/:envId/policies" element={<Policies />} />
            <Route path="/env/:envId/crds" element={<CustomResources />} />
            <Route path="/env/:envId/helm" element={<Helm />} />
            <Route path="/env/:envId/access" element={<Access />} />
            <Route path="/env/:envId/events" element={<Events />} />
            <Route path="/env/:envId/config" element={<ConfigView />} />
            <Route path="/env/:envId/pods/:namespace/:name" element={<PodDetailView />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </main>
      <Footer />
      <CommandPalette />
    </div>
  );
}

function Header({ session, onSignOut }: { session: SessionInfo; onSignOut: () => void }) {
  const navigate = useNavigate();
  async function signOut() {
    await api.logout();
    onSignOut();
    navigate('/');
  }
  return (
    <header className="app-header">
      <Link to="/" className="brand">
        <Logo size={22} />
        <div className="brand-name">
          POD READER <span className="brand-sub">· Environment Console</span>
        </div>
      </Link>
      <nav className="nav">
        <NavLink to="/" end>
          Environments
        </NavLink>
      </nav>
      <div className="spacer" />
      <button
        className="kbd-hint"
        title="Quick jump"
        onClick={() =>
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))
        }
      >
        ⌘K
      </button>
      <div className="aws-chip">
        <span className="aws-dot fn-blink" />
        <span className="muted">AWS ·</span>
        <span className="mono">{session.accountId || 'account'}</span>
        <span className="muted">· {session.user.role}</span>
        <span className="muted">· expires</span>
        <span className="mono">{new Date(session.expiresAt).toLocaleTimeString()}</span>
      </div>
      <div className="signout" onClick={signOut}>
        Sign out
      </div>
    </header>
  );
}

function Footer() {
  const [clock, setClock] = useState(() => new Date().toISOString().slice(11, 19));
  useEffect(() => {
    const t = setInterval(() => setClock(new Date().toISOString().slice(11, 19)), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <footer className="app-footer">
      <span>Pod Reader</span>
      <span>|</span>
      <span>© C. R v 1.0.0</span>
      <span>|</span>
      <span>read-only console</span>
      <span className="spacer" />
      <span>UTC {clock}</span>
    </footer>
  );
}

export function useApiError(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Unexpected error';
}
