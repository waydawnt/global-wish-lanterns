import { PAPER_BY_ID, FLAME_BY_ID } from '../lanternStyles';

// A small drawn preview of a lantern design (shape, paper and flame colour),
// for the design cards in the phone maker.
const CLASSIC = 'M13 14 Q30 5 47 14 L42 55 Q30 61 18 55 Z';
const SHAPES = {
    classic: <path d={CLASSIC} />,
    orb: <circle cx="30" cy="34" r="21" />,
    lotus: (
        <g>
            <path d="M30 10 C47 10 50 34 44 48 Q30 56 16 48 C10 34 13 10 30 10 Z" />
            <path d="M14 44 Q20 36 24 50 Q30 38 36 50 Q40 36 46 44 Q44 56 30 58 Q16 56 14 44 Z" opacity="0.85" />
        </g>
    ),
    star: <path d="M30 8 L36 25 L54 26 L40 37 L45 55 L30 45 L15 55 L20 37 L6 26 L24 25 Z" />,
    heart: <path d="M30 56 C10 42 6 28 14 19 C21 12 28 16 30 22 C32 16 39 12 46 19 C54 28 50 42 30 56 Z" />,
    twin: (
        <g>
            <path d="M5 18 Q15 12 25 18 L22 46 Q15 50 8 46 Z" />
            <path d="M35 18 Q45 12 55 18 L52 46 Q45 50 38 46 Z" />
            <path d="M15 49 Q30 60 45 49" fill="none" stroke="#e01828" strokeWidth="1.6" />
        </g>
    ),
};

export default function LanternThumb({ style, id }) {
    const paper = PAPER_BY_ID[style.paper]?.swatch || '#ffa04a';
    const flame = FLAME_BY_ID[style.flame]?.swatch || '#ffa24a';
    const g = `lt-${id}`;
    return (
        <svg className="lantern-thumb" viewBox="0 0 60 66" aria-hidden="true">
            <defs>
                <radialGradient id={g} cx="50%" cy="78%" r="75%">
                    <stop offset="0" stopColor="#fff6e0" />
                    <stop offset="0.25" stopColor={flame} />
                    <stop offset="0.7" stopColor={paper} />
                    <stop offset="1" stopColor={paper} stopOpacity="0.75" />
                </radialGradient>
            </defs>
            <ellipse cx="30" cy="36" rx="28" ry="28" fill={flame} opacity="0.18" />
            <g fill={`url(#${g})`}>{SHAPES[style.shape] || SHAPES.classic}</g>
        </svg>
    );
}
