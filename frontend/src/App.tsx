import { useEffect, useState } from 'react';
import Layout from './components/Layout';
import { useAuth } from './context/AuthContext';
import AuthPage from './pages/AuthPage';

import Inventory from './pages/Inventory';
import Creations from './pages/Creations';
import Portfolio from './pages/Portfolio';
import SettingsPage from './pages/Settings';
import ToPrint from './pages/ToPrint';
import LivePrinter from './pages/LivePrinter';
import { Loader2 } from 'lucide-react';
import { NEEDS_SPOOL_VIEW, readLink } from './lib/links';

// Once followed, a link is cleared from the address, so following the same one again still works
const clearLink = () => window.history.replaceState(null, '', window.location.pathname + window.location.search);

function App() {
  const [initialLink] = useState(() => readLink(window.location.hash));
  const [activeTab, setActiveTab] = useState(initialLink?.tab ?? 'portfolio');
  // What a link asked the page to show; n remounts the page so it reloads and shows it
  const [linked, setLinked] = useState({ arg: initialLink?.arg ?? null, n: 0 });
  const { isAuthenticated, isLoading } = useAuth();

  useEffect(() => {
    clearLink();
    const follow = () => {
      const link = readLink(window.location.hash);
      if (!link) return;
      clearLink();
      setActiveTab(link.tab);
      setLinked(prev => ({ arg: link.arg, n: prev.n + 1 }));
    };
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);

  if (isLoading) {
    return (
        <div className="min-h-screen flex items-center justify-center bg-background">
            <Loader2 className="animate-spin text-subtle w-8 h-8" />
        </div>
    );
  }

  if (!isAuthenticated) {
      return <AuthPage />;
  }

  const renderContent = () => {
    switch (activeTab) {
      case 'portfolio': return <Portfolio />;
      case 'creations': return <Creations key={linked.n} needsSpoolOnly={linked.arg === NEEDS_SPOOL_VIEW} />;
      case 'to-print': return <ToPrint key={linked.n} openId={Number(linked.arg) || null} />;
      case 'inventory': return <Inventory />;
      case 'live': return <LivePrinter key={linked.n} printerId={Number(linked.arg) || null} />;
      case 'settings': return <SettingsPage />;
      default: return <Portfolio />;
    }
  };

  return (
    <Layout activeTab={activeTab} onTabChange={setActiveTab}>
      {renderContent()}
    </Layout>
  );
}

export default App;
