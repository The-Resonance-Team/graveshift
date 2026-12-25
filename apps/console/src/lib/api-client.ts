import axios from 'axios';

export class ApiClientError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
  }
}

export const api = axios.create({
  baseURL: '/api/console',
  headers: { Accept: 'application/json' },
  withCredentials: true,
});

api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error)) {
      const method = error.config?.method?.toUpperCase() ?? 'REQUEST';
      const path = error.config?.url ?? '/';
      const status = error.response?.status ?? 0;
      throw new ApiClientError(`${method} ${path} → ${status}`, status);
    }
    throw error;
  },
);
