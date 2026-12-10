// Procedural night ambience with the Web Audio API — no audio files to load.
// Wind, water lapping, distant crickets, an optional soft ambient pad, and a
// water "plip" when a lantern lifts off. Starts on the first user gesture
// (browsers block audio before that).

const STORAGE_KEY = 'gwl-sound';

// theme: 'auto' (festive during festivals, dreamy otherwise) | 'dreamy' | 'festive' | 'raga'
const defaults = { enabled: true, music: true, volume: 0.6, theme: 'auto' };

export function getSoundSettings() {
    try {
        return { ...defaults, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') };
    } catch {
        return { ...defaults };
    }
}

function saveSettings(s) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

let ctx = null;
let master = null;
let musicBus = null;
let reverb = null;
let settings = getSoundSettings();
let timers = [];
let started = false;

function noiseBuffer(seconds, brown = false) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (brown) {
            last = (last + 0.02 * w) / 1.02;
            d[i] = last * 3.5;
        } else {
            d[i] = w;
        }
    }
    return buf;
}

function impulse(seconds, decay) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
        const d = buf.getChannelData(c);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
}

function loopNoise(brown) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(4, brown);
    src.loop = true;
    src.start();
    return src;
}

function startWind() {
    const src = loopNoise(false);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 380;
    bp.Q.value = 0.4;
    const g = ctx.createGain();
    g.gain.value = 0.018;
    // slow gusts
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.045;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.012;
    lfo.connect(lfoGain).connect(g.gain);
    lfo.start();
    src.connect(bp).connect(g).connect(master);
}

function startWater() {
    const src = loopNoise(true);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 650;
    const g = ctx.createGain();
    g.gain.value = 0.0;
    src.connect(lp).connect(g).connect(master);
    // gentle laps against the pier posts
    const lap = () => {
        const t = ctx.currentTime;
        const peak = 0.05 + Math.random() * 0.05;
        g.gain.cancelScheduledValues(t);
        g.gain.setTargetAtTime(peak, t, 0.35);
        g.gain.setTargetAtTime(0.012, t + 0.9 + Math.random() * 0.6, 0.7);
        lp.frequency.setTargetAtTime(500 + Math.random() * 400, t, 0.4);
        timers.push(setTimeout(lap, 2200 + Math.random() * 3500));
    };
    lap();
}

function startCrickets() {
    const voices = [
        { freq: 4300, pan: -0.6, gain: 0.010, rate: 0.85 },
        { freq: 4650, pan: 0.5, gain: 0.007, rate: 1.1 },
        { freq: 3950, pan: 0.1, gain: 0.005, rate: 0.7 },
    ];
    voices.forEach((v) => {
        const panner = ctx.createStereoPanner();
        panner.pan.value = v.pan;
        panner.connect(master);
        const chirp = () => {
            const t0 = ctx.currentTime + 0.02;
            const pulses = 3 + Math.floor(Math.random() * 2);
            for (let i = 0; i < pulses; i++) {
                const t = t0 + i * 0.045;
                const osc = ctx.createOscillator();
                osc.frequency.value = v.freq + (Math.random() - 0.5) * 60;
                const g = ctx.createGain();
                g.gain.setValueAtTime(0, t);
                g.gain.linearRampToValueAtTime(v.gain, t + 0.006);
                g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
                osc.connect(g).connect(panner);
                osc.start(t);
                osc.stop(t + 0.035);
            }
            // occasional pauses, like real crickets
            const next = Math.random() < 0.12 ? 3000 + Math.random() * 5000 : (1 / v.rate) * (550 + Math.random() * 250);
            timers.push(setTimeout(chirp, next));
        };
        timers.push(setTimeout(chirp, Math.random() * 1500));
    });
}

// Soft evolving pad: open voicings, long fades, through a large reverb.
// --- Music themes. All procedural; one plays at a time, crossfading on change.
export const MUSIC_THEMES = [
    { id: 'auto', label: 'Auto' },
    { id: 'dreamy', label: 'Dreamy' },
    { id: 'festive', label: 'Festive' },
    { id: 'raga', label: 'Raga' },
];

let festiveDefault = null;
/** Set once by the app: during a festival, 'auto' picks that festival's theme. */
export function setFestiveDefault(theme) {
    festiveDefault = theme || null;
    if (ctx) restartMusic();
}

