// Festival calendar. The active festival is chosen from the visitor's local
// date (so New Year arrives at each visitor's own midnight) and, for regional
// festivals, from the country the device is probably in (see region.js; this
// never leaves the device). Visitors can switch to Off or a festival of their
// choice in settings. Festivals only
// change the lanterns (suggested styles) and the sky (snow, fireworks), never
// the scenery. Preview any festival with ?festival=<id>.
//
// Lunar and Hebrew calendar festivals move every year, so they are listed
// with explicit dates; fixed-date festivals repeat every year.

export const FESTIVALS = [
    {
        id: 'hanukkah',
        regions: ['IL', 'US', 'CA', 'GB', 'FR', 'AR', 'AU', 'RU', 'DE', 'BR', 'MX', 'ZA'],
        name: 'Hanukkah',
        greeting: 'Happy Hanukkah',
        icon: '🕎',
        dates: [['2026-12-04', '2026-12-12'], ['2027-12-24', '2028-01-01']],
        presets: [
            { label: 'Blue & silver star', style: { shape: 'star', paper: 'sky', pattern: 'stars', flame: 'spirit' } },
            { label: 'Night of lights', style: { shape: 'classic', paper: 'midnight', pattern: 'stars', flame: 'golden' } },
            { label: 'Ivory glow', style: { shape: 'orb', paper: 'ivory', pattern: 'waves', flame: 'spirit' } },
        ],
        sky: {},
    },
    {
        id: 'christmas',
        name: 'Christmas',
        greeting: 'Merry Christmas',
        icon: '🎄',
        yearly: ['12-20', '12-26'],
        presets: [
            { label: 'Christmas red', style: { shape: 'classic', paper: 'crimson', pattern: 'stars', flame: 'golden' } },
            { label: 'Evergreen', style: { shape: 'star', paper: 'jade', pattern: 'none', flame: 'golden' } },
            { label: 'Golden star', style: { shape: 'star', paper: 'gold', pattern: 'stars', flame: 'warm' } },
        ],
        sky: { snow: 1 },
    },
    {
        id: 'new-year',
        name: "New Year's Eve",
        greeting: 'Happy New Year',
        icon: '🎆',
        yearly: ['12-31', '01-01'],
        presets: [
            { label: 'Midnight gold', style: { shape: 'star', paper: 'gold', pattern: 'stars', flame: 'golden' } },
            { label: 'Fresh start', style: { shape: 'orb', paper: 'ivory', pattern: 'rangoli', flame: 'spirit' } },
            { label: 'Celebration', style: { shape: 'classic', paper: 'lilac', pattern: 'mandala', flame: 'violet' } },
        ],
        sky: { fireworks: 1 },
    },
    {
        id: 'lunar-new-year',
        regions: ['CN', 'TW', 'HK', 'MO', 'SG', 'MY', 'VN', 'KR', 'ID', 'TH'],
        name: 'Lunar New Year',
        greeting: 'Happy Lunar New Year',
        icon: '🧧',
        dates: [['2027-02-05', '2027-02-09']],
        presets: [
            { label: 'Lucky red', style: { shape: 'orb', paper: 'crimson', pattern: 'blossoms', flame: 'golden' } },
            { label: 'Golden fortune', style: { shape: 'classic', paper: 'gold', pattern: 'waves', flame: 'warm' } },
            { label: 'Plum blossom', style: { shape: 'lotus', paper: 'rose', pattern: 'blossoms', flame: 'rose' } },
        ],
        sky: { fireworks: 0.5 },
    },
    {
        id: 'lantern-festival',
        regions: ['CN', 'TW', 'HK', 'MO', 'SG', 'MY'],
        name: 'Lantern Festival',
        greeting: 'Happy Lantern Festival',
        icon: '🏮',
        dates: [['2027-02-19', '2027-02-21']],
        presets: [
            { label: 'Full-moon red', style: { shape: 'orb', paper: 'crimson', pattern: 'mandala', flame: 'golden' } },
            { label: 'Riddle lantern', style: { shape: 'classic', paper: 'gold', pattern: 'rangoli', flame: 'warm' } },
            { label: 'Moon lotus', style: { shape: 'lotus', paper: 'ivory', pattern: 'blossoms', flame: 'golden' } },
        ],
        sky: {},
    },
    {
        id: 'valentines',
        name: "Valentine's Day",
        greeting: "Happy Valentine's Day",
        icon: '💞',
        yearly: ['02-13', '02-14'],
        presets: [
            { label: 'Red thread', style: { shape: 'twin', paper: 'rose', pattern: 'hearts', flame: 'rose' } },
            { label: 'Crimson heart', style: { shape: 'heart', paper: 'crimson', pattern: 'none', flame: 'warm' } },
            { label: 'Blush orb', style: { shape: 'orb', paper: 'peach', pattern: 'hearts', flame: 'rose' } },
        ],
        sky: {},
    },
    {
        id: 'holi',
        regions: ['IN', 'NP', 'MU', 'FJ', 'TT', 'GY'],
        name: 'Holi',
        greeting: 'Happy Holi',
        icon: '🎨',
        dates: [['2027-03-21', '2027-03-22']],
        presets: [
            { label: 'Gulal pink', style: { shape: 'lotus', paper: 'rose', pattern: 'rangoli', flame: 'violet' } },
            { label: 'Spring green', style: { shape: 'orb', paper: 'jade', pattern: 'blossoms', flame: 'emerald' } },
            { label: 'Colour burst', style: { shape: 'heart', paper: 'lilac', pattern: 'rangoli', flame: 'rose' } },
        ],
        sky: {},
    },
    {
        id: 'diwali',
        name: 'Diwali',
        greeting: 'Happy Diwali',
        icon: '🪔',
        regions: ['IN', 'NP', 'SG', 'MY', 'MU', 'FJ', 'TT', 'GY'],
        dates: [['2027-10-27', '2027-11-01'], ['2028-10-15', '2028-10-20']],
        presets: [
            { label: 'Diya glow', style: { shape: 'classic', paper: 'amber', pattern: 'rangoli', flame: 'golden' } },
            { label: 'Golden lotus', style: { shape: 'lotus', paper: 'gold', pattern: 'mandala', flame: 'warm' } },
            { label: 'Festival of lights', style: { shape: 'star', paper: 'crimson', pattern: 'rangoli', flame: 'golden' } },
        ],
        sky: { fireworks: 1 },
    },
    {
        id: 'republic-day',
        name: 'Republic Day',
        greeting: 'Happy Republic Day',
        icon: '🇮🇳',
        regions: ['IN'],
        yearly: ['01-25', '01-26'],
        presets: [
            { label: 'Saffron', style: { shape: 'classic', paper: 'amber', pattern: 'mandala', flame: 'golden' } },
            { label: 'White & gold', style: { shape: 'orb', paper: 'ivory', pattern: 'stars', flame: 'golden' } },
            { label: 'Green', style: { shape: 'lotus', paper: 'jade', pattern: 'mandala', flame: 'emerald' } },
        ],
        sky: { fireworks: 0.5 },
    },
    {
        id: 'independence-day',
        name: 'Independence Day',
        greeting: 'Happy Independence Day',
        icon: '🇮🇳',
        regions: ['IN'],
        yearly: ['08-14', '08-15'],
        presets: [
            { label: 'Saffron', style: { shape: 'classic', paper: 'amber', pattern: 'mandala', flame: 'golden' } },
            { label: 'White & gold', style: { shape: 'orb', paper: 'ivory', pattern: 'stars', flame: 'golden' } },
            { label: 'Green', style: { shape: 'lotus', paper: 'jade', pattern: 'mandala', flame: 'emerald' } },
        ],
        sky: { fireworks: 0.5 },
    },
];

