import React, { useState, useRef } from 'react';
import { X } from 'lucide-react';
import { api } from '../api/endpoints';

interface AddSpoolModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSpoolAdded: () => void;
}

const COLOR_PRESETS = [
    { name: 'Black', hex: '#1f2937' },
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

const AddSpoolModal: React.FC<AddSpoolModalProps> = ({ isOpen, onClose, onSpoolAdded }) => {
    const customColorRef = useRef<HTMLInputElement>(null);
    const [loading, setLoading] = useState(false);
    const [formError, setFormError] = useState('');
    const [formData, setFormData] = useState({
        color_name: '',
        color_hex: '#000000',
        material: 'PLA',
        initial_weight_grams: 1000,
        brand: 'Generic',
        price: '',
    });

    if (!isOpen) return null;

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
                price: formData.price ? parseFloat(formData.price) : null
            };
            await api.createSpool(payload);
            onSpoolAdded();
            onClose();
            // Reset form
            setFormData({
                color_name: '',
                color_hex: '#000000',
                material: 'PLA',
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
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4 backdrop-blur-xs">
            <div className="bg-white rounded-2xl w-full max-w-md border border-gray-100 shadow-2xl overflow-hidden text-gray-800">
                <div className="p-5 border-b border-gray-100 flex justify-between items-center">
                    <h2 className="text-xl font-bold text-gray-900">Add New Spool</h2>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors cursor-pointer">
                        <X size={20} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-6 space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">Color Name</label>
                            <input
                                type="text"
                                name="color_name"
                                value={formData.color_name}
                                onChange={handleChange}
                                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-gray-900 focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all text-sm"
                                placeholder="e.g. Galaxy Black"
                                required
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">Brand</label>
                            <input
                                type="text"
                                name="brand"
                                value={formData.brand}
                                onChange={handleChange}
                                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-gray-900 focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all text-sm"
                                placeholder="e.g. Generic, Hatchbox"
                                required
                            />
                        </div>
                    </div>

                    <div>
                        <div className="flex justify-between items-center mb-1.5">
                            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider">Color Selection</label>
                            <span className="text-xs font-mono text-gray-400 bg-gray-50 border border-gray-100 rounded-md px-1.5 py-0.5">
                                {formData.color_hex}
                            </span>
                        </div>
                        <div className="flex flex-wrap gap-2 p-2 bg-gray-50 border border-gray-200 rounded-xl">
                            {COLOR_PRESETS.map((preset) => (
                                <button
                                    key={preset.name}
                                    type="button"
                                    onClick={() => handlePresetClick(preset)}
                                    className={`w-8 h-8 rounded-full border transition-all relative group/preset cursor-pointer flex items-center justify-center ${
                                        formData.color_hex.toLowerCase() === preset.hex.toLowerCase()
                                            ? 'ring-2 ring-blue-500 scale-110 border-blue-500 shadow-md'
                                            : 'border-black/10 hover:scale-105 hover:border-black/30'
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
                                        ? 'ring-2 ring-blue-500 scale-110 border-blue-500 shadow-md'
                                        : 'border-gray-300 hover:scale-105 hover:border-gray-400 bg-white'
                                }`}
                                style={{
                                    backgroundColor: !COLOR_PRESETS.some(p => p.hex.toLowerCase() === formData.color_hex.toLowerCase()) 
                                        ? formData.color_hex 
                                        : undefined
                                }}
                                title="Custom Color Picker"
                            >
                                {COLOR_PRESETS.some(p => p.hex.toLowerCase() === formData.color_hex.toLowerCase()) ? (
                                    <span className="absolute inset-0 rounded-full bg-gradient-to-tr from-pink-500 via-red-500 to-yellow-500 opacity-90 hover:opacity-100 flex items-center justify-center text-white text-xs font-bold font-sans select-none">
                                        +
                                    </span>
                                ) : (
                                    <span className="w-2 h-2 rounded-full bg-white shadow-sm" />
                                )}
                            </button>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">Material</label>
                            <select
                                name="material"
                                value={formData.material}
                                onChange={handleChange}
                                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-gray-900 focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all text-sm"
                            >
                                <option value="PLA">PLA</option>
                                <option value="PLA+">PLA+</option>
                                <option value="PETG">PETG</option>
                                <option value="ABS">ABS</option>
                                <option value="ASA">ASA</option>
                                <option value="TPU">TPU</option>
                                <option value="NYLON">Nylon</option>
                                <option value="OTHER">Other</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">Price (€)</label>
                            <input
                                type="number"
                                step="0.01"
                                name="price"
                                value={formData.price}
                                onChange={handleChange}
                                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-gray-900 focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all text-sm"
                                placeholder="e.g. 19.90"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">Initial Weight (g)</label>
                        <input
                            type="number"
                            name="initial_weight_grams"
                            value={formData.initial_weight_grams}
                            onChange={handleChange}
                            className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-gray-900 focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all text-sm"
                            required
                        />
                    </div>

                    {formError && (
                        <p className="text-xs text-red-500 font-semibold">{formError}</p>
                    )}

                    <button
                        type="submit"
                        disabled={loading}
                        className="w-full mt-6 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-2.5 rounded-xl transition-all shadow-md hover:shadow-lg active:scale-[0.98] flex justify-center items-center cursor-pointer"
                    >
                        {loading ? (
                            <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        ) : (
                            'Add Spool'
                        )}
                    </button>
                </form>
            </div>
        </div>
    );
};

export default AddSpoolModal;
