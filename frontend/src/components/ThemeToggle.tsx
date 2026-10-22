import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import SegmentedControl from './SegmentedControl';
import { useAppearance } from '../hooks/useAppearance';
import type { Appearance } from '../hooks/useAppearance';

const choices: { value: Appearance; title: string; icon: React.ElementType }[] = [
    { value: 'system', title: 'Automatic (match system)', icon: Monitor },
    { value: 'light', title: 'Light', icon: Sun },
    { value: 'dark', title: 'Dark', icon: Moon },
];

interface ThemeToggleProps {
    // A single button that steps through the choices, for the collapsed sidebar
    compact?: boolean;
    className?: string;
}

// Light, dark, or whatever the system is set to; saved for this browser
const ThemeToggle: React.FC<ThemeToggleProps> = ({ compact, className }) => {
    const [appearance, setAppearance] = useAppearance();

    if (compact) {
        const index = choices.findIndex(choice => choice.value === appearance);
        const current = choices[index];
        const next = choices[(index + 1) % choices.length];
        return (
            <button
                onClick={() => setAppearance(next.value)}
                title={`Theme: ${current.title}. Switch to ${next.title}`}
                aria-label={`Theme: ${current.title}. Switch to ${next.title}`}
                className={`w-full h-9 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-fill hover:text-foreground ${className ?? ''}`}
            >
                <current.icon size={18} strokeWidth={1.75} />
            </button>
        );
    }

    return (
        <SegmentedControl
            segments={choices.map(({ value, title, icon: Icon }) => ({
                value,
                title,
                label: <Icon size={15} className="block mx-auto" />,
            }))}
            value={appearance}
            onChange={setAppearance}
            className={className}
        />
    );
};

export default ThemeToggle;
