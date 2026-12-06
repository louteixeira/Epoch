import React, { useState, useRef } from 'react';
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import SheetHeader from './SheetHeader';
import { api } from '../api/endpoints';
import type { Material } from '../api/endpoints';
import { useMoney } from '@/lib/currency';

interface AddSpoolModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSpoolAdded: () => void;
    materials: Material[];
}

const COLOR_PRESETS = [
    { name: 'Black', hex: '#000000' },
    { name: 'White', hex: '#ffffff' },
    { name: 'Red', hex: '#ef4444' },
    { name: 'Orange', hex: '#f97316' },
    { name: 'Yellow', hex: '#eab308' },
    { name: 'Green', hex: '#22c55e' },
    { name: 'Blue', hex: '#3b82f6' },
    { name: 'Purple', hex: '#a855f7' },
    { name: 'Pink', hex: '#ec4899' },
    { name: 'Grey', hex: '#6b7280' },
];

const getColorHexFromName = (name: string): string | null => {
    const lower = name.toLowerCase().trim();
    const match = COLOR_PRESETS.find(preset => lower.includes(preset.name.toLowerCase()));
    return match ? match.hex : null;
};

const AddSpoolModal: React.FC<AddSpoolModalProps> = ({ isOpen, onClose, onSpoolAdded, materials }) => {
    const { symbol } = useMoney();
    const customColorRef = useRef<HTMLInputElement>(null);
    const [loading, setLoading] = useState(false);
    const [formError, setFormError] = useState('');
    const [formData, setFormData] = useState({
        color_name: '',
        color_hex: '#000000',
        material: '',
        initial_weight_grams: 1000,
        brand: 'Generic',
        price: '',
    });

    // Until one is picked, the first material the server lists
    const material = formData.material || materials[0]?.code || '';

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setFormData(prev => {
            const next = { ...prev, [name]: value };
            if (name === 'color_name') {
                const detectedHex = getColorHexFromName(value);
                // Only auto-update if the user hasn't modified color_hex from default `#000000`
                // or if it was previously auto-detected/empty
                if (detectedHex && (prev.color_hex === '#000000' || getColorHexFromName(prev.color_name) === prev.color_hex)) {
                    next.color_hex = detectedHex;
                }
            }
            return next;
        });
    };

    const handlePresetClick = (preset: { name: string; hex: string }) => {
        setFormData(prev => ({
            ...prev,
            color_hex: preset.hex,
            // Only overwrite color_name if it is currently empty or if it matches a preset name
            color_name: !prev.color_name || COLOR_PRESETS.some(p => p.name === prev.color_name) ? preset.name : prev.color_name
        }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormError('');
        setLoading(true);
        try {
            const payload = {
                ...formData,
                material,
                price: formData.price ? parseFloat(formData.price) : null
            };
            await api.createSpool(payload);
            onSpoolAdded();
            onClose();
            // Reset form
            setFormData({
                color_name: '',
                color_hex: '#000000',
                material: '',
                initial_weight_grams: 1000,
                brand: 'Generic',
                price: '',
            });
        } catch (error) {
            console.error("Failed to add spool", error);
            setFormError("Failed to add spool.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open: boolean) => !open && onClose()}>
            <DialogContent showCloseButton={false} className="w-full max-w-md sm:max-w-md p-0 gap-0">
                <SheetHeader title={<DialogTitle render={<span />}>Add New Spool</DialogTitle>} onClose={onClose} />

                <form onSubmit={handleSubmit} className="px-6 pt-4 pb-6 space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-[13px] font-medium text-muted-foreground mb-1.5">Color Name</label>
                            <input
                                type="text"
                                name="color_name"
                                value={formData.color_name}
                                onChange={handleChange}
                                className="w-full field"
                                placeholder="e.g. Galaxy Black"
                                required
                            />
                        </div>
                        <div>
                            <label className="block text-[13px] font-medium text-muted-foreground mb-1.5">Brand</label>
                            <input
                                type="text"
                                name="brand"
                                value={formData.brand}
                                onChange={handleChange}
                                className="w-full field"
                                placeholder="e.g. Generic, Hatchbox"
                                required
                            />
                        </div>
                    </div>

                    <div>
                        <div className="flex justify-between items-center mb-1.5">
                            <label className="block text-xs font-semibold text-muted-foreground">Color Selection</label>
                            <span className="text-xs font-mono text-muted-foreground tabular-nums">
                                {formData.color_hex}
                            </span>
                        </div>
                        <div className="flex flex-wrap gap-2.5 p-2.5 bg-fill rounded-xl">
                            {COLOR_PRESETS.map((preset) => (
                                <button
                                    key={preset.name}
                                    type="button"
                                    onClick={() => handlePresetClick(preset)}
                                    className={`w-8 h-8 rounded-full border transition-all relative group/preset cursor-pointer flex items-center justify-center ${
                                        formData.color_hex.toLowerCase() === preset.hex.toLowerCase()
                                            ? 'ring-2 ring-primary ring-offset-2 ring-offset-background border-transparent'
                                            : 'border-black/10 hover:border-black/30'
                                    }`}
                                    style={{ backgroundColor: preset.hex }}
                                    title={preset.name}
                                >
                                    {formData.color_hex.toLowerCase() === preset.hex.toLowerCase() && (
                                        <span className={`w-2 h-2 rounded-full ${preset.name === 'White' ? 'bg-black' : 'bg-white'}`} />
                                    )}
                                </button>
                            ))}
                            
                            {/* Hidden custom color input picker */}
                            <input
                                ref={customColorRef}
                                type="color"
                                name="color_hex"
                                value={formData.color_hex}
                                onChange={handleChange}
                                className="sr-only"
                            />
                            
                            {/* Custom Color Bubble */}
                            <button
                                type="button"
                                onClick={() => customColorRef.current?.click()}
                                className={`w-8 h-8 rounded-full border transition-all relative cursor-pointer flex items-center justify-center ${
                                    !COLOR_PRESETS.some(p => p.hex.toLowerCase() === formData.color_hex.toLowerCase())
                                        ? 'ring-2 ring-primary ring-offset-2 ring-offset-background border-transparent'
                                        : 'border-border hover:border-subtle bg-card'
                                }`}
                                style={{
                                    backgroundColor: !COLOR_PRESETS.some(p => p.hex.toLowerCase() === formData.color_hex.toLowerCase()) 
                                        ? formData.color_hex 
                                        : undefined
                                }}
                                title="Custom Color Picker"
                            >
                                {COLOR_PRESETS.some(p => p.hex.toLowerCase() === formData.color_hex.toLowerCase()) ? (
                                    <span className="absolute inset-0 rounded-full bg-gradient-to-tr from-[#ff2d55] via-[#ff3b30] to-[#ff9500] opacity-90 hover:opacity-100 flex items-center justify-center text-white text-xs font-semibold font-sans select-none">
                                        +
                                    </span>
                                ) : (
                                    <span className="w-2 h-2 rounded-full bg-white shadow-card" />
                                )}
                            </button>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-[13px] font-medium text-muted-foreground mb-1.5">Material</label>
                            <select
                                name="material"
                                value={material}
                                onChange={handleChange}
                                className="w-full field"
                            >
                                {materials.map(m => (
                                    <option key={m.code} value={m.code}>{m.label}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-[13px] font-medium text-muted-foreground mb-1.5">Price ({symbol})</label>
                            <input
                                type="number"
                                step="0.01"
                                name="price"
                                value={formData.price}
                                onChange={handleChange}
                                className="w-full field"
                                placeholder="e.g. 19.90"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-[13px] font-medium text-muted-foreground mb-1.5">Initial Weight (g)</label>
                        <input
                            type="number"
                            name="initial_weight_grams"
                            value={formData.initial_weight_grams}
                            onChange={handleChange}
                            min="1"
                            className="w-full field"
                            required
                        />
                    </div>

                    {formError && (
                        <p className="text-xs text-destructive font-semibold">{formError}</p>
                    )}

                    <button
                        type="submit"
                        disabled={loading}
                        className="w-full mt-6 h-11 bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed text-primary-foreground text-[15px] font-semibold rounded-xl flex justify-center items-center"
                    >
                        {loading ? (
                            <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        ) : (
                            'Add Spool'
                        )}
                    </button>
                </form>
            </DialogContent>
        </Dialog>
    );
};

export default AddSpoolModal;
