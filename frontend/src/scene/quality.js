// Quality tiers. Every expensive feature reads its settings from here, so the
// same scene scales from phones (low) to strong desktop GPUs (ultra).

export const TIERS = {
    // Phones: spend the GPU on a sharp image, not on full-screen effects.
    // No bloom or grain passes (each lantern carries its own halo), the
    // Milky Way is baked once, trees stay out of the water mirror, and the
    // frame rate settles at 30 if 60 is out of reach.
    phone: {
        label: 'Mobile',
        maxPixelRatio: 2,
        startPixelRatio: 2,     // start sharp; only lowered if the phone can't keep up
        neverRaise: true,       // climbing back up is visible and distracting
        minPixelRatio: 1,
        msaa: 0,
        reflectionScale: 0.3,
        reflectVegetation: false,
        rippleRes: 128,
        microDetail: 0,         // skip the per-pixel tremor noise on the lake
        maxLanterns: 260,
        labels: 6,
        bloom: false,
        halo: true,
        bakedSky: true,
        bloomScale: 0.5,
        grain: false,
        fireflies: 0,
        vegetationScale: 0.3,
        minLanternPx: 5,
        frontBias: 0.45,      // share of lanterns placed in front of the viewer
        targetFps: 30,
        adaptiveCap: true,    // drop to a steady 30 fps if 60 can't be held
    },
    low: {
        label: 'Low',
        maxPixelRatio: 1,
        minPixelRatio: 0.6,
        msaa: 0,
        reflectionScale: 0.25,   // planar reflection resolution vs screen
        rippleRes: 0,            // 0 = no ripple simulation
        microDetail: 0.5,        // fine surface detail on the water
        maxLanterns: 150,
        labels: 4,
        bloomScale: 0.5,
        grain: false,
        fireflies: 0,
        targetFps: 30,
    },
    medium: {
        label: 'Medium',
        maxPixelRatio: 1.25,
        minPixelRatio: 0.7,
        msaa: 0,
        reflectionScale: 0.35,
        rippleRes: 256,
        microDetail: 1,
        maxLanterns: 400,
        labels: 8,
        bloomScale: 0.5,
        grain: true,
        fireflies: 0,
        targetFps: 50,
    },
    high: {
        label: 'High',
        maxPixelRatio: 1.5,
        minPixelRatio: 0.75,
        msaa: 4,
        reflectionScale: 0.5,
        rippleRes: 512,
        microDetail: 1,
        maxLanterns: 800,
        labels: 12,
        bloomScale: 0.75,
        grain: true,
        fireflies: 50,
        targetFps: 55,
    },
    ultra: {
        label: 'Ultra',
        maxPixelRatio: 2,
        minPixelRatio: 0.8,
        msaa: 4,
        reflectionScale: 0.75,
        rippleRes: 1024,
        microDetail: 1,
        maxLanterns: 1500,
        labels: 16,
        bloomScale: 1,
        grain: true,
        fireflies: 80,
        targetFps: 55,
    },
};

export const TIER_ORDER = ['phone', 'low', 'medium', 'high', 'ultra'];

const STORAGE_KEY = 'gwl-quality';

// 'auto' or a tier name chosen by the viewer.
export function getQualityPreference() {
    try {
        const fromUrl = new URLSearchParams(window.location.search).get('quality');
        if (fromUrl && (fromUrl === 'auto' || TIERS[fromUrl])) return fromUrl;
        const v = localStorage.getItem(STORAGE_KEY);
        return v && (v === 'auto' || TIERS[v]) ? v : 'auto';
    } catch {
        return 'auto';
    }
}

export function setQualityPreference(value) {
    try { localStorage.setItem(STORAGE_KEY, value); } catch { /* private mode */ }
}

// Best guess from the device. The adaptive resolution in the render loop
// corrects for anything this gets wrong.
export function detectTier() {
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    const small = Math.min(window.screen.width, window.screen.height) < 820;
    if (coarse && small) return 'phone';

    let gpu = '';
    try {
        const gl = document.createElement('canvas').getContext('webgl2');
        const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
        if (ext) gpu = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch { /* ignore */ }
    gpu = gpu.toLowerCase();

    if (/swiftshader|llvmpipe|software|basic render/.test(gpu)) return 'low';
    if (/mali|adreno|powervr/.test(gpu)) return coarse ? 'phone' : 'low';
    if (/rtx\s*(30[6-9]0|40[6-9]0|50[6-9]0)|rx\s*(6[7-9]|7[7-9]|9[0-9])\d\d|apple m\d (pro|max|ultra)/.test(gpu)) return 'ultra';
    if (/intel|uhd|iris|vega|radeon\(tm\) graphics/.test(gpu)) return 'medium';
    if ((navigator.hardwareConcurrency || 4) <= 4) return 'medium';
    return 'high';
}

export function resolveTier(pref = getQualityPreference()) {
    const name = pref === 'auto' ? detectTier() : pref;
    return { name, ...TIERS[name] };
}