const pad = (n) => String(n).padStart(2, '0');
const localDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function isActive(festival, date) {
    const day = localDay(date);
    if (festival.dates) {
        return festival.dates.some(([a, b]) => day >= a && day <= b);
    }
    if (festival.yearly) {
        const md = day.slice(5);
        const [a, b] = festival.yearly;
        return a <= b ? md >= a && md <= b : md >= a || md <= b; // wraps the new year
    }
    return false;
}

export function getFestivalOverride() {
    try {
        const id = new URLSearchParams(window.location.search).get('festival');
        if (id === 'none') return 'none';
        return FESTIVALS.some(f => f.id === id) ? id : null;
    } catch {
        return null;
    }
}

// The visitor's own choice, kept on this device: 'auto' | 'off' | a festival id.
const PREF_KEY = 'gwl-festival';
export function getFestivalPreference() {
    try {
        const v = localStorage.getItem(PREF_KEY);
        return v === 'off' || FESTIVALS.some(f => f.id === v) ? v : 'auto';
    } catch {
        return 'auto';
    }
}
export function saveFestivalPreference(v) {
    try { localStorage.setItem(PREF_KEY, v); } catch { /* private mode */ }
}

const inRegion = (f, country) => !f.regions || (!!country && f.regions.includes(country));

/**
 * The festival to show on `date` (local time), or null. `country` is the
 * device's guessed country; regional festivals need a match, global ones
 * (no `regions`) show for everyone.
 */
export function getActiveFestival(date = new Date(), country = null, preference = 'auto') {
    const override = getFestivalOverride();
    if (override === 'none') return null;
    if (override) return FESTIVALS.find(f => f.id === override);
    if (preference === 'off') return null;
    if (preference !== 'auto') return FESTIVALS.find(f => f.id === preference) || null;
    // New Year's Eve wins over an overlapping Hanukkah or Christmas.
    const active = FESTIVALS.filter(f => inRegion(f, country) && isActive(f, date));
    return active.find(f => f.id === 'new-year') || active[0] || null;
}

/** Seconds until local midnight on Jan 1 (negative once it has passed). */
export function secondsToNewYear(date = new Date()) {
    const target = new Date(date.getMonth() === 0 ? date.getFullYear() : date.getFullYear() + 1, 0, 1, 0, 0, 0);
    return (target - date) / 1000;
}