function resolvedTheme() {
    if (settings.theme === 'auto' || !settings.theme) return festiveDefault || 'dreamy';
    return settings.theme;
}

function pad(bus, freqs, t, dur, { level = 0.05, cutoff = 900, attack = 5, release = 3 } = {}) {
    freqs.forEach((f, i) => {
        const osc = ctx.createOscillator();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.value = f;
        osc.detune.value = (Math.random() - 0.5) * 8;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = cutoff;
        const g = ctx.createGain();
        const v = (i === 0 ? level : level * 0.44) / freqs.length * 2;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(v, t + attack);
        g.gain.setValueAtTime(v, t + dur - attack);
        g.gain.linearRampToValueAtTime(0, t + dur + release);
        osc.connect(lp).connect(g).connect(bus);
        osc.start(t);
        osc.stop(t + dur + release + 0.5);
    });
}

/** A plucked / bell note: a sine with a soft overtone and an exponential tail. */
function pluck(bus, f, t, { level = 0.012, decay = 4, overtone = 0.25 } = {}) {
    [[1, 1], [2.01, overtone], [3.02, overtone * 0.35]].forEach(([mult, amp]) => {
        if (amp <= 0) return;
        const osc = ctx.createOscillator();
        osc.frequency.value = f * mult;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(level * amp, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + decay / mult);
        osc.connect(g).connect(bus);
        osc.start(t);
        osc.stop(t + decay / mult + 0.1);
    });
}

/** One shake of sleigh bells: a few high metallic partials, very short. */
function jingle(bus, t, level = 0.004) {
    [0, 0.045].forEach((delay, k) => {
        [4186, 5274, 6272, 7459].forEach((f, i) => {
            const osc = ctx.createOscillator();
            osc.frequency.value = f * (1 + (Math.random() - 0.5) * 0.02);
            const g = ctx.createGain();
            const at = t + delay + i * 0.004;
            g.gain.setValueAtTime(0, at);
            g.gain.linearRampToValueAtTime(level * (k ? 0.6 : 1), at + 0.004);
            g.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
            osc.connect(g).connect(bus);
            osc.start(at);
            osc.stop(at + 0.16);
        });
    });
}

/** Sleigh bells passing by, for when Santa appears. */
export function playSleighBells() {
    if (!ctx || !settings.enabled) return;
    const t = ctx.currentTime + 0.1;
    for (let i = 0; i < 18; i++) jingle(master, t + i * 0.28, 0.006 * Math.sin((Math.PI * (i + 1)) / 19));
}

// Two traditional (public domain) carols as [MIDI note, beats].
const E = 76, F = 77, G = 79, C = 72, D = 74;
const CAROLS = [
    { // Jingle Bells (chorus)
        beat: 0.34,
        notes: [
            [E, 1], [E, 1], [E, 2], [E, 1], [E, 1], [E, 2], [E, 1], [G, 1], [C, 1.5], [D, 0.5], [E, 4],
            [F, 1], [F, 1], [F, 1.5], [F, 0.5], [F, 1], [E, 1], [E, 1], [E, 0.5], [E, 0.5], [E, 1], [D, 1], [D, 1], [E, 1], [D, 2], [G, 2],
            [E, 1], [E, 1], [E, 2], [E, 1], [E, 1], [E, 2], [E, 1], [G, 1], [C, 1.5], [D, 0.5], [E, 4],
            [F, 1], [F, 1], [F, 1.5], [F, 0.5], [F, 1], [E, 1], [E, 1], [E, 0.5], [E, 0.5], [G, 1], [G, 1], [F, 1], [D, 1], [C, 4],
        ],
        bar: 4, // beats per chord
        chords: ['C', 'C', 'C', 'C', 'F', 'C', 'D', 'G', 'C', 'C', 'C', 'C', 'F', 'C', 'G', 'C'],
    },
    { // We Wish You a Merry Christmas
        beat: 0.4,
        pickup: 1,
        notes: [
            [74, 1],
            [79, 1], [79, 0.5], [81, 0.5], [79, 0.5], [78, 0.5], [76, 1], [76, 1], [76, 1],
            [81, 1], [81, 0.5], [83, 0.5], [81, 0.5], [79, 0.5], [78, 1], [74, 1], [74, 1],
            [83, 1], [83, 0.5], [84, 0.5], [83, 0.5], [81, 0.5], [79, 1], [76, 1], [74, 0.5], [74, 0.5],
            [76, 1], [81, 1], [78, 1], [79, 3],
        ],
        bar: 3,
        chords: ['G', 'C', 'A', 'D', 'B', 'E', 'C', 'G'],
    },
];
const CHORDS = {
    C: [130.81, 196.0, 329.63], F: [87.31, 174.61, 261.63], G: [98.0, 196.0, 293.66],
    D: [73.42, 185.0, 293.66], A: [110.0, 220.0, 277.18], B: [123.47, 185.0, 293.66], E: [82.41, 196.0, 329.63],
};

