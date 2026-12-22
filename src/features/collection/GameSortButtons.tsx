import type { SortMode } from '../../types';

const sorts: { mode: SortMode; label: string }[] = [
    { mode: 'popular', label: 'Popular' },
    { mode: 'year', label: 'Release year' },
    { mode: 'title', label: 'A–Z' },
];

export function GameSortButtons({ sort, onChange }: {
    sort: SortMode | null;
    onChange: (mode: SortMode) => void;
}) {
    return (
        <>
            {sorts.map(({ mode, label }) => (
                <button key={mode} type="button" className="playroom-press" aria-pressed={sort === mode} onClick={() => onChange(mode)}>
                    {mode === 'popular' && <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z" /></svg>}{label}
                </button>
            ))}
        </>
    );
}
