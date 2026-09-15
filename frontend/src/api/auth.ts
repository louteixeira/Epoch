import client from './client';

export interface User {
    id: number;
    username: string;
    email: string;
    is_staff: boolean;
}

export const authApi = {
    login: async (credentials: Record<string, unknown>) => {
        const response = await client.post('/auth/login/', credentials);
        return response.data; // { access, refresh }
    },
    
    register: async (userData: Record<string, unknown>) => {
        const response = await client.post('/auth/register/', userData);
        return response.data; // { id, username, email }
    },
    
    registrationStatus: async (): Promise<{ first_run: boolean }> => {
        const response = await client.get('/auth/registration-status/');
        return response.data;
    },

    getUser: async (): Promise<User> => {
        const response = await client.get('/auth/user/');
        return response.data;
    },

    // Admin only
    listUsers: async (): Promise<User[]> => {
        const response = await client.get('/users/');
        return response.data;
    },

    createUser: async (userData: { username: string; email: string; password: string }): Promise<User> => {
        const response = await client.post('/users/', userData);
        return response.data;
    }
};
