// Procedural night ambience with the Web Audio API — no audio files to load.
// Wind, water lapping, distant crickets, an optional soft ambient pad, and a
// water "plip" when a lantern lifts off. Starts on the first user gesture
// (browsers block audio before that).

const STORAGE_KEY = 'gwl-sound';

const defaults = { enabled: true, music: true, volume: 0.6 };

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
const CHORDS = [
    [146.83, 220.0, 329.63, 440.0],   // D  A  E  A   (Dadd9 feel)
    [123.47, 185.0, 293.66, 369.99],  // B  F# D  F#  (Bm)
    [98.0, 196.0, 293.66, 369.99],    // G  G  D  F#  (Gmaj7)
    [110.0, 164.81, 277.18, 329.63],  // A  E  C# E   (A)
];

function startMusic() {
    let index = 0;
    const play = () => {
        const chord = CHORDS[index % CHORDS.length];
        index++;
        const t = ctx.currentTime;
        const dur = 14;
        chord.forEach((f, i) => {
            const osc = ctx.createOscillator();
            osc.type = i === 0 ? 'sine' : 'triangle';
            osc.frequency.value = f;
            osc.detune.value = (Math.random() - 0.5) * 8;
            const lp = ctx.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.value = 900;
            const g = ctx.createGain();
            const level = (i === 0 ? 0.05 : 0.022) / chord.length * 2;
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(level, t + 5);
            g.gain.setValueAtTime(level, t + dur - 5);
            g.gain.linearRampToValueAtTime(0, t + dur + 3);
            osc.connect(lp).connect(g).connect(musicBus);
            osc.start(t);
            osc.stop(t + dur + 3.5);
        });
        // a sparse high bell note now and then
        if (Math.random() < 0.6) {
            const bt = t + 3 + Math.random() * 6;
            const osc = ctx.createOscillator();
            osc.frequency.value = chord[2] * 2;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0, bt);
            g.gain.linearRampToValueAtTime(0.012, bt + 0.02);
            g.gain.exponentialRampToValueAtTime(0.0001, bt + 4);
            osc.connect(g).connect(musicBus);
            osc.start(bt);
            osc.stop(bt + 4.2);
        }
        timers.push(setTimeout(play, (dur - 2) * 1000));
    };
    play();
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
    settings = { ...settings, ...patch };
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

// Hand moving through water: a swishing noise loop whose loudness and
// brightness follow the hand speed, plus bubbles (called by the scene).
let stir = null;
export function setStir(level) {
    if (!ctx || !settings.enabled) return;
    if (!stir) {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer(3);
        src.loop = true;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 0.9;
        bp.frequency.value = 500;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2200;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        src.connect(bp).connect(lp).connect(gain).connect(master);
        gain.connect(reverb);
        src.start();
        stir = { bp, gain };
    }
    const t = ctx.currentTime;
    const l = Math.min(1, Math.max(0, level));
    stir.gain.gain.setTargetAtTime(0.09 * l, t, 0.08);
    stir.bp.frequency.setTargetAtTime(350 + 900 * l, t, 0.1);
}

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
