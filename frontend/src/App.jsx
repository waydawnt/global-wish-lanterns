import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { HashRouter as Router, Routes, Route } from 'react-router-dom';
import { io } from 'socket.io-client';
import { API_URL } from './config';
import { attachSocket, markSent } from './wishStore';
import { resolveTier, getQualityPreference, setQualityPreference, TIERS, TIER_ORDER } from './scene/quality';
import { initAmbience, getSoundSettings, updateSoundSettings } from './ambience';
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

function makeNonce() {
    return Math.random().toString(36).slice(2, 12).padEnd(8, '0');
}

function getCameraPreference() {
    try { return localStorage.getItem(CAMERA_KEY) === 'free' ? 'free' : 'shore'; } catch { return 'shore'; }
}

function Toggle({ checked, onChange, children }) {
    return (
        <label className="settings-toggle">
            <span>{children}</span>
            <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
            <span className="switch" aria-hidden="true" />
        </label>
    );
}

function SettingsMenu({ preference, onQuality, stats, cameraMode, onCameraMode, sound, onSound }) {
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
                        {cameraMode === 'free' ? 'Drag to orbit · right-drag to move · scroll to zoom' : 'Drag to look around · scroll to zoom'}
                    </div>

                    <div className="quality-title">Sound</div>
                    <Toggle checked={sound.enabled} onChange={(v) => onSound({ enabled: v })}>Nature sounds</Toggle>
                    <Toggle checked={sound.music} onChange={(v) => onSound({ music: v })}>Soft music</Toggle>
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
                            {stats.fps} fps · {stats.dpr.toFixed(2)}× res · {stats.lanterns} lanterns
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
    const lastRelease = useRef(0);
    const toastTimer = useRef(0);

    const showToast = useCallback((text) => {
        setToast(text);
        clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(''), 5000);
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

    // --- Lantern maker: the lantern waits on the pier while you design it.
    const openMaker = () => {
        setMakerError('');
        setSelectedWish(null);
        setMaking(true);
        worldApi.current?.enterComposer(style, author);
    };

    const closeMaker = useCallback(() => {
        setMaking(false);
        worldApi.current?.cancelComposer();
    }, []);

    const changeStyle = (next) => {
        setStyle(next);
        try { localStorage.setItem(STYLE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
        worldApi.current?.updateComposer(next, author);
    };

    const changeAuthor = (name) => {
        setAuthor(name);
        worldApi.current?.updateComposer(style, name);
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
        const name = author.trim() || 'Anonymous';
        markSent(text, nonce);
        socket.emit('send_wish', { message: text, author: name, style, nonce });
        worldApi.current?.releaseComposer({ message: text, author: name, style, createdAt: new Date().toISOString() });
        setMaking(false);
        setMessage('');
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
            <div className={`loading-screen ${isLoading ? 'visible' : 'hidden'}`}>
                <h1 className="glowing-text">Lighting the lanterns...</h1>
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
                    apiRef={worldApi}
                />
            </Suspense>

            {!isLoading && (
                <div className="ui-container">
                    <div className="top-bar">
                        <div className="lantern-count">
                            Global Wishes: {lanternCount}
                        </div>
                        {festival && (
                            <div className="festival-greeting">
                                <span aria-hidden="true">{festival.icon}</span> {festival.greeting}
                            </div>
                        )}
                    </div>

                    {!making && (
                        <button className="make-wish-btn" onClick={openMaker}>
                            <span aria-hidden="true">🏮</span> Make a wish
                        </button>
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
                />
            )}

            {toast && <div className="toast" role="status">{toast}</div>}

            {selectedWish && (
                <div className="popup-overlay" onClick={() => setSelectedWish(null)}>
                    <div className="popup-box" onClick={(e) => e.stopPropagation()}>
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
