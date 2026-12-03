const crypto = require('crypto');
const { sanitizeStyle } = require('./styles');

const MESSAGE_MIN = 5;
const MESSAGE_MAX = 300;
const AUTHOR_MAX = 40;

// Validates and normalises an incoming wish payload.
// Returns { ok: true, message, author, style, nonce } or { ok: false, error }.
function validateWish(data) {
    if (!data || typeof data !== 'object') {
        return { ok: false, error: 'Invalid wish.' };
    }

    const message = typeof data.message === 'string' ? data.message.trim() : '';
    if (message.length < MESSAGE_MIN) {
        return { ok: false, error: `Your wish is too short! Please write at least ${MESSAGE_MIN} meaningful characters.` };
    }
    if (message.length > MESSAGE_MAX) {
        return { ok: false, error: `Your wish is too long! Keep it under ${MESSAGE_MAX} characters.` };
    }

    let author = typeof data.author === 'string' ? data.author.trim() : '';
    if (author.length > AUTHOR_MAX) author = author.slice(0, AUTHOR_MAX);
    if (!author) author = 'Anonymous';

    // Random id from the sender, echoed back so it can recognise its own lantern.
    const nonce = typeof data.nonce === 'string' && /^[a-z0-9]{6,24}$/i.test(data.nonce) ? data.nonce : undefined;

    return { ok: true, message, author, style: sanitizeStyle(data.style), nonce, place: placeFromTimeZone(data.tz) };
}

// "Asia/Kolkata" -> "Kolkata", "America/Argentina/Buenos_Aires" -> "Buenos Aires".
// Only well-formed IANA zone names are accepted; anything else -> undefined.
function placeFromTimeZone(tz) {
    if (typeof tz !== 'string' || tz.length > 50) return undefined;
    if (!/^[A-Za-z]+(\/[A-Za-z0-9_+-]+){1,2}$/.test(tz)) return undefined;
    if (/^(Etc|UTC|GMT)/.test(tz)) return undefined;
    const city = tz.split('/').pop().replace(/_/g, ' ');
    return city.slice(0, 40);
}

// Render (and most proxies) append to X-Forwarded-For, so the first entry is the
// real client. Falls back to the socket address when there is no proxy.
function getClientIp(headers, fallbackAddress) {
    const forwarded = headers && headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
        return forwarded.split(',')[0].trim();
    }
    return fallbackAddress || 'unknown';
}

// Constant-time password comparison (hashing first makes lengths equal).
function passwordMatches(provided, expected) {
    if (typeof provided !== 'string' || typeof expected !== 'string' || !expected) return false;
    const a = crypto.createHash('sha256').update(provided).digest();
    const b = crypto.createHash('sha256').update(expected).digest();
    return crypto.timingSafeEqual(a, b);
}

module.exports = { validateWish, getClientIp, passwordMatches, placeFromTimeZone, MESSAGE_MIN, MESSAGE_MAX, AUTHOR_MAX };
