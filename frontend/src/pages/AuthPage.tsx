import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import { authApi } from '../api/auth';
import { Lock, User, Mail, ArrowRight, Loader2, Zap } from 'lucide-react';

const AuthPage: React.FC = () => {
    const { login, register } = useAuth();

    const [formData, setFormData] = useState({ username: '', email: '', password: '' });
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    // No accounts yet: show first-run setup instead of login. Later users are added by an admin in Settings.
    const [firstRun, setFirstRun] = useState(false);
    const isLogin = !firstRun;

    useEffect(() => {
        authApi.registrationStatus()
            .then(({ first_run }) => setFirstRun(first_run))
            .catch(() => setFirstRun(false));
    }, []);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setIsLoading(true);

        try {
            if (isLogin) {
                await login({ username: formData.username, password: formData.password });
            } else {
                await register(formData);
            }
        } catch (err: unknown) {
            const data = (err as { response?: { data?: { detail?: string; username?: string[]; password?: string[] } } })
                .response?.data;
            setError(
                data?.detail ||
                data?.username?.[0] ||
                data?.password?.join(' ') ||
                'Authentication failed. Please check your credentials.'
            );
        } finally {
            setIsLoading(false);
        }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setFormData({ ...formData, [e.target.name]: e.target.value });
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4 font-sans">
            <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, ease: "easeOut" }}
                className="w-full max-w-md p-8 bg-white border border-gray-200 rounded-3xl shadow-xl shadow-gray-200/50"
            >
                <div className="flex justify-center mb-6">
                    <div className="h-16 w-16 bg-slate-900 rounded-2xl flex items-center justify-center shadow-md">
                        <Zap className="text-white w-8 h-8" />
                    </div>
                </div>
                
                <h2 className="text-3xl font-extrabold text-center text-gray-900 mb-2 tracking-tight">
                    {isLogin ? 'Welcome back' : 'Set up Epoch'}
                </h2>
                <p className="text-center text-gray-500 mb-8 text-sm">
                    {isLogin ? 'Enter your details to access Epoch.' : 'Create the admin account for this server.'}
                </p>

                {error && (
                    <motion.div 
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        className="bg-red-50 border border-red-100 text-red-600 px-4 py-3 rounded-xl mb-6 text-sm"
                    >
                        {error}
                    </motion.div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="space-y-1">
                        <label className="text-gray-600 text-xs font-semibold uppercase tracking-wider ml-1">Username</label>
                        <div className="relative group">
                            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400 group-focus-within:text-slate-900 transition-colors">
                                <User size={18} />
                            </div>
                            <input
                                type="text"
                                name="username"
                                value={formData.username}
                                onChange={handleChange}
                                className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-all"
                                placeholder="johndoe"
                                required
                            />
                        </div>
                    </div>

                    <AnimatePresence mode="popLayout">
                        {!isLogin && (
                            <motion.div
                                initial={{ opacity: 0, height: 0, scale: 0.95 }}
                                animate={{ opacity: 1, height: 'auto', scale: 1 }}
                                exit={{ opacity: 0, height: 0, scale: 0.95 }}
                                transition={{ duration: 0.2 }}
                                className="space-y-1"
                            >
                                <label className="text-gray-600 text-xs font-semibold uppercase tracking-wider ml-1">Email</label>
                                <div className="relative group">
                                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400 group-focus-within:text-slate-900 transition-colors">
                                        <Mail size={18} />
                                    </div>
                                    <input
                                        type="email"
                                        name="email"
                                        value={formData.email}
                                        onChange={handleChange}
                                        className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-all"
                                        placeholder="john@example.com"
                                        required={!isLogin}
                                    />
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    <div className="space-y-1">
                        <label className="text-gray-600 text-xs font-semibold uppercase tracking-wider ml-1">Password</label>
                        <div className="relative group">
                            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400 group-focus-within:text-slate-900 transition-colors">
                                <Lock size={18} />
                            </div>
                            <input
                                type="password"
                                name="password"
                                value={formData.password}
                                onChange={handleChange}
                                className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-all"
                                placeholder="••••••••"
                                required
                            />
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={isLoading}
                        className="w-full py-3.5 px-4 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-xl shadow-md flex items-center justify-center transition-all disabled:opacity-70 disabled:cursor-not-allowed group mt-6"
                    >
                        {isLoading ? (
                            <Loader2 className="animate-spin text-white" size={20} />
                        ) : (
                            <>
                                {isLogin ? 'Sign In' : 'Create Account'}
                                <ArrowRight size={18} className="ml-2 group-hover:translate-x-1 transition-transform" />
                            </>
                        )}
                    </button>
                </form>

                {isLogin && (
                    <p className="mt-8 text-center text-gray-400 text-sm">
                        Need an account? Ask your admin to add you.
                    </p>
                )}
            </motion.div>
        </div>
    );
};

export default AuthPage;
