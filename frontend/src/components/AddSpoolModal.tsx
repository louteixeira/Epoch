import React, { useState } from 'react';
import { X } from 'lucide-react';
import api from '../lib/api';

interface AddSpoolModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSpoolAdded: () => void;
}

const AddSpoolModal: React.FC<AddSpoolModalProps> = ({ isOpen, onClose, onSpoolAdded }) => {
    const [loading, setLoading] = useState(false);
    const [formData, setFormData] = useState({
        color_name: '',
        color_hex: '#000000',
        material: 'PLA',
        initial_weight_grams: 1000,
        brand: '',
    });

    if (!isOpen) return null;

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        try {
            await api.post('spools/', formData);
            onSpoolAdded();
            onClose();
        } catch (error) {
            console.error("Failed to add spool", error);
            alert("Failed to add spool. Check console.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-gray-800 rounded-xl w-full max-w-md border border-gray-700 shadow-2xl overflow-hidden">
                <div className="p-4 border-b border-gray-700 flex justify-between items-center">
                    <h2 className="text-xl font-semibold text-white">Add New Spool</h2>
                    <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
                        <X size={24} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-6 space-y-4">
                    <div>
                        <label className="block text-sm font-medium text-gray-400 mb-1">Color Name</label>
                        <input
                            type="text"
                            name="color_name"
                            value={formData.color_name}
                            onChange={handleChange}
                            className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
                            placeholder="e.g. Galaxy Black"
                            required
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-400 mb-1">Color Hex</label>
                            <div className="flex gap-2">
                                <input
                                    type="color"
                                    name="color_hex"
                                    value={formData.color_hex}
                                    onChange={handleChange}
                                    className="h-10 w-12 bg-transparent border-0 p-0 cursor-pointer"
                                />
                                <input
                                    type="text"
                                    name="color_hex"
                                    value={formData.color_hex}
                                    onChange={handleChange}
                                    className="flex-1 bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white font-mono"
                                />
                            </div>
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-400 mb-1">Material</label>
                            <select
                                name="material"
                                value={formData.material}
                                onChange={handleChange}
                                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:ring-2 focus:ring-blue-500"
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
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-400 mb-1">Initial Weight (g)</label>
                        <input
                            type="number"
                            name="initial_weight_grams"
                            value={formData.initial_weight_grams}
                            onChange={handleChange}
                            className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white"
                            required
                        />
                    </div>

                    <button
                        type="submit"
                        disabled={loading}
                        className="w-full mt-6 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-800 disabled:cursor-not-allowed text-white font-medium py-2 rounded-lg transition-colors flex justify-center items-center"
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
