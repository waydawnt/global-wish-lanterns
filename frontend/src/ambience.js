// Procedural night ambience with the Web Audio API — no audio files to load.
// Wind, water lapping, distant crickets, an optional soft ambient pad, and a
// water "plip" when a lantern lifts off. Starts on the first user gesture
// (browsers block audio before that).

const STORAGE_KEY = 'gwl-sound';

// theme: 'auto' (festive during festivals, dreamy otherwise) | 'dreamy' | 'festive' | 'raga'
const defaults = { enabled: true, music: true, volume: 0.6, theme: 'auto', carol: 'jingle' };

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
let natureBus = null; // wind, water, crickets
let recordedBus = null; // pre-rendered music
let natureQuiet = false;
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
    src.connect(bp).connect(g).connect(natureBus);
}

function startWater() {
    const src = loopNoise(true);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 650;
    const g = ctx.createGain();
    g.gain.value = 0.0;
    src.connect(lp).connect(g).connect(natureBus);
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
        panner.connect(natureBus);
        const chirp = () => {
            const t0 = ctx.currentTime + 0.02;
            // while the nature sounds are muted, don't spend effort making them
            const pulses = natureQuiet ? 0 : 3 + Math.floor(Math.random() * 2);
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
    if (ctx) {
        restartMusic();
        applySettings();
    }
}

function resolvedTheme() {
    // at Christmas the settings offer carols in place of the other themes
    if (festiveDefault === 'christmas') return 'christmas';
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

// Traditional (public domain) carols as [MIDI note, beats]. `bar` is the
// number of beats per chord, `pickup` the beats before the first chord.
const E = 76, F = 77, G = 79, C = 72, D = 74;
const JINGLE_BELLS = {
    beat: 0.34,
    bells: true,
    notes: [
        [E, 1], [E, 1], [E, 2], [E, 1], [E, 1], [E, 2], [E, 1], [G, 1], [C, 1.5], [D, 0.5], [E, 4],
        [F, 1], [F, 1], [F, 1.5], [F, 0.5], [F, 1], [E, 1], [E, 1], [E, 0.5], [E, 0.5], [E, 1], [D, 1], [D, 1], [E, 1], [D, 2], [G, 2],
        [E, 1], [E, 1], [E, 2], [E, 1], [E, 1], [E, 2], [E, 1], [G, 1], [C, 1.5], [D, 0.5], [E, 4],
        [F, 1], [F, 1], [F, 1.5], [F, 0.5], [F, 1], [E, 1], [E, 1], [E, 0.5], [E, 0.5], [G, 1], [G, 1], [F, 1], [D, 1], [C, 4],
    ],
    bar: 4,
    chords: ['C', 'C', 'C', 'C', 'F', 'C', 'D', 'G', 'C', 'C', 'C', 'C', 'F', 'C', 'G', 'C'],
};
const WE_WISH_YOU = {
    beat: 0.4,
    bells: true,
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
};
const DECK_VERSE = [
    [74, 1.5], [72, 0.5], [71, 1], [69, 1], [67, 1], [69, 1], [71, 1], [67, 1],
    [69, 0.5], [71, 0.5], [72, 0.5], [69, 0.5], [71, 1.5], [69, 0.5], [67, 1], [66, 1], [67, 2],
];
const DECK_THE_HALLS = {
    beat: 0.36,
    bells: true,
    notes: [
        ...DECK_VERSE, ...DECK_VERSE,
        [69, 1.5], [71, 0.5], [72, 1], [69, 1], [71, 1.5], [72, 0.5], [74, 1], [69, 1],
        [71, 0.5], [73, 0.5], [74, 1], [76, 0.5], [78, 0.5], [79, 1], [78, 1], [76, 1], [74, 2],
        ...DECK_VERSE,
    ],
    bar: 4,
    chords: ['G', 'G', 'D', 'G', 'G', 'G', 'D', 'G', 'D', 'G', 'E', 'D', 'G', 'G', 'D', 'G'],
};
const SILENT_PHRASE = [[81, 2], [81, 1], [84, 1.5], [83, 0.5], [81, 1], [79, 1.5], [81, 0.5], [79, 1], [76, 3]];
const SILENT_NIGHT = {
    beat: 0.5,
    notes: [
        [79, 1.5], [81, 0.5], [79, 1], [76, 3], [79, 1.5], [81, 0.5], [79, 1], [76, 3],
        [86, 2], [86, 1], [83, 3], [84, 2], [84, 1], [79, 3],
        ...SILENT_PHRASE, ...SILENT_PHRASE,
        [86, 2], [86, 1], [89, 1.5], [86, 0.5], [83, 1], [84, 3], [88, 3],
        [84, 1.5], [79, 0.5], [76, 1], [79, 1.5], [77, 0.5], [74, 1], [72, 3],
    ],
    bar: 3,
    chords: ['C', 'C', 'C', 'C', 'G', 'G', 'C', 'C', 'F', 'F', 'C', 'C', 'F', 'F', 'C', 'C', 'G', 'G', 'C', 'C', 'C', 'G', 'C'],
};
const JOY_TO_THE_WORLD = {
    beat: 0.55,
    bells: true,
    notes: [
        [84, 1], [83, 0.75], [81, 0.25], [79, 1.5], [77, 0.5], [76, 1], [74, 1], [72, 1.5], [79, 0.5],
        [81, 1.5], [81, 0.5], [83, 1.5], [83, 0.5], [84, 1.5],
        [84, 0.5], [84, 0.5], [83, 0.5], [81, 0.5], [79, 0.5], [79, 0.75], [77, 0.25], [76, 0.5],
        [84, 0.5], [84, 0.5], [83, 0.5], [81, 0.5], [79, 0.5], [79, 0.75], [77, 0.25], [76, 0.5],
        [76, 0.5], [76, 0.5], [76, 0.5], [76, 0.5], [76, 0.25], [77, 0.25], [79, 1.5], [77, 0.25], [76, 0.25],
        [74, 0.5], [74, 0.5], [74, 0.5], [74, 0.25], [76, 0.25], [77, 1.5], [76, 0.25], [74, 0.25],
        [72, 0.5], [84, 1], [81, 0.5], [79, 0.75], [77, 0.25], [76, 0.5], [77, 0.5], [76, 1], [74, 1], [72, 4],
    ],
    bar: 4,
    chords: ['C', 'G', 'F', 'C', 'C', 'C', 'G', 'C', 'G', 'C'],
};
/** The carols offered in settings; the chosen one loops. */
export const CAROLS = [
    { id: 'jingle', label: 'Jingle Bells', song: JINGLE_BELLS },
    { id: 'wewish', label: 'We Wish You', song: WE_WISH_YOU },
    { id: 'deck', label: 'Deck the Halls', song: DECK_THE_HALLS },
    { id: 'silent', label: 'Silent Night', song: SILENT_NIGHT },
    { id: 'joy', label: 'Joy to the World', song: JOY_TO_THE_WORLD },
];
const CHORDS = {
    C: [130.81, 196.0, 329.63], F: [87.31, 174.61, 261.63], G: [98.0, 196.0, 293.66],
    D: [73.42, 185.0, 293.66], A: [110.0, 220.0, 277.18], B: [123.47, 185.0, 293.66], E: [82.41, 196.0, 329.63],
};

const carolCache = {}; // id -> Promise<AudioBuffer>

/** Render one pass of a carol (with its reverb) into a loopable buffer. */
async function renderCarol({ beat, notes, bar, chords, pickup = 0, bells }) {
    const rate = 24000; // plenty for a music box, and quick to render
    const tail = 5;     // seconds for the last notes to ring out
    const length = notes.reduce((sum, [, beats]) => sum + beats * beat, 0);
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const offline = new Offline(2, Math.ceil((length + tail) * rate), rate);

    // The instruments below build on `ctx`, so point it at the offline
    // context while the notes are laid out (all of this is synchronous).
    const live = ctx;
    ctx = offline;
    try {
        const bus = offline.createGain();
        const dry = offline.createGain();
        dry.gain.value = 0.4;
        bus.connect(dry).connect(offline.destination);
        const room = offline.createConvolver();
        room.buffer = impulse(4.5, 2.6);
        const wet = offline.createGain();
        wet.gain.value = 0.55;
        bus.connect(room).connect(wet).connect(offline.destination);

        let at = 0;
        for (const [midi, beats] of notes) {
            pluck(bus, 440 * Math.pow(2, (midi - 69) / 12), at, { level: 0.016, decay: 1.9, overtone: 0.45 });
            at += beats * beat;
        }
        const first = pickup * beat;
        chords.forEach((name, i) => {
            pad(bus, CHORDS[name], first + i * bar * beat, bar * beat, { level: 0.022, cutoff: 1100, attack: 0.25, release: 0.5 });
        });
        if (bells) {
            for (let b = 0; first + b * beat < length; b++) jingle(bus, first + b * beat, b % 2 ? 0.001 : 0.0018);
        }
    } finally {
        ctx = live;
    }

    const rendered = await offline.startRendering();
    // fold the ringing tail back onto the start, so the repeat is seamless
    const frames = Math.round(length * rate);
    const loop = live.createBuffer(2, frames, rate);
    for (let c = 0; c < 2; c++) {
        const all = rendered.getChannelData(c);
        const out = loop.getChannelData(c);
        out.set(all.subarray(0, frames));
        for (let i = frames; i < all.length; i++) out[(i - frames) % frames] += all[i];
    }
    return loop;
}

const THEMES = {
    // One music-box carol on a seamless loop. It is rendered to a recording
    // first: synthesising hundreds of notes live makes phones stutter.
    christmas: {
        async loop(bus) {
            const carol = CAROLS.find(c => c.id === settings.carol) || CAROLS[0];
            carolCache[carol.id] ||= renderCarol(carol.song);
            let buffer;
            try {
                buffer = await carolCache[carol.id];
            } catch (err) {
                delete carolCache[carol.id];
                console.warn('Could not prepare the carol:', err);
                return;
            }
            if (themeBus !== bus) return; // another song was picked meanwhile
            bus.source = ctx.createBufferSource();
            bus.source.buffer = buffer;
            bus.source.loop = true;
            bus.source.connect(bus);
            bus.source.start();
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
    // a recording already has its reverb, so it skips the live one
    bus.connect(theme.loop ? recordedBus : musicBus);
    themeBus = bus;
    if (theme.loop) {
        theme.loop(bus);
        return;
    }
    let index = 0;
    const play = () => {
        if (themeBus !== bus) return; // a newer theme took over
        if (ctx.state === 'suspended' && index > 0) {
            timers.push(setTimeout(play, 1000));
            return;
        }
        const chord = theme.chords[index % theme.chords.length];
        index++;
        const wait = theme.play(bus, chord, ctx.currentTime + 0.05, theme.dur) ?? theme.dur - 2;
        timers.push(setTimeout(play, wait * 1000));
    };
    play();
}

/** Crossfade to the current theme. */
function restartMusic(fade = 1.2) {
    if (!ctx) return;
    const old = themeBus;
    if (old) {
        old.gain.setTargetAtTime(0, ctx.currentTime, fade);
        setTimeout(() => { old.source?.stop(); old.disconnect(); }, 8000);
    }
    startMusic();
}

function applySettings() {
    if (!ctx) return;
    const t = ctx.currentTime;
    master.gain.setTargetAtTime(settings.enabled ? settings.volume : 0, t, 0.3);
    musicBus.gain.setTargetAtTime(settings.music ? 1 : 0, t, 0.8);
    recordedBus.gain.setTargetAtTime(settings.music ? 1 : 0, t, 0.8);
    // The carols play on their own: wind, water and crickets would muddy them
    // (and there are no crickets on a frozen lake).
    const carols = settings.music && resolvedTheme() === 'christmas';
    natureBus.gain.setTargetAtTime(carols ? 0 : 1, t, 0.5);
    natureQuiet = carols;
}

function start() {
    if (started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    started = true;
    // a larger audio buffer rides out busy moments in the 3D scene without crackling
    ctx = new AC({ latencyHint: 'balanced' });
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

    natureBus = ctx.createGain();
    natureBus.connect(master);
    recordedBus = ctx.createGain();
    recordedBus.connect(master);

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
    const carolChanged = patch.carol !== undefined && patch.carol !== settings.carol;
    settings = { ...settings, ...patch };
    if (themeChanged) restartMusic();
    else if (carolChanged) restartMusic(0.15); // quick, so two tunes never clash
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
