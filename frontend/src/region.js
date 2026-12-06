// Which country the visitor is probably in, worked out ON THIS DEVICE ONLY
// from the browser's time zone and language. Nothing here is ever sent to
// the server; it only decides which festivals to show.

const ZONES = {
    IN: ['Asia/Kolkata', 'Asia/Calcutta'],
    NP: ['Asia/Kathmandu', 'Asia/Katmandu'],
    IL: ['Asia/Jerusalem', 'Asia/Tel_Aviv'],
    CN: ['Asia/Shanghai', 'Asia/Chongqing', 'Asia/Harbin', 'Asia/Urumqi'],
    HK: ['Asia/Hong_Kong'],
    MO: ['Asia/Macau'],
    TW: ['Asia/Taipei'],
    SG: ['Asia/Singapore'],
    MY: ['Asia/Kuala_Lumpur', 'Asia/Kuching'],
    VN: ['Asia/Ho_Chi_Minh', 'Asia/Saigon'],
    KR: ['Asia/Seoul'],
    TH: ['Asia/Bangkok'],
    ID: ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura', 'Asia/Pontianak'],
    JP: ['Asia/Tokyo'],
    GB: ['Europe/London'],
    FR: ['Europe/Paris'],
    DE: ['Europe/Berlin'],
    RU: ['Europe/Moscow'],
    BR: ['America/Sao_Paulo'],
    MX: ['America/Mexico_City'],
    ZA: ['Africa/Johannesburg'],
    MU: ['Indian/Mauritius'],
    FJ: ['Pacific/Fiji'],
    TT: ['America/Port_of_Spain'],
    GY: ['America/Guyana'],
    US: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Phoenix',
        'America/Anchorage', 'America/Detroit', 'America/Boise', 'Pacific/Honolulu'],
    CA: ['America/Toronto', 'America/Vancouver', 'America/Edmonton', 'America/Winnipeg', 'America/Halifax',
        'America/Regina', 'America/St_Johns'],
};
const BY_ZONE = {};
for (const [country, zones] of Object.entries(ZONES)) for (const z of zones) BY_ZONE[z] = country;

function fromTimeZone() {
    try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
        if (BY_ZONE[tz]) return BY_ZONE[tz];
        if (tz.startsWith('Australia/')) return 'AU';
        if (tz.startsWith('America/Argentina/') || tz === 'America/Buenos_Aires') return 'AR';
        if (tz.startsWith('America/Indiana/') || tz.startsWith('America/Kentucky/')) return 'US';
    } catch { /* ignore */ }
    return null;
}

// "en-IN" -> "IN". A bare language ("en") says nothing about the country.
function fromLanguage() {
    try {
        for (const tag of navigator.languages || [navigator.language]) {
            const region = new Intl.Locale(tag).region;
            if (region) return region;
        }
    } catch { /* ignore */ }
    return null;
}

let cached;
/** Two-letter country code, or null when unknown. */
export function getCountry() {
    if (cached === undefined) cached = fromTimeZone() || fromLanguage();
    return cached;
}
