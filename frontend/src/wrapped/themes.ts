import type { CSSProperties } from 'react';

export type WrappedThemeId = 'matcha' | 'claret' | 'afterhours';

export interface WrappedTheme {
    id: WrappedThemeId;
    label: string;
    description: string;
    vars: Record<string, string>;
}

export const wrappedThemes: WrappedTheme[] = [
    {
        id: 'matcha',
        label: 'Matcha Rose',
        description: 'Sand paper, ink outlines, rose accents.',
        vars: {
            '--w-canvas': '#0a0f05',
            '--w-surface': '#d9d1bd',
            '--w-surface-alt': '#cbc6b0',
            '--w-ink': '#0a0f05',
            '--w-muted': '#59594b',
            '--w-accent': '#dd709f',
            '--w-accent-2': '#c2a76a',
            '--w-accent-3': '#8fae7c',
            '--w-line': '#0a0f05',
            '--w-shadow': '#304a1e',
            '--w-chip-bg': '#304a1e',
            '--w-chip-text': '#d9d1bd',
            '--w-canvas-text': '#d9d1bd',
            '--w-canvas-soft': '#cbc6b0',
            '--w-dot': 'rgba(217, 209, 189, 0.09)',
        },
    },
    {
        id: 'claret',
        label: 'Cream Claret',
        description: 'Warm cream with claret shadows and gold.',
        vars: {
            '--w-canvas': '#0a0f05',
            '--w-surface': '#fdefd6',
            '--w-surface-alt': '#f5e4c8',
            '--w-ink': '#0a0f05',
            '--w-muted': '#666454',
            '--w-accent': '#fec40b',
            '--w-accent-2': '#4b1024',
            '--w-accent-3': '#7fa8a1',
            '--w-line': '#0a0f05',
            '--w-shadow': '#4b1024',
            '--w-chip-bg': '#4b1024',
            '--w-chip-text': '#fdf7d4',
            '--w-canvas-text': '#fdefd6',
            '--w-canvas-soft': '#fdf7d4',
            '--w-dot': 'rgba(253, 239, 214, 0.1)',
        },
    },
    {
        id: 'afterhours',
        label: 'After Hours',
        description: 'Late-night dark with neon mint and pink.',
        vars: {
            '--w-canvas': '#0b0e14',
            '--w-surface': '#161d2b',
            '--w-surface-alt': '#1e2738',
            '--w-ink': '#eef2ff',
            '--w-muted': '#95a1b8',
            '--w-accent': '#7cf5c8',
            '--w-accent-2': '#ff7ab8',
            '--w-accent-3': '#8aa4ff',
            '--w-line': '#05070b',
            '--w-shadow': '#2a3550',
            '--w-chip-bg': '#7cf5c8',
            '--w-chip-text': '#05070b',
            '--w-canvas-text': '#eef2ff',
            '--w-canvas-soft': '#95a1b8',
            '--w-dot': 'rgba(238, 242, 255, 0.08)',
        },
    },
];

export const defaultWrappedTheme: WrappedThemeId = 'matcha';

export function wrappedThemeVars(id: WrappedThemeId): CSSProperties {
    const theme = wrappedThemes.find((entry) => entry.id === id) ?? wrappedThemes[0];
    return theme?.vars as CSSProperties;
}