const THEMES = {
    // Music-box carols with sleigh bells. play() returns the seconds until
    // the next one, so each carol finishes before the other starts.
    christmas: {
        chords: CAROLS,
        play(bus, carol, t) {
            const { beat, notes, bar, chords, pickup = 0 } = carol;
            let at = t + 0.3;
            for (const [midi, beats] of notes) {
                pluck(bus, 440 * Math.pow(2, (midi - 69) / 12), at, { level: 0.016, decay: 1.9, overtone: 0.45 });
                at += beats * beat;
            }
            const first = t + 0.3 + pickup * beat;
            chords.forEach((name, i) => {
                pad(bus, CHORDS[name], first + i * bar * beat, bar * beat, { level: 0.022, cutoff: 1100, attack: 0.25, release: 0.5 });
            });
            for (let b = 0; first + b * beat < at; b++) jingle(bus, first + b * beat, b % 2 ? 0.0012 : 0.0022);
            return at - t + 5; // a quiet breath before the next carol
        },
    },
    // Slow drifting chords with an occasional high bell (the original pad).
    dreamy: {
        chords: [
            [146.83, 220.0, 329.63, 440.0],   // Dadd9
            [123.47, 185.0, 293.66, 369.99],  // Bm
            [98.0, 196.0, 293.66, 369.99],    // Gmaj7
            [110.0, 164.81, 277.18, 329.63],  // A
        ],
        dur: 14,
        play(bus, chord, t, dur) {
            pad(bus, chord, t, dur);
            if (Math.random() < 0.6) pluck(bus, chord[2] * 2, t + 3 + Math.random() * 6);
        },
    },
    // Brighter major harmony and a little music-box melody (festivals).
    festive: {
        chords: [
            [130.81, 196.0, 329.63, 392.0],   // C
            [110.0, 220.0, 329.63, 440.0],    // Am
            [87.31, 174.61, 261.63, 349.23],  // F
            [98.0, 196.0, 293.66, 392.0],     // G
        ],
        dur: 10,
        play(bus, chord, t, dur) {
            pad(bus, chord, t, dur, { level: 0.04, cutoff: 1300, attack: 3 });
            const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
            let at = t + 1.5;
            const notes = 4 + Math.floor(Math.random() * 4);
            for (let i = 0; i < notes; i++) {
                const f = i === 0 ? chord[3] * 2 : scale[Math.floor(Math.random() * scale.length)];
                pluck(bus, f, at, { level: 0.009, decay: 2.6, overtone: 0.4 });
                at += 0.6 + Math.random() * 0.9;
            }
        },
    },
    // A tanpura-like drone (Sa-Pa) with sparse pentatonic plucks (Raag Bhupali).
    raga: {
        chords: [[146.83, 220.0]],
        dur: 12,
        play(bus, chord, t, dur) {
            pad(bus, [73.42, ...chord, 293.66], t, dur, { level: 0.05, cutoff: 1500, attack: 3, release: 4 });
            // the tanpura's slow re-plucked strings
            [220.0, 293.66, 293.66, 146.83].forEach((f, i) => pluck(bus, f, t + i * 1.2 + 0.3, { level: 0.006, decay: 5, overtone: 0.6 }));
            const sa = 293.66;
            const bhupali = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2]; // Sa Re Ga Pa Dha Sa'
            let at = t + 4 + Math.random() * 2;
            let k = Math.floor(Math.random() * 4);
            while (at < t + dur - 1) {
                k = Math.max(0, Math.min(bhupali.length - 1, k + (Math.random() < 0.5 ? -1 : 1)));
                pluck(bus, sa * bhupali[k], at, { level: 0.011, decay: 3.2, overtone: 0.3 });
                at += 0.9 + Math.random() * 1.6;
            }
        },
    },
};

