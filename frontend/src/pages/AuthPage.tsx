import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import { authApi } from '../api/auth';
import { Loader2 } from 'lucide-react';
import AppIcon from '../components/AppIcon';

// A row of the grouped field list: borderless, separated from the next by a hairline
const fieldClass = "w-full h-12 px-4 bg-transparent text-[15px] text-foreground placeholder:text-subtle focus:outline-none";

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
        <div className="min-h-dvh flex items-center justify-center bg-background p-5">
            <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ type: 'spring', bounce: 0, duration: 0.5 }}
                className="w-full max-w-sm"
            >
                <div className="flex justify-center mb-6">
                    <AppIcon size={72} />
                </div>

                <h1 className="text-3xl font-bold text-center">
                    {isLogin ? 'Sign in to Epoch' : 'Set Up Epoch'}
                </h1>
                <p className="text-center text-muted-foreground mt-2 mb-8">
                    {isLogin ? 'Your print diary, spools and costs.' : 'Create the admin account for this server.'}
                </p>

                <form onSubmit={handleSubmit}>
                    <div className="bg-card rounded-xl shadow-card divide-y divide-border overflow-hidden focus-within:ring-3 focus-within:ring-ring/25">
                        <input
                            type="text"
                            name="username"
                            aria-label="Username"
                            autoComplete="username"
                            value={formData.username}
                            onChange={handleChange}
                            className={fieldClass}
                            placeholder="Username"
                            required
                        />

                        <AnimatePresence initial={false}>
                            {!isLogin && (
                                <motion.div
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }}
                                    transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
                                >
                                    <input
                                        type="email"
                                        name="email"
                                        aria-label="Email"
                                        autoComplete="email"
                                        value={formData.email}
                                        onChange={handleChange}
                                        className={fieldClass}
                                        placeholder="Email"
                                        required={!isLogin}
                                    />
                                </motion.div>
                            )}
                        </AnimatePresence>

                        <input
                            type="password"
                            name="password"
                            aria-label="Password"
                            autoComplete={isLogin ? 'current-password' : 'new-password'}
                            value={formData.password}
                            onChange={handleChange}
                            className={fieldClass}
                            placeholder="Password"
                            required
                        />
                    </div>

                    <AnimatePresence>
                        {error && (
                            <motion.p
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: 'auto' }}
                                exit={{ opacity: 0, height: 0 }}
                                className="text-destructive text-sm text-center pt-3"
                            >
                                {error}
                            </motion.p>
                        )}
                    </AnimatePresence>

                    <button
                        type="submit"
                        disabled={isLoading}
                        className="w-full h-12 mt-6 bg-primary hover:bg-primary/90 text-primary-foreground text-[15px] font-semibold rounded-xl flex items-center justify-center disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                        {isLoading
                            ? <Loader2 className="animate-spin" size={20} />
                            : isLogin ? 'Sign In' : 'Create Account'}
                    </button>
                </form>

                {isLogin && (
                    <p className="mt-6 text-center text-subtle text-sm">
                        Need an account? Ask your admin to add you.
                    </p>
                )}
            </motion.div>
        </div>
    );
};

export default AuthPage;
