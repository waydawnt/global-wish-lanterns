import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { HashRouter as Router, Routes, Route } from 'react-router-dom';
import { io } from 'socket.io-client';
import { API_URL } from './config';
import { attachSocket, markSent, subscribe } from './wishStore';
import { resolveTier, getQualityPreference, setQualityPreference, TIERS, TIER_ORDER } from './scene/quality';
import { initAmbience, getSoundSettings, updateSoundSettings, setFestiveDefault, MUSIC_THEMES, CAROLS } from './ambience';
import { DEFAULT_STYLE, normalizeStyle } from './lanternStyles';
import { getActiveFestival } from './festivals';
import LanternMaker from './components/LanternMaker';
import './App.css';

// The 3D engine and the admin page load as separate chunks, so the loading
// screen appears instantly.
const LakeScene = lazy(() => import('./components/LakeScene'));
const AdminDashboard = lazy(() => import('./components/AdminDashboard'));

const socket = io(API_URL, { autoConnect: false });
attachSocket(socket);
initAmbience();

function formatWish(wish) {
    const when = new Date(wish.createdAt || Date.now()).toLocaleString(undefined, {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
    });
    return { message: wish.message || 'A silent wish...', author: wish.author || 'Anonymous', when };
}

const CAMERA_KEY = 'gwl-camera';
const STYLE_KEY = 'gwl-style';
const COOLDOWN_MS = 30 * 1000; // matches the server

function getSavedStyle() {
    try { return normalizeStyle(JSON.parse(localStorage.getItem(STYLE_KEY))); } catch { return { ...DEFAULT_STYLE }; }
}

