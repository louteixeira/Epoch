import React from 'react';
import { Plus } from 'lucide-react';

// The last cell of a grid, for adding another item to it
const AddTile: React.FC<{ label: string; onClick: () => void }> = ({ label, onClick }) => (
    <button
        onClick={onClick}
        className="flex flex-col items-center justify-center p-4 rounded-2xl border-2 border-dashed border-border hover:border-primary/40 hover:bg-primary/5 h-full min-h-[160px]"
    >
        <div className="w-11 h-11 rounded-full bg-primary/10 flex items-center justify-center mb-3">
            <Plus className="text-primary" size={22} />
        </div>
        <span className="text-sm font-medium text-primary">{label}</span>
    </button>
);

export default AddTile;
