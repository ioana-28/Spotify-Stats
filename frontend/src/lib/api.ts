export const API_BASE = 'http://127.0.0.1:5000';

export class ApiError extends Error {
    readonly status: number;
    readonly data: unknown;

    constructor(status: number, message: string, data: unknown = null) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.data = data;
    }
}

export function errorMessage(error: unknown): string {
    if (error instanceof Error && error.message) return error.message;
    return 'Something went wrong.';
}

export function isUnauthorized(error: unknown): boolean {
    return error instanceof ApiError && error.status === 401;
}

export async function api<T>(
    path: string,
    options: RequestInit = {},
): Promise<T> {
    const response = await fetch(`${API_BASE}${path}`, {
        credentials: 'include',
        ...options,
    });

    if (!response.ok) {
        let message = `Request failed (${response.status}).`;
        let data: unknown = null;
        try {
            const body = (await response.json()) as { error?: string };
            data = body;
            if (body?.error) message = body.error;
        } catch {
            if (response.status === 401) {
                message = 'Please log in again.';
            }
        }
        throw new ApiError(response.status, message, data);
    }

    return (await response.json()) as T;
}
