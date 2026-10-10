import React, { useState } from 'react';
import { LayoutDashboard, Disc, Menu, X, Settings, Box, LogOut, Calculator } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface LayoutProps {
    children: React.ReactNode;
    activeTab: string;
    onTabChange: (tab: string) => void;
}

const Layout: React.FC<LayoutProps> = ({ children, activeTab, onTabChange }) => {
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);
    const { logout } = useAuth();

    const navItems = [
        { id: 'portfolio', label: 'Portfolio', icon: LayoutDashboard },
        { id: 'creations', label: 'Creations', icon: Box },
        { id: 'inventory', label: 'Inventory', icon: Disc },
        { id: 'estimator', label: 'Estimator', icon: Calculator },
    ];

    return (
        <div className="flex h-screen bg-gray-50 overflow-hidden font-sans">
            {/* Sidebar */}
            <aside
                className={`
          flex flex-col bg-white border-r border-gray-200
          transition-all duration-300 ease-in-out z-50
          ${isSidebarOpen ? 'w-64' : 'w-20'}
        `}
            >
                <div className="flex items-center justify-between p-6">
                    {isSidebarOpen ? (
                        <h1 className="text-xl font-bold tracking-tight text-slate-900">
                            EPOCH
                        </h1>
                    ) : (
                        <div className="w-8 h-8 rounded-lg bg-slate-900 mx-auto" />
                    )}
                    <button
                        onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                        className="p-1.5 rounded-md hover:bg-gray-100 text-gray-500 transition-colors"
                    >
                        {isSidebarOpen ? <X size={18} /> : <Menu size={18} />}
                    </button>
                </div>

                <nav className="flex-1 py-6 px-3 space-y-1">
                    {navItems.map((item) => (
                        <button
                            key={item.id}
                            onClick={() => onTabChange(item.id)}
                            className={`
                w-full flex items-center p-3 rounded-lg transition-all duration-200 group
                ${activeTab === item.id
                                    ? 'bg-slate-900 text-white shadow-md'
                                    : 'text-gray-500 hover:bg-gray-50 hover:text-slate-900'}
              `}
                        >
                            <item.icon size={20} strokeWidth={activeTab === item.id ? 2.5 : 2} />

                            <span
                                className={`
                  ml-3 font-medium whitespace-nowrap overflow-hidden transition-all duration-300 text-sm
                  ${isSidebarOpen ? 'opacity-100 w-auto' : 'opacity-0 w-0'}
                `}
                            >
                                {item.label}
                            </span>
                        </button>
                    ))}
                </nav>

                <div className="p-4 border-t border-gray-100 flex flex-col space-y-2">
                    <button
                        onClick={() => onTabChange('settings')}
                        className={`w-full flex items-center justify-center p-3 rounded-lg transition-colors cursor-pointer
                            ${activeTab === 'settings'
                                ? 'bg-slate-900 text-white shadow-md'
                                : 'text-gray-400 hover:text-slate-900 hover:bg-gray-50'
                            }
                        `}
                        title="Settings & Printers"
                    >
                        <Settings size={20} />
                    </button>
                    <button
                        onClick={() => logout()}
                        className="w-full flex items-center justify-center p-3 rounded-lg transition-colors cursor-pointer text-gray-400 hover:text-red-600 hover:bg-red-50"
                        title="Logout"
                    >
                        <LogOut size={20} />
                    </button>
                </div>
            </aside>

            {/* Main Content */}
            <main className="flex-1 overflow-y-auto">
                <div className="p-8 max-w-7xl mx-auto">
                    {children}
                </div>
            </main>
        </div>
    );
};

export default Layout;
