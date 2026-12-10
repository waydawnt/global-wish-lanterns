// Two celebrations, both on fixed dates in the visitor's local time:
// Christmas (frozen lake, snow, a tree, Santa) and New Year (fireworks).
// Preview with ?festival=christmas or ?festival=new-year, hide with
// ?festival=none.

const CHRISTMAS = {
    id: 'christmas',
    name: 'Christmas',
    greeting: 'Merry Christmas',
    icon: '🎄',
    from: '12-20',
    to: '12-26',
    presets: [
        { label: 'Christmas red', style: { shape: 'classic', paper: 'crimson', pattern: 'stars', flame: 'golden' } },
        { label: 'Evergreen', style: { shape: 'star', paper: 'jade', pattern: 'none', flame: 'golden' } },
        { label: 'Golden star', style: { shape: 'star', paper: 'gold', pattern: 'stars', flame: 'warm' } },
    ],
    sky: {},
    winter: true, // frozen lake, snowfall, tree, lights, Santa
    music: 'christmas',
};

const NEW_YEAR = {
    id: 'new-year',
    name: "New Year's Eve",
    greeting: 'Happy New Year',
    icon: '🎆',
    presets: [
        { label: 'Midnight gold', style: { shape: 'star', paper: 'gold', pattern: 'stars', flame: 'golden' } },
        { label: 'Fresh start', style: { shape: 'orb', paper: 'ivory', pattern: 'rangoli', flame: 'spirit' } },
        { label: 'Celebration', style: { shape: 'classic', paper: 'lilac', pattern: 'mandala', flame: 'violet' } },
    ],
    sky: { fireworks: 1 },
};

function getOverride() {
    try {
        return new URLSearchParams(window.location.search).get('festival');
    } catch {
        return null;
    }
}

/** The festival on this local date, or null. */
export function getActiveFestival(date = new Date()) {
    const override = getOverride();
    if (override === 'none') return null;
    const forced = [CHRISTMAS, NEW_YEAR].find(f => f.id === override);
    if (forced) return forced;
    const month = date.getMonth() + 1, day = date.getDate();
    if ((month === 12 && day === 31) || (month === 1 && day === 1)) return NEW_YEAR;
    const md = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return md >= CHRISTMAS.from && md <= CHRISTMAS.to ? CHRISTMAS : null;
}

/** Seconds until local midnight on Jan 1 (negative once it has passed). */
export function secondsToNewYear(date = new Date()) {
    const target = new Date(date.getMonth() === 0 ? date.getFullYear() : date.getFullYear() + 1, 0, 1, 0, 0, 0);
    return (target - date) / 1000;
}