let themeBus = null;
function startMusic() {
    const theme = THEMES[resolvedTheme()] || THEMES.dreamy;
    const bus = ctx.createGain();
    bus.connect(musicBus);
    themeBus = bus;
    let index = 0;
    const play = () => {
        if (themeBus !== bus) return; // a newer theme took over
        const chord = theme.chords[index % theme.chords.length];
        index++;
        const wait = theme.play(bus, chord, ctx.currentTime + 0.05, theme.dur) ?? theme.dur - 2;
        timers.push(setTimeout(play, wait * 1000));
    };
    play();
}

/** Crossfade to the current theme. */
function restartMusic() {
    if (!ctx) return;
    const old = themeBus;
    if (old) {
        old.gain.setTargetAtTime(0, ctx.currentTime, 1.2);
        setTimeout(() => old.disconnect(), 8000);
    }
    startMusic();
}

function applySettings() {
    if (!ctx) return;
    const t = ctx.currentTime;
    master.gain.setTargetAtTime(settings.enabled ? settings.volume : 0, t, 0.3);
    musicBus.gain.setTargetAtTime(settings.music ? 1 : 0, t, 0.8);
}

function start() {
    if (started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    started = true;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(comp);

    reverb = ctx.createConvolver();
    reverb.buffer = impulse(4.5, 2.6);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    reverb.connect(wet).connect(master);

    musicBus = ctx.createGain();
    musicBus.connect(reverb);
    const dry = ctx.createGain();
    dry.gain.value = 0.4;
    musicBus.connect(dry).connect(master);

    startWind();
    startWater();
    startCrickets();
    startMusic();
    applySettings();
}

/** Call once at app start: audio begins on the first click / key / touch. */
export function initAmbience() {
    const begin = () => {
        if (settings.enabled) start();
        ctx?.resume();
        window.removeEventListener('pointerdown', begin);
        window.removeEventListener('keydown', begin);
    };
    window.addEventListener('pointerdown', begin);
    window.addEventListener('keydown', begin);
    document.addEventListener('visibilitychange', () => {
        if (!ctx) return;
        if (document.hidden) ctx.suspend(); else ctx.resume();
    });
}

export function updateSoundSettings(patch) {
    const themeChanged = patch.theme !== undefined && patch.theme !== settings.theme;
    settings = { ...settings, ...patch };
    if (themeChanged) restartMusic();
    saveSettings(settings);
    if (settings.enabled && !started) start();
    applySettings();
    return settings;
}

/** A small water drop sound (lantern lifting off the lake). */
/**
 * A water droplet. Real drops "bloop" because a tiny air bubble trapped by
 * the impact rings at a pitch that rises as the bubble shrinks (Minnaert
 * resonance); a short splash of noise comes first.
 */
export function playPlip(strength = 1) {
    if (!ctx || !settings.enabled) return;
    const t = ctx.currentTime + 0.005;
    // splash
    const splash = ctx.createBufferSource();
    splash.buffer = dropNoise || (dropNoise = noiseBuffer(0.12));
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 2500 + Math.random() * 2000;
    hp.Q.value = 0.8;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.05 * strength, t);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    splash.connect(hp).connect(sg).connect(master);
    splash.start(t);
    splash.stop(t + 0.1);
    // bubble
    const f0 = (450 + Math.random() * 700) / Math.max(0.5, Math.sqrt(strength));
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, t + 0.008);
    osc.frequency.exponentialRampToValueAtTime(f0 * (2.0 + Math.random()), t + 0.07);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.06 * strength, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09 + 0.05 * strength);
    osc.connect(g).connect(master);
    g.connect(reverb);
    osc.start(t);
    osc.stop(t + 0.2);
}
let dropNoise = null;

/** Distant firework: a soft low thump arriving after `delay` seconds. */
export function playBoom(strength = 1, delay = 0) {
    if (!ctx || !settings.enabled) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(1.6, true);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(380, t);
    lp.frequency.exponentialRampToValueAtTime(90, t + 1.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.22 * strength, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    src.connect(lp).connect(g).connect(master);
    g.connect(reverb);
    src.start(t);
    src.stop(t + 1.6);
}
