import { useState } from 'react';
import Layout from './components/Layout';
import { useAuth } from './context/AuthContext';
import AuthPage from './pages/AuthPage';

import Inventory from './pages/Inventory';
import Creations from './pages/Creations';
import Portfolio from './pages/Portfolio';
import SettingsPage from './pages/Settings';
import Estimator from './pages/Estimator';
import { Loader2 } from 'lucide-react';

function App() {
  const [activeTab, setActiveTab] = useState('portfolio');
  const { isAuthenticated, isLoading } = useAuth();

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
      case 'creations': return <Creations />;
      case 'inventory': return <Inventory />;
      case 'estimator': return <Estimator />;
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
