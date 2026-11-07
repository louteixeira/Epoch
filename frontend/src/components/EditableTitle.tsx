import React, { useState } from 'react';
import { Pencil } from 'lucide-react';

interface EditableTitleProps {
    title: string;
    // What is being named, for screen readers: 'Print name'
    label: string;
    // Only called with a new, non-empty name; throws when the rename failed
    onRename: (name: string) => Promise<void>;
}

// A sheet's title with a pencil beside it; Return saves, Escape cancels
const EditableTitle: React.FC<EditableTitleProps> = ({ title, label, onRename }) => {
    const [editing, setEditing] = useState(false);
    const [error, setError] = useState('');

    const save = async (name: string) => {
        setEditing(false);
        setError('');
        const newName = name.trim();
        if (!newName || newName === title) return;
        try {
            await onRename(newName);
        } catch (err) {
            console.error(`Failed to rename: ${label}`, err);
            setError("Couldn't rename it. Try again.");
        }
    };

    return (
        <>
            {editing ? (
                <input
                    autoFocus
                    defaultValue={title}
                    onBlur={(e) => save(e.currentTarget.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                        if (e.key === 'Escape') {
                            // Cancels the rename only, not the whole dialog
                            e.stopPropagation();
                            e.currentTarget.value = title;
                            e.currentTarget.blur();
                        }
                    }}
                    aria-label={label}
                    className="w-full text-2xl font-bold leading-tight bg-transparent border-b-2 border-primary outline-none"
                />
            ) : (
                <h2 className="text-2xl font-bold leading-tight">
                    {title}
                    <button
                        type="button"
                        onClick={() => setEditing(true)}
                        className="ml-1.5 p-1.5 align-middle text-subtle hover:text-primary hover:bg-fill rounded-lg"
                        title="Rename"
                        aria-label="Rename"
                    >
                        <Pencil size={15} />
                    </button>
                </h2>
            )}
            {error && <p className="text-xs font-medium text-destructive mt-1">{error}</p>}
        </>
    );
};

export default EditableTitle;
