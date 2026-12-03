import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { HashRouter as Router, Routes, Route } from 'react-router-dom';
import { io } from 'socket.io-client';
import { API_URL } from './config';
import { attachSocket, markSent } from './wishStore';
import { resolveTier, getQualityPreference, setQualityPreference, TIERS, TIER_ORDER } from './scene/quality';
import { initAmbience, getSoundSettings, updateSoundSettings } from './ambience';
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

    useEffect(() => {
        const onRejected = (warningMessage) => alert(warningMessage);
        const onTotal = (total) => setLanternCount(total);
        const onNew = () => setLanternCount(c => c + 1);
        socket.on('wish_rejected', onRejected);
        socket.on('total_count', onTotal);
        socket.on('new_wish', onNew);
        socket.connect();
        return () => {
            socket.off('wish_rejected', onRejected);
            socket.off('total_count', onTotal);
            socket.off('new_wish', onNew);
        };
    }, []);

    const handleSubmit = (e) => {
        e.preventDefault();
        if (message.trim() === "") return;
        markSent(message);
        socket.emit('send_wish', { message, author: author || "Anonymous" });
        setMessage("");
        setAuthor("");
    };

    const changeQuality = (pref) => {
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
                    onLanternClick={handleLanternClick}
                    onLoaded={handleLoaded}
                    onStats={setStats}
                />
            </Suspense>

            {!isLoading && (
                <div className="ui-container">
                    <div className="lantern-count">
                        Global Wishes: {lanternCount}
                    </div>

                    <form className="wish-form" onSubmit={handleSubmit}>
                        <input
                            type="text"
                            maxLength={40}
                            placeholder="Your Name (Optional)"
                            value={author}
                            onChange={(e) => setAuthor(e.target.value)}
                            className="input-author"
                        />
                        <input
                            type="text"
                            maxLength={300}
                            placeholder="Type your wish..."
                            value={message}
                            onChange={(e) => setMessage(e.target.value)}
                            className="input-message"
                            required
                        />
                        <button type="submit" className="submit-btn">Release Lantern</button>
                    </form>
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
