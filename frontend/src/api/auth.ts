import client from './client';

export interface User {
    id: number;
    username: string;
    email: string;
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
    
    getUser: async (): Promise<User> => {
        const response = await client.get('/auth/user/');
        return response.data;
    }
};
