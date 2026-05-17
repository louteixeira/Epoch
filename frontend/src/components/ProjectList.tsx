import React from 'react';
import { Package, CheckCircle, Clock, ArrowRight, FolderOpen, Layers } from 'lucide-react';
import type { PrintJob } from '../api/endpoints';

interface Project {
    id: number;
    title: string;
    description: string;
    total_parts: number;
    completed_parts: number;
    status: 'in_progress' | 'completed' | 'planned';
    last_updated: string;
    color: string;
    jobs: PrintJob[];
}

interface ProjectListProps {
    jobs: PrintJob[];
}

const ProjectCard = ({ project }: { project: Project }) => {
    const progress = Math.round((project.completed_parts / project.total_parts) * 100);

    return (
        <div className="group bg-white rounded-2xl border border-gray-100 shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300 overflow-hidden flex flex-col h-full">
            {/* Cover Area */}
            <div className={`h-32 ${project.color} relative p-6 flex flex-col justify-between`}>
                <div className="flex justify-between items-start">
                    <div className="bg-white/20 backdrop-blur-sm p-2 rounded-lg text-white">
                        <FolderOpen size={20} />
                    </div>
                    <span className="bg-white/90 backdrop-blur-md px-2 py-1 rounded-md text-xs font-bold text-gray-800 shadow-sm">
                        {project.status === 'in_progress' ? 'In Progress' : 'Completed'}
                    </span>
                </div>
                <div>
                    <h3 className="text-xl font-bold text-white tracking-tight drop-shadow-sm">{project.title}</h3>
                    <p className="text-white/80 text-sm font-medium">{project.description}</p>
                </div>
            </div>

            {/* Content */}
            <div className="p-6 flex-grow flex flex-col justify-between">
                {/* Stats */}
                <div className="space-y-4">
                    <div className="flex justify-between text-sm font-medium text-gray-500">
                        <span className="flex items-center"><Layers size={16} className="mr-2 text-gray-400" /> {project.completed_parts} / {project.total_parts} Parts</span>
                        <span>{progress}%</span>
                    </div>

                    {/* Progress Bar */}
                    <div className="h-2 w-full bg-gray-100 rounded-full overflow-hidden">
                        <div
                            className={`h-full rounded-full transition-all duration-1000 ${progress === 100 ? 'bg-emerald-500' : 'bg-blue-500'}`}
                            style={{ width: `${progress}%` }}
                        />
                    </div>

                    {/* Recent Parts Preview */}
                    <div className="pt-2">
                        <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Recent Parts</p>
                        <div className="space-y-2">
                            {project.jobs.slice(0, 2).map(job => (
                                <div key={job.id} className="flex items-center justify-between text-sm bg-gray-50 p-2 rounded-lg">
                                    <span className="truncate text-gray-700 font-medium">{job.print_name}</span>
                                    {job.status === 'success' ? (
                                        <CheckCircle size={14} className="text-emerald-500 flex-shrink-0" />
                                    ) : (
                                        <Clock size={14} className="text-amber-500 flex-shrink-0" />
                                    )}
                                </div>
                            ))}
                            {project.jobs.length > 2 && (
                                <p className="text-xs text-center text-gray-400 mt-1">+{project.jobs.length - 2} more parts</p>
                            )}
                        </div>
                    </div>
                </div>

                {/* Footer */}
                <div className="mt-6 pt-4 border-t border-gray-50 flex justify-end">
                    <button className="text-sm font-bold text-gray-900 group-hover:text-blue-600 transition-colors flex items-center">
                        View Project <ArrowRight size={16} className="ml-1" />
                    </button>
                </div>
            </div>
        </div>
    );
};

const ProjectList: React.FC<ProjectListProps> = ({ jobs }) => {
    // Mock Project Grouping Logic
    // In a real app, this would come from the backend or a 'project_id' on the job
    const projects: Project[] = [
        {
            id: 1,
            title: "T-Rex Skeleton",
            description: "Full scale retention model",
            total_parts: 15,
            completed_parts: 4,
            status: 'in_progress',
            last_updated: '2 hours ago',
            color: 'bg-gradient-to-br from-orange-400 to-red-500',
            jobs: jobs.filter((_, i) => [0, 9].includes(i)) // Mock picking jobs
        },
        {
            id: 2,
            title: "Gridfinity Desk",
            description: "Workshop organization system",
            total_parts: 42,
            completed_parts: 12,
            status: 'in_progress',
            last_updated: '1 day ago',
            color: 'bg-gradient-to-br from-blue-500 to-indigo-600',
            jobs: jobs.filter((_, i) => [5, 6].includes(i))
        },
        {
            id: 3,
            title: "Plant Pots Collection",
            description: "Geometric planters for living room",
            total_parts: 3,
            completed_parts: 3,
            status: 'completed',
            last_updated: '2 days ago',
            color: 'bg-gradient-to-br from-emerald-400 to-teal-500',
            jobs: jobs.filter((_, i) => [3, 4].includes(i))
        }
    ];

    return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {projects.map(project => (
                <ProjectCard key={project.id} project={project} />
            ))}

            {/* New Project Ghost Card */}
            <button className="group relative flex flex-col items-center justify-center p-8 rounded-2xl border-2 border-dashed border-gray-200 hover:border-blue-400 hover:bg-blue-50/10 transition-all min-h-[300px]">
                <div className="w-16 h-16 rounded-full bg-gray-50 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform duration-300 group-hover:bg-blue-100">
                    <Package size={32} className="text-gray-300 group-hover:text-blue-500" />
                </div>
                <h3 className="text-lg font-bold text-gray-400 group-hover:text-blue-600">Start New Project</h3>
                <p className="text-sm text-gray-400 mt-2">Group your prints together</p>
            </button>
        </div>
    );
};

export default ProjectList;
