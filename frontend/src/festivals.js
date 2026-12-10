// New Year is the one celebration. It follows the visitor's local date, so it
// arrives at each visitor's own midnight. It only changes the lanterns
// (suggested styles) and the sky (fireworks), never the scenery.
// Preview with ?festival=new-year, or hide with ?festival=none.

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

/** The New Year celebration on Dec 31 and Jan 1 (local time), else null. */
export function getActiveFestival(date = new Date()) {
    const override = getOverride();
    if (override === 'none') return null;
    if (override === NEW_YEAR.id) return NEW_YEAR;
    const month = date.getMonth(), day = date.getDate();
    return (month === 11 && day === 31) || (month === 0 && day === 1) ? NEW_YEAR : null;
}

/** Seconds until local midnight on Jan 1 (negative once it has passed). */
export function secondsToNewYear(date = new Date()) {
    const target = new Date(date.getMonth() === 0 ? date.getFullYear() : date.getFullYear() + 1, 0, 1, 0, 0, 0);
    return (target - date) / 1000;
}
