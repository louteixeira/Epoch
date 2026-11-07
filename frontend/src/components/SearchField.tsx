import React from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SearchFieldProps {
    value: string;
    onChange: (value: string) => void;
    // What is searched, for screen readers: 'Search spools'
    label: string;
    className?: string;
}

// A filled search field with a magnifying glass, as in a toolbar
const SearchField: React.FC<SearchFieldProps> = ({ value, onChange, label, className }) => (
    <div className={cn('relative', className)}>
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-subtle pointer-events-none" size={16} />
        <input
            type="search"
            value={value}
            onChange={e => onChange(e.target.value)}
            placeholder="Search"
            aria-label={label}
            className="w-full h-9 pl-8 pr-3 bg-fill rounded-lg text-sm text-foreground placeholder:text-subtle focus:outline-none focus:bg-card focus:ring-3 focus:ring-ring/25"
        />
    </div>
);

export default SearchField;
