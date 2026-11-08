import React, { useState } from 'react';
import { LayoutDashboard, Disc, Settings, Box, LogOut, Calculator, PanelLeft, ListTodo } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { cn } from '@/lib/utils';
import AppIcon from './AppIcon';
import ThemeToggle from './ThemeToggle';
import { SignOutConfirmation } from './ConfirmationModal';

interface LayoutProps {
    children: React.ReactNode;
    activeTab: string;
    onTabChange: (tab: string) => void;
}

const navItems = [
    { id: 'portfolio', label: 'Portfolio', icon: LayoutDashboard },
    { id: 'creations', label: 'Creations', icon: Box },
    { id: 'to-print', label: 'To Print', icon: ListTodo },
    { id: 'inventory', label: 'Inventory', icon: Disc },
    { id: 'estimator', label: 'Estimator', icon: Calculator },
];

const settingsItem = { id: 'settings', label: 'Settings', icon: Settings };

interface SidebarRowProps {
    icon: React.ElementType;
    label: string;
    active?: boolean;
    expanded: boolean;
    danger?: boolean;
    onClick: () => void;
}

const SidebarRow: React.FC<SidebarRowProps> = ({ icon: Icon, label, active, expanded, danger, onClick }) => (
    <button
        onClick={onClick}
        title={expanded ? undefined : label}
        aria-current={active ? 'page' : undefined}
        className={cn(
            'w-full h-9 flex items-center gap-2.5 rounded-lg text-sm font-medium',
            expanded ? 'px-2.5' : 'justify-center',
            active
                ? 'bg-fill-strong text-foreground'
                : danger
                    ? 'text-muted-foreground hover:bg-destructive/10 hover:text-destructive'
                    : 'text-muted-foreground hover:bg-fill hover:text-foreground',
        )}
    >
        <Icon size={18} strokeWidth={active ? 2.25 : 1.75} className={cn('shrink-0', active && 'text-primary')} />
        {expanded && <span className="truncate">{label}</span>}
    </button>
);

const Layout: React.FC<LayoutProps> = ({ children, activeTab, onTabChange }) => {
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);
    const [isSignOutOpen, setIsSignOutOpen] = useState(false);
    const { logout } = useAuth();

    return (
        <div className="flex flex-col md:flex-row h-dvh bg-background overflow-hidden">
            {/* Sidebar, on wide screens */}
            <aside
                className={cn(
                    'hidden md:flex flex-col shrink-0 material-thick border-r border-border z-30',
                    'transition-[width] duration-300 ease-spring',
                    isSidebarOpen ? 'w-60' : 'w-[68px]',
                )}
            >
                <div className={cn('flex items-center h-14 px-3', isSidebarOpen ? 'justify-between' : 'justify-center')}>
                    {isSidebarOpen && (
                        <div className="flex items-center gap-2.5 pl-1">
                            <AppIcon size={26} />
                            <span className="text-[15px] font-semibold">Epoch</span>
                        </div>
                    )}
                    <button
                        onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                        className="p-1.5 rounded-md text-muted-foreground hover:bg-fill hover:text-foreground"
                        aria-label={isSidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
                        title={isSidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
                    >
                        <PanelLeft size={18} strokeWidth={1.75} />
                    </button>
                </div>

                <nav className="flex-1 px-3 pt-2 space-y-0.5">
                    {navItems.map(item => (
                        <SidebarRow
                            key={item.id}
                            icon={item.icon}
                            label={item.label}
                            active={activeTab === item.id}
                            expanded={isSidebarOpen}
                            onClick={() => onTabChange(item.id)}
                        />
                    ))}
                </nav>

                <div className="px-3 py-3 space-y-0.5 border-t border-border">
                    {isSidebarOpen
                        ? <ThemeToggle className="w-full mb-2 [&>button]:flex-1" />
                        : <ThemeToggle compact />}
                    <SidebarRow
                        icon={settingsItem.icon}
                        label={settingsItem.label}
                        active={activeTab === settingsItem.id}
                        expanded={isSidebarOpen}
                        onClick={() => onTabChange(settingsItem.id)}
                    />
                    <SidebarRow icon={LogOut} label="Sign Out" expanded={isSidebarOpen} danger onClick={() => setIsSignOutOpen(true)} />
                </div>
            </aside>

            <SignOutConfirmation isOpen={isSignOutOpen} onClose={() => setIsSignOutOpen(false)} onConfirm={logout} />

            {/* Main Content */}
            <main className="flex-1 min-h-0 overflow-y-auto">
                <div className="px-5 py-8 md:px-10 md:py-10 max-w-7xl mx-auto">
                    {children}
                </div>
            </main>

            {/* Tab bar, on narrow screens */}
            <nav className="md:hidden shrink-0 material border-t border-border flex justify-around px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
                {[...navItems, settingsItem].map(item => {
                    const active = activeTab === item.id;
                    return (
                        <button
                            key={item.id}
                            onClick={() => onTabChange(item.id)}
                            aria-current={active ? 'page' : undefined}
                            className={cn(
                                'flex flex-col items-center gap-0.5 min-w-14 py-1 text-[10px] font-medium',
                                active ? 'text-primary' : 'text-subtle',
                            )}
                        >
                            <item.icon size={22} strokeWidth={active ? 2.25 : 1.75} />
                            {item.label}
                        </button>
                    );
                })}
            </nav>
        </div>
    );
};

export default Layout;
