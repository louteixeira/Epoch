import React, { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import type { PrintJob } from '../api/endpoints';
import { Clock, CheckCircle, Plus } from 'lucide-react';

const CreationCard = ({ title, duration, time }: { title: string, duration: string, time: string }) => (
    <div className="group relative overflow-hidden rounded-2xl bg-white border border-gray-100 shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300">
        <div className="aspect-[4/3] relative overflow-hidden bg-gray-50">
            {/* Placeholder for actual image */}
            <div className={`absolute inset-0 bg-gradient-to-br from-gray-100 to-gray-200 flex items-center justify-center text-gray-400 font-medium group-hover:scale-105 transition-transform duration-500`}>
                {title[0]}
            </div>
            <div className="absolute top-3 right-3 bg-white/90 backdrop-blur-sm px-2 py-1 rounded-full text-xs font-bold text-gray-900 shadow-sm border border-gray-100">
                {time}
            </div>
        </div>
        <div className="p-5">
            <h3 className="font-bold text-gray-900 group-hover:text-emerald-600 transition-colors truncate">{title}</h3>
            <div className="flex items-center mt-2 text-sm text-gray-500">
                <span className="flex items-center text-emerald-600"><CheckCircle size={14} className="mr-1" /> Success</span>
                <span className="mx-2">•</span>
                <span className="flex items-center"><Clock size={14} className="mr-1" /> {duration}</span>
            </div>
        </div>
    </div>
);

const Creations: React.FC = () => {
    const [creations, setCreations] = useState<PrintJob[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchCreations = async () => {
            try {
                const jobs = await api.getPrintJobs();
                // Filter for successful jobs to show in the gallery
                const successfulJobs = jobs.filter((job: PrintJob) => job.status === 'success');
                setCreations(successfulJobs);
            } catch (error) {
                console.error("Failed to load creations", error);
            } finally {
                setLoading(false);
            }
        };

        fetchCreations();
    }, []);

    if (loading) return <div className="p-12 text-center text-gray-400">Loading gallery...</div>;

    return (
        <div className="space-y-8">
            {/* Header */}
            <div>
                <h1 className="text-3xl font-bold text-gray-900 tracking-tight">Creations</h1>
                <p className="text-gray-500 mt-1">A gallery of your prints.</p>
            </div>

            {/* Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
                {creations.length > 0 ? creations.map(job => (
                    <CreationCard
                        key={job.id}
                        title={job.print_name || 'Untitled Print'}
                        duration={`${Math.round((job.duration_seconds || 0) / 60)}m`}
                        time={new Date(job.started_at).toLocaleDateString()}
                    />
                )) : (
                    <div className="col-span-full py-16 text-center bg-gray-50 rounded-3xl border border-dashed border-gray-200">
                        <div className="max-w-md mx-auto">
                            <h3 className="text-lg font-medium text-gray-900">No creations yet</h3>
                            <p className="text-gray-500 mt-1">Add your first creation to start your gallery.</p>
                        </div>
                    </div>
                )}

                {/* Add New Ghost Card */}
                <button className="group flex flex-col items-center justify-center p-4 rounded-xl border-2 border-dashed border-gray-200 hover:border-blue-400 hover:bg-blue-50/30 transition-all h-full min-h-[160px]">
                    <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center mb-3 group-hover:bg-blue-100 transition-all">
                        <Plus className="text-gray-400 group-hover:text-blue-600" size={20} />
                    </div>
                    <span className="text-sm font-bold text-gray-400 group-hover:text-blue-600">New Creation</span>
                </button>
            </div>
        </div>
    );
};

export default Creations;
