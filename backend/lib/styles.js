// Allowed lantern style options. Must match frontend/src/lanternStyles.js.
// Anything not in these lists is replaced by the default (first entry).

const STYLE_OPTIONS = {
    shape: ['classic', 'lotus', 'orb', 'star', 'heart', 'twin'],
    paper: ['amber', 'ivory', 'peach', 'gold', 'rose', 'crimson', 'jade', 'sky', 'lilac', 'midnight'],
    pattern: ['none', 'mandala', 'stars', 'waves', 'hearts', 'blossoms', 'rangoli'],
    flame: ['warm', 'golden', 'rose', 'spirit', 'emerald', 'violet'],
};

function defaultStyle() {
    return Object.fromEntries(Object.entries(STYLE_OPTIONS).map(([k, v]) => [k, v[0]]));
}

/** Returns a clean style object; unknown keys/values fall back to defaults. */
function sanitizeStyle(input) {
    const style = defaultStyle();
    if (!input || typeof input !== 'object') return style;
    for (const [key, allowed] of Object.entries(STYLE_OPTIONS)) {
        const v = input[key];
        if (typeof v === 'string' && allowed.includes(v)) style[key] = v;
    }
    return style;
}

module.exports = { STYLE_OPTIONS, sanitizeStyle, defaultStyle };
