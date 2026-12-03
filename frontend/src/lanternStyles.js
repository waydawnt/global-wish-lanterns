// Lantern style catalog. IDs must match backend/lib/styles.js.
// Colours are linear RGB multipliers used by the lantern shader; `swatch` is
// the CSS colour shown in the customizer.

export const SHAPES = [
    { id: 'classic', label: 'Classic' },
    { id: 'lotus', label: 'Lotus' },
    { id: 'orb', label: 'Orb' },
    { id: 'star', label: 'Star' },
    { id: 'heart', label: 'Heart' },
    { id: 'twin', label: 'Twin' },
];

export const PAPERS = [
    { id: 'amber', label: 'Amber', rgb: [1.0, 0.50, 0.17], swatch: '#ffa04a' },
    { id: 'ivory', label: 'Ivory', rgb: [1.0, 0.80, 0.58], swatch: '#ffe7c4' },
    { id: 'peach', label: 'Peach', rgb: [1.0, 0.58, 0.38], swatch: '#ffb08a' },
    { id: 'gold', label: 'Gold', rgb: [1.0, 0.70, 0.18], swatch: '#ffc94a' },
    { id: 'rose', label: 'Rose', rgb: [1.0, 0.42, 0.52], swatch: '#ff8fa6' },
    { id: 'crimson', label: 'Crimson', rgb: [1.0, 0.16, 0.10], swatch: '#e8402c' },
    { id: 'jade', label: 'Jade', rgb: [0.45, 1.0, 0.62], swatch: '#7fe6a6' },
    { id: 'sky', label: 'Sky', rgb: [0.48, 0.74, 1.0], swatch: '#8ec2ff' },
    { id: 'lilac', label: 'Lilac', rgb: [0.74, 0.55, 1.0], swatch: '#c3a2ff' },
    { id: 'midnight', label: 'Midnight', rgb: [0.30, 0.36, 0.85], swatch: '#5a66d6' },
];

export const PATTERNS = [
    { id: 'none', label: 'Plain' },
    { id: 'mandala', label: 'Mandala' },
    { id: 'stars', label: 'Stars' },
    { id: 'waves', label: 'Waves' },
    { id: 'hearts', label: 'Hearts' },
    { id: 'blossoms', label: 'Blossoms' },
    { id: 'rangoli', label: 'Rangoli' },
];

export const FLAMES = [
    { id: 'warm', label: 'Warm', rgb: [1.0, 0.62, 0.28], swatch: '#ffa24a' },
    { id: 'golden', label: 'Golden', rgb: [1.0, 0.82, 0.40], swatch: '#ffd66a' },
    { id: 'rose', label: 'Rose', rgb: [1.0, 0.50, 0.62], swatch: '#ff86a0' },
    { id: 'spirit', label: 'Spirit', rgb: [0.45, 0.70, 1.0], swatch: '#78b4ff' },
    { id: 'emerald', label: 'Emerald', rgb: [0.40, 1.0, 0.62], swatch: '#6af0a0' },
    { id: 'violet', label: 'Violet', rgb: [0.75, 0.50, 1.0], swatch: '#b98cff' },
];

export const DEFAULT_STYLE = { shape: 'classic', paper: 'amber', pattern: 'none', flame: 'warm' };

const byId = (list) => Object.fromEntries(list.map((o, i) => [o.id, { ...o, index: i }]));
export const SHAPE_BY_ID = byId(SHAPES);
export const PAPER_BY_ID = byId(PAPERS);
export const PATTERN_BY_ID = byId(PATTERNS);
export const FLAME_BY_ID = byId(FLAMES);

/** Fill in missing/unknown values (old wishes have no style). */
export function normalizeStyle(style) {
    const s = { ...DEFAULT_STYLE };
    if (style && typeof style === 'object') {
        if (SHAPE_BY_ID[style.shape]) s.shape = style.shape;
        if (PAPER_BY_ID[style.paper]) s.paper = style.paper;
        if (PATTERN_BY_ID[style.pattern]) s.pattern = style.pattern;
        if (FLAME_BY_ID[style.flame]) s.flame = style.flame;
    }
    return s;
}

export function randomStyle() {
    const pick = (list) => list[Math.floor(Math.random() * list.length)].id;
    return { shape: pick(SHAPES), paper: pick(PAPERS), pattern: pick(PATTERNS), flame: pick(FLAMES) };
}

/**
 * Wishes from before styles existed keep a gentle variety of warm paper
 * tones, like the original look.
 */
const LEGACY_PAPERS = ['amber', 'ivory', 'peach', 'gold', 'amber'];
export function styleForWish(wish) {
    if (wish && wish.style && wish.style.shape) return normalizeStyle(wish.style);
    const key = String(wish?._id || wish?.message || '');
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
    return { ...DEFAULT_STYLE, paper: LEGACY_PAPERS[Math.abs(h) % LEGACY_PAPERS.length] };
}

// Ready-made designs for the phone maker: one tap dresses the lantern.
export const DESIGNS = [
    { label: 'Warm glow', style: { shape: 'classic', paper: 'amber', pattern: 'none', flame: 'warm' } },
    { label: 'Golden lotus', style: { shape: 'lotus', paper: 'gold', pattern: 'mandala', flame: 'golden' } },
    { label: 'Rose heart', style: { shape: 'heart', paper: 'rose', pattern: 'hearts', flame: 'rose' } },
    { label: 'Moonlit orb', style: { shape: 'orb', paper: 'ivory', pattern: 'stars', flame: 'spirit' } },
    { label: 'Starry night', style: { shape: 'star', paper: 'midnight', pattern: 'stars', flame: 'spirit' } },
    { label: 'Jade blossom', style: { shape: 'classic', paper: 'jade', pattern: 'blossoms', flame: 'emerald' } },
    { label: 'Lilac waves', style: { shape: 'orb', paper: 'lilac', pattern: 'waves', flame: 'violet' } },
    { label: 'Rangoli', style: { shape: 'lotus', paper: 'crimson', pattern: 'rangoli', flame: 'golden' } },
];
export const TWIN_DESIGN = { label: 'Red thread', style: { shape: 'twin', paper: 'rose', pattern: 'hearts', flame: 'rose' } };
