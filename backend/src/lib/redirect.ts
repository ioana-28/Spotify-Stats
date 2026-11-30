const MAX_NEXT_LENGTH = 512;

export function safeNextPath(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    if (raw.length === 0 || raw.length > MAX_NEXT_LENGTH) return null;
    if (!raw.startsWith('/') || raw.startsWith('//')) return null;
    if (raw.includes('\\')) return null;
    if (/\s/.test(raw)) return null;
    if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
    return raw;
}
