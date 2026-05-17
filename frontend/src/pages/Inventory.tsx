import React, { useState, useEffect } from 'react';
import { Search, Plus } from 'lucide-react';
import { api } from '../api/endpoints';
import type { Spool } from '../api/endpoints';

const SpoolCard = ({ spool }: { spool: Spool }) => {
    // Convert backend weight fields (might be strings or numbers depending on backend strictness, but interface says number)
    // Ensure we handle defaults safely
    const initial = spool.weight_initial_g || 1000;
    const remaining = spool.weight_remaining_g || 0;
    const percentage = Math.min(100, Math.max(0, (remaining / initial) * 100));

    return (
        <div className="group bg-white rounded-2xl p-5 border border-gray-100 shadow-sm hover:shadow-lg transition-all duration-300 hover:-translate-y-1">
            <div className="flex items-start justify-between mb-4">
                <div
                    className="w-10 h-10 rounded-full shadow-inner border border-black/5"
                    style={{ backgroundColor: spool.color_hex }}
                />
                <span className="text-xs font-bold text-gray-400 bg-gray-50 px-2 py-1 rounded-md">{spool.material}</span>
            </div>

            <h4 className="font-bold text-gray-900 group-hover:text-blue-600 transition-colors mb-0.5">{spool.color_name}</h4>
            <p className="text-xs text-gray-400 mb-4">{spool.brand}</p>

            <div className="space-y-2">
                <div className="flex justify-between text-xs font-medium">
                    <span className="text-gray-500">Remaining</span>
                    <span className="text-gray-900">{remaining.toFixed(0)} / {initial.toFixed(0)}g</span>
                </div>
                <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
                    <div
                        className={`h-full rounded-full ${percentage < 20 ? 'bg-red-500' : 'bg-gray-800'}`}
                        style={{ width: `${percentage}%` }}
                    />
                </div>
            </div>
        </div>
    );
};

const Inventory: React.FC = () => {
    const [filter, setFilter] = useState('All');
    const [spools, setSpools] = useState<Spool[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        const fetchData = async () => {
            try {
                const data = await api.getSpools();
                setSpools(data);
            } catch (err) {
                setError('Failed to load inventory');
                console.error(err);
            } finally {
                setLoading(false);
            }
        };
        fetchData();
    }, []);

    const filteredSpools = spools.filter(spool => {
        if (filter === 'All') return true;
        if (filter === 'Low Stock') return (spool.weight_remaining_g / spool.weight_initial_g) < 0.2;
        return spool.material === filter;
    });

    if (loading) return <div className="p-8 text-center text-gray-500">Loading inventory...</div>;
    if (error) return <div className="p-8 text-center text-red-500">{error}</div>;

    return (
        <div className="space-y-8">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-gray-900 tracking-tight">Inventory</h1>
                    <p className="text-gray-500 mt-1">Manage your filament inventory.</p>
                </div>
                <div className="flex space-x-3">
                    <div className="relative group">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-blue-500 transition-colors" size={18} />
                        <input
                            type="text"
                            placeholder="Search..."
                            className="pl-10 pr-4 py-2 bg-white border border-gray-200 rounded-lg text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-500 w-64 transition-all"
                        />
                    </div>
                </div>
            </div>

            {/* Tabs / Filter */}
            <div className="flex space-x-1 border-b border-gray-100 pb-1">
                {['All', 'PLA', 'PETG', 'ABS', 'TPU'].map(tab => (
                    <button
                        key={tab}
                        onClick={() => setFilter(tab)}
                        className={`px-4 py-2 text-sm font-medium rounded-t-lg transition-colors ${filter === tab
                            ? 'text-blue-600 bg-blue-50/50 border-b-2 border-blue-600'
                            : 'text-gray-500 hover:text-gray-900 hover:bg-gray-50'
                            }`}
                    >
                        {tab}
                    </button>
                ))}
            </div>

            {/* Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {filteredSpools.map(spool => <SpoolCard key={spool.id} spool={spool} />)}

                {/* Add New Ghost Card */}
                <button className="group flex flex-col items-center justify-center p-4 rounded-xl border-2 border-dashed border-gray-200 hover:border-blue-400 hover:bg-blue-50/30 transition-all h-full min-h-[160px]">
                    <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center mb-3 group-hover:bg-blue-100 transition-all">
                        <Plus className="text-gray-400 group-hover:text-blue-600" size={20} />
                    </div>
                    <span className="text-sm font-bold text-gray-400 group-hover:text-blue-600">New Spool</span>
                </button>
            </div>
        </div>
    );
};

export default Inventory;
