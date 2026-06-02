import { useState } from 'react';
import Layout from './components/Layout';

import Inventory from './pages/Inventory';
import Creations from './pages/Creations';
import Portfolio from './pages/Portfolio';
import SettingsPage from './pages/Settings';

function App() {
  const [activeTab, setActiveTab] = useState('portfolio');

  const renderContent = () => {
    switch (activeTab) {
      case 'portfolio': return <Portfolio />;
      case 'creations': return <Creations />;
      case 'inventory': return <Inventory />;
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