const MINE_KEY = 'gwl-mine';
function getMine() {
    try { return JSON.parse(localStorage.getItem(MINE_KEY)) || []; } catch { return []; }
}
function saveMine(id) {
    const list = getMine().filter(x => x !== id);
    list.push(id);
    try { localStorage.setItem(MINE_KEY, JSON.stringify(list.slice(-20))); } catch { /* ignore */ }
}
function shareLink(id) {
    return `${window.location.origin}${window.location.pathname}?w=${id}`;
}
function sharedLanternId() {
    try {
        const id = new URLSearchParams(window.location.search).get('w');
        return id && /^[a-f0-9]{24}$/i.test(id) ? id : null;
    } catch { return null; }
}
async function fetchWish(id) {
    const res = await fetch(`${API_URL}/api/wishes/${id}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { ...(await res.json()), _id: id };
}

async function fetchJson(path) {
    const res = await fetch(`${API_URL}${path}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

// Lanterns released together: remembered for the anniversary.
const TOGETHER_KEY = 'gwl-together';
function getTogether() {
    try { return JSON.parse(localStorage.getItem(TOGETHER_KEY)) || []; } catch { return []; }
}
function saveTogether(entry) {
    const list = getTogether().filter(x => x.id !== entry.id);
    list.push(entry);
    try { localStorage.setItem(TOGETHER_KEY, JSON.stringify(list.slice(-20))); } catch { /* ignore */ }
}
/** Lanterns released together on this day in an earlier year. */
function anniversariesToday(now = new Date()) {
    return getTogether().filter(e => {
        const d = new Date(e.date);
        return d.getMonth() === now.getMonth() && d.getDate() === now.getDate() && d.getFullYear() < now.getFullYear();
    });
}

/** A yearly calendar reminder (.ics) pointing back at the lantern. */
function downloadReminder(entry) {
    const d = new Date(entry.date);
    const next = new Date(d.getFullYear() + 1, d.getMonth(), d.getDate());
    const ymd = (x) => `${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, '0')}${String(x.getDate()).padStart(2, '0')}`;
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const url = shareLink(entry.id);
    const esc = (t) => t.replace(/[\\;,]/g, (c) => `\\${c}`);
    const ics = [
        'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Global Wishes//Lantern anniversary//EN',
        'BEGIN:VEVENT',
        `UID:${entry.id}@globalwishes.in`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${ymd(next)}`,
        'RRULE:FREQ=YEARLY',
        `SUMMARY:${esc(`Our lantern 💞 ${entry.names}`)}`,
        `DESCRIPTION:${esc(`On ${d.toLocaleDateString()} you released a lantern together. It is still floating: ${url}`)}`,
        `URL:${url}`,
        'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    a.download = 'our-lantern.ics';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function makeNonce() {
    return Math.random().toString(36).slice(2, 12).padEnd(8, '0');
}

function getCameraPreference() {
    try { return localStorage.getItem(CAMERA_KEY) === 'free' ? 'free' : 'shore'; } catch { return 'shore'; }
}

const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

function Toggle({ checked, onChange, children }) {
    return (
        <label className="settings-toggle">
            <span>{children}</span>
            <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
            <span className="switch" aria-hidden="true" />
        </label>
    );
}

function SettingsMenu({ preference, onQuality, stats, cameraMode, onCameraMode, sound, onSound, christmas }) {
    const [open, setOpen] = useState(false);
    return (
        <div className="quality-menu">
            <button className="quality-toggle" onClick={() => setOpen(!open)} aria-label="Settings">⚙</button>
            {open && (
                <div className="quality-panel">
                    <div className="quality-title">View</div>
                    <Toggle checked={cameraMode === 'free'} onChange={(v) => onCameraMode(v ? 'free' : 'shore')}>
                        Free camera
                    </Toggle>
                    <div className="settings-hint">
                        {TOUCH
                            ? (cameraMode === 'free' ? 'Drag to orbit · two fingers to move and zoom' : 'Drag to look around')
                            : (cameraMode === 'free' ? 'Drag to orbit · right-drag to move · scroll to zoom' : 'Drag to look around · scroll to zoom')}
                    </div>

                    <div className="quality-title">Sound</div>
                    <Toggle checked={sound.enabled} onChange={(v) => onSound({ enabled: v })}>Nature sounds</Toggle>
                    <Toggle checked={sound.music} onChange={(v) => onSound({ music: v })}>Soft music</Toggle>
                    {sound.music && (() => {
                        // at Christmas, pick a carol; otherwise a music theme
                        const options = christmas ? CAROLS : MUSIC_THEMES;
                        const key = christmas ? 'carol' : 'theme';
                        const current = sound[key] || options[0].id;
                        return (
                            <div className="theme-chips" role="radiogroup" aria-label={christmas ? 'Christmas song' : 'Music'}>
                                {options.map(o => (
                                    <button
                                        key={o.id}
                                        type="button"
                                        role="radio"
                                        aria-checked={current === o.id}
                                        className={`chip ${current === o.id ? 'selected' : ''}`}
                                        onClick={() => onSound({ [key]: o.id })}
                                    >
                                        {o.label}
                                    </button>
                                ))}
                            </div>
                        );
                    })()}
                    <input
                        className="settings-slider"
                        type="range" min="0" max="1" step="0.05"
                        value={sound.volume}
                        onChange={(e) => onSound({ volume: Number(e.target.value) })}
                        aria-label="Volume"
                    />

                    <div className="quality-title">Graphics</div>
                    {['auto', ...TIER_ORDER].map(name => (
                        <label key={name} className="quality-option">
                            <input
                                type="radio"
                                name="quality"
                                checked={preference === name}
                                onChange={() => onQuality(name)}
                            />
                            {name === 'auto' ? 'Auto' : TIERS[name].label}
                            {name === 'auto' && stats && preference === 'auto' ? ` (${TIERS[stats.tier].label})` : ''}
                        </label>
                    ))}
                    {stats && (
                        <div className="quality-stats">
                            {stats.fps} fps · {stats.dpr.toFixed(2)}× res
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

function MainWorld() {
    const [isLoading, setIsLoading] = useState(true);
    const [lanternCount, setLanternCount] = useState(0);
    const [message, setMessage] = useState("");
    const [author, setAuthor] = useState("");
    const [selectedWish, setSelectedWish] = useState(null);
    // On phones the tap that opens a wish also sends a click to whatever is
    // now under the finger. Only a press that *starts* on the backdrop closes it.
    const backdropPressed = useRef(false);
    const [preference, setPreference] = useState(getQualityPreference);
    const [tier, setTier] = useState(() => resolveTier());
    const [stats, setStats] = useState(null);
    const [cameraMode, setCameraMode] = useState(getCameraPreference);
    const [sound, setSound] = useState(getSoundSettings);
    const [making, setMaking] = useState(false);
    const [festival] = useState(() => getActiveFestival());
    const [style, setStyle] = useState(getSavedStyle);
    const [makerError, setMakerError] = useState('');
    const [toast, setToast] = useState('');
    const worldApi = useRef(null);
    const [together, setTogether] = useState(false);
    const [partner, setPartner] = useState('');
    const [following, setFollowing] = useState(false);
    const [hasOwn, setHasOwn] = useState(() => getMine().length > 0);
    const [lastOwnId, setLastOwnId] = useState(() => getMine().slice(-1)[0] || null);
    const [lastTogether, setLastTogether] = useState(() => {
        const last = getTogether().slice(-1)[0];
        return last && last.id === getMine().slice(-1)[0] ? last : null;
    });
    const [nightWish, setNightWish] = useState(null);
    const pendingTogether = useRef(null);
    const lastRelease = useRef(0);
    const toastTimer = useRef(0);

    const showToast = useCallback((text, ms = 5000) => {
        setToast(text);
        clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(''), ms);
    }, []);

    useEffect(() => {
        const onRejected = (warningMessage) => showToast(warningMessage);
        const onNotice = (text) => showToast(text);
        const onTotal = (total) => setLanternCount(total);
        const onNew = () => setLanternCount(c => c + 1);
        socket.on('wish_rejected', onRejected);
        socket.on('wish_notice', onNotice);
        socket.on('total_count', onTotal);
        socket.on('new_wish', onNew);
        socket.connect();
        return () => {
            socket.off('wish_rejected', onRejected);
            socket.off('wish_notice', onNotice);
            socket.off('total_count', onTotal);
            socket.off('new_wish', onNew);
        };
    }, [showToast]);

    // Remember your own lanterns (by id) so you can find and share them later.
    useEffect(() => subscribe((event) => {
        if (event.type === 'add' && event.own && event.wish?._id) {
            saveMine(event.wish._id);
            setLastOwnId(event.wish._id);
            const t = pendingTogether.current;
            pendingTogether.current = null;
            if (t) {
                const entry = { ...t, id: event.wish._id };
                saveTogether(entry);
                setLastTogether(entry);
            } else {
                setLastTogether(null);
            }
        }
    }), []);

    useEffect(() => { setFestiveDefault(festival ? festival.music || 'festive' : null); }, [festival]);

    // Once the scene is up: bring back your recent lanterns, and if this page
    // was opened from a shared link, release that lantern in front of you.
    useEffect(() => {
        if (isLoading) return;
        let cancelled = false;
        (async () => {
            for (const id of getMine().slice(-3)) {
                try {
                    const wish = await fetchWish(id);
                    if (!cancelled) worldApi.current?.addMine(wish);
                } catch { /* deleted or offline: skip */ }
            }
            // the wish of the night (chosen by the admin)
            fetchJson('/api/featured').then((wish) => {
                if (cancelled || !wish) return;
                setNightWish(wish);
                worldApi.current?.setWishOfNight(wish);
            }).catch(() => { /* offline: skip */ });

            const shared = sharedLanternId();
            // a lantern released together, a year (or more) ago today
            const anniversary = !shared && anniversariesToday().slice(-1)[0];
            if (anniversary) {
                try {
                    const wish = await fetchWish(anniversary.id);
                    if (cancelled) return;
                    worldApi.current?.addMine(wish);
                    const years = new Date().getFullYear() - new Date(anniversary.date).getFullYear();
                    showToast(`${years === 1 ? 'One year' : `${years} years`} ago today, ${anniversary.names} released this lantern together 💞 It is still floating.`, 10000);
                    setTimeout(() => worldApi.current?.followWish(anniversary.id), 1500);
                } catch { /* deleted or offline */ }
            }
            if (shared) {
                try {
                    const wish = await fetchWish(shared);
                    if (cancelled) return;
                    worldApi.current?.addFeatured(wish);
                    showToast(`A lantern from ${wish.author || 'someone'} 🏮 Tap it to read their wish.`);
                } catch {
                    showToast('That lantern could not be found.');
                }
            }
        })();
        return () => { cancelled = true; };
    }, [isLoading, tier, showToast]);

    // Esc stops following a lantern.
    useEffect(() => {
        if (!following) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') worldApi.current?.stopFollow(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [following]);

    const names = (a = author, p = partner, t = together) => (t ? { name: a, partner: p } : a);

    const toggleFollow = () => {
        if (following) worldApi.current?.stopFollow();
        else if (!worldApi.current?.followOwn()) {
            showToast(making ? 'Release your lantern first, then you can follow it.' : 'Your lantern is just lifting off. Try again in a moment.');
        }
    };

    const share = async () => {
        if (!lastOwnId) return;
        const url = shareLink(lastOwnId);
        try {
            if (navigator.share) {
                await navigator.share({ title: 'A lantern for you', text: 'I released a lantern for you 🏮', url });
            } else {
                await navigator.clipboard.writeText(url);
                showToast('Link copied: send it so they can watch your lantern rise.');
            }
        } catch { /* share sheet dismissed */ }
    };

    // --- Lantern maker: the lantern waits on the pier while you design it.
    const openMaker = () => {
        setMakerError('');
        setSelectedWish(null);
        setMaking(true);
        worldApi.current?.enterComposer(style, names());
    };

    const toggleTogether = (on) => {
        setTogether(on);
        let next = style;
        if (on && style.shape !== 'twin') next = { ...style, shape: 'twin' };
        if (next !== style) {
            setStyle(next);
            try { localStorage.setItem(STYLE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
        }
        worldApi.current?.updateComposer(next, names(author, partner, on));
    };

    const changePartner = (p) => {
        setPartner(p);
        worldApi.current?.updateComposer(style, names(author, p));
    };

    const closeMaker = useCallback(() => {
        setMaking(false);
        worldApi.current?.cancelComposer();
    }, []);

    const changeStyle = (next) => {
        setStyle(next);
        try { localStorage.setItem(STYLE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
        worldApi.current?.updateComposer(next, names());
    };

    const changeAuthor = (name) => {
        setAuthor(name);
        worldApi.current?.updateComposer(style, names(name));
    };

    const release = () => {
        const text = message.trim();
        if (text.length < 5) {
            setMakerError('Your wish needs at least 5 characters.');
            return;
        }
        const wait = Math.ceil((COOLDOWN_MS - (Date.now() - lastRelease.current)) / 1000);
        if (wait > 0) {
            setMakerError(`Take a deep breath… you can release another lantern in ${wait}s.`);
            return;
        }
        lastRelease.current = Date.now();
        const nonce = makeNonce();
        const a = author.trim();
        const p = together ? partner.trim() : '';
        const name = (a && p ? `${a} & ${p}` : a || p || 'Anonymous').slice(0, 40);
        markSent(text, nonce);
        socket.emit('send_wish', { message: text, author: name, style, nonce });
        pendingTogether.current = together && a && p ? { names: `${a} & ${p}`, date: new Date().toISOString() } : null;
        // "your wish is not alone": once the lantern is up, say who else is out tonight
        setTimeout(async () => {
            try {
                const st = await fetchJson('/api/stats/recent');
                const others = Math.max(0, st.lastHour - 1);
                if (others > 0) {
                    showToast(`You are not alone 🏮 ${others} other lantern${others === 1 ? '' : 's'} rose in the last hour.`, 8000);
                } else if (st.lastDay > 1) {
                    showToast(`You are not alone 🏮 ${st.lastDay - 1} other lanterns rose today.`, 8000);
                }
            } catch { /* offline: skip */ }
        }, 9000);
        worldApi.current?.releaseComposer({ message: text, author: name, style, createdAt: new Date().toISOString() });
        try { navigator.vibrate?.(25); } catch { /* not supported */ } // a soft tick as it lights
        setMaking(false);
        setMessage('');
        setHasOwn(true);
    };

    const changeQuality = (pref) => {
        setMaking(false);
        setQualityPreference(pref);
        setPreference(pref);
        setTier(resolveTier(pref));
    };

    const changeCameraMode = (mode) => {
        try { localStorage.setItem(CAMERA_KEY, mode); } catch { /* ignore */ }
        setCameraMode(mode);
    };

    const changeSound = (patch) => setSound(updateSoundSettings(patch));

    const handleLanternClick = useCallback((wish) => setSelectedWish(formatWish(wish)), []);
    const handleLoaded = useCallback(() => setIsLoading(false), []);

    return (
        <div className="App">
            {/* for search engines and screen readers: what this page is */}
            <div className="sr-only">
                <h1>Global Wishes: release a wish lantern online</h1>
                <p>Write a wish, light a sky lantern and watch it float over a moonlit lake. Tap any lantern to read a wish from someone else in the world.</p>
            </div>

            <div className={`loading-screen ${isLoading ? 'visible' : 'hidden'}`}>
                <p className="glowing-text">Lighting the lanterns...</p>
            </div>

            <Suspense fallback={null}>
                <LakeScene
                    key={tier.name}
                    tier={tier}
                    cameraMode={cameraMode}
                    festival={festival}
                    onLanternClick={handleLanternClick}
                    onLoaded={handleLoaded}
                    onStats={setStats}
                    onFollowChange={setFollowing}
                    apiRef={worldApi}
                />
            </Suspense>

            {!isLoading && (
                <div className="ui-container">
                    <div className="top-bar">
                        <div className="lantern-count">
                            Global Wishes: {lanternCount}
                        </div>
                        {nightWish && !making && (
                            <button
                                className="chip-btn night-chip"
                                onClick={() => {
                                    worldApi.current?.followWishOfNight();
                                    setTimeout(() => setSelectedWish({ ...formatWish(nightWish), night: true }), 2200);
                                }}
                            >
                                ✨ Wish of the night
                            </button>
                        )}
                        {festival && (
                            <div className="festival-greeting">
                                <span aria-hidden="true">{festival.icon}</span> {festival.greeting}
                            </div>
                        )}
                    </div>

                    {!making && (
                        <div className="bottom-bar">
                            {!following && (
                                <button className="make-wish-btn" onClick={openMaker}>
                                    <span aria-hidden="true">🏮</span> Make a wish
                                </button>
                            )}
                            {hasOwn && (
                                <div className="own-actions">
                                    <button className={`chip-btn ${following ? 'on' : ''}`} onClick={toggleFollow}>
                                        {following ? '✕ Stop following' : '🏮 Follow my lantern'}
                                    </button>
                                    {lastOwnId && !following && (
                                        <button className="chip-btn" onClick={share}>🔗 Share</button>
                                    )}
                                    {lastTogether && !following && (
                                        <button
                                            className="chip-btn"
                                            onClick={() => { downloadReminder(lastTogether); showToast('Add it to your calendar: next year it will bring you back to your lantern 💞'); }}
                                            title="A yearly reminder to visit your lantern together"
                                        >
                                            📅 Next year
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {!isLoading && (
                <SettingsMenu
                    preference={preference}
                    onQuality={changeQuality}
                    stats={stats}
                    cameraMode={cameraMode}
                    onCameraMode={changeCameraMode}
                    sound={sound}
                    onSound={changeSound}
                    christmas={festival?.music === 'christmas'}
                />
            )}

            {!isLoading && making && (
                <LanternMaker
                    style={style}
                    onStyle={changeStyle}
                    author={author}
                    onAuthor={changeAuthor}
                    message={message}
                    onMessage={(m) => { setMessage(m); setMakerError(''); }}
                    error={makerError}
                    onRelease={release}
                    onClose={closeMaker}
                    festival={festival}
                    together={together}
                    onTogether={toggleTogether}
                    partner={partner}
                    onPartner={changePartner}
                />
            )}

            {toast && <div className="toast" role="status">{toast}</div>}

            {selectedWish && (
                <div
                    className="popup-overlay"
                    onPointerDown={(e) => { backdropPressed.current = e.target === e.currentTarget; }}
                    onClick={() => {
                        if (!backdropPressed.current) return;
                        backdropPressed.current = false;
                        setSelectedWish(null);
                    }}
                >
                    <div className="popup-box" onClick={(e) => e.stopPropagation()}>
                        {selectedWish.night && <p className="popup-kicker">✨ Wish of the night</p>}
                        <p className="popup-message">“{selectedWish.message}”</p>
                        <p className="popup-author">— {selectedWish.author}</p>
                        <p className="popup-when">{selectedWish.when}</p>
                        <button onClick={() => setSelectedWish(null)} className="close-btn">Close</button>
                    </div>
                </div>
            )}
        </div>
    );
}

function App() {
    return (
        <Router>
            <Suspense fallback={null}>
                <Routes>
                    <Route path="/" element={<MainWorld />} />
                    <Route path="/admin" element={<AdminDashboard />} />
                </Routes>
            </Suspense>
        </Router>
    );
}

export default App;
