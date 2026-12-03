import { useEffect, useRef } from 'react';
import { SHAPES, PAPERS, PATTERNS, FLAMES, randomStyle } from '../lanternStyles';

const sameStyle = (a, b) => a.shape === b.shape && a.paper === b.paper && a.pattern === b.pattern && a.flame === b.flame;

const SHAPE_ICONS = { classic: '🏮', lotus: '🪷', orb: '◯', star: '☆', heart: '♡', twin: '💞' };

function Swatches({ label, options, value, onChange }) {
    return (
        <div className="maker-row">
            <div className="maker-label">{label}</div>
            <div className="maker-swatches" role="radiogroup" aria-label={label}>
                {options.map(o => (
                    <button
                        key={o.id}
                        type="button"
                        role="radio"
                        aria-checked={value === o.id}
                        title={o.label}
                        className={`swatch ${value === o.id ? 'selected' : ''}`}
                        style={{ '--swatch': o.swatch }}
                        onClick={() => onChange(o.id)}
                    />
                ))}
            </div>
        </div>
    );
}

function Chips({ label, options, value, onChange, icons }) {
    return (
        <div className="maker-row">
            <div className="maker-label">{label}</div>
            <div className="maker-chips" role="radiogroup" aria-label={label}>
                {options.map(o => (
                    <button
                        key={o.id}
                        type="button"
                        role="radio"
                        aria-checked={value === o.id}
                        className={`chip ${value === o.id ? 'selected' : ''}`}
                        onClick={() => onChange(o.id)}
                    >
                        {icons && <span className="chip-icon" aria-hidden="true">{icons[o.id]}</span>}
                        {o.label}
                    </button>
                ))}
            </div>
        </div>
    );
}

/**
 * The lantern maker panel. The lantern itself is rendered in the 3D scene
 * (standing on the pier); this panel only edits its style and the wish.
 */
export default function LanternMaker({ style, onStyle, author, onAuthor, message, onMessage, error, onRelease, onClose, festival, together, onTogether, partner, onPartner }) {
    const messageRef = useRef(null);
    useEffect(() => { messageRef.current?.focus({ preventScroll: true }); }, []);
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const set = (key) => (v) => onStyle({ ...style, [key]: v });

    return (
        <form
            className="maker-panel"
            onSubmit={(e) => { e.preventDefault(); onRelease(); }}
            aria-label="Make your lantern"
        >
            <div className="maker-header">
                <span>Your lantern</span>
                <button type="button" className="maker-close" onClick={onClose} aria-label="Close">✕</button>
            </div>

            <textarea
                ref={messageRef}
                className="maker-message"
                maxLength={300}
                rows={3}
                placeholder="Write your wish…"
                value={message}
                onChange={(e) => onMessage(e.target.value)}
            />
            <div className="maker-names">
                <input
                    className="maker-author"
                    type="text"
                    maxLength={together ? 18 : 24}
                    placeholder={together ? 'Your name' : 'Your name (written on the lantern)'}
                    value={author}
                    onChange={(e) => onAuthor(e.target.value)}
                />
                {together && (
                    <input
                        className="maker-author"
                        type="text"
                        maxLength={18}
                        placeholder="Their name"
                        value={partner}
                        onChange={(e) => onPartner(e.target.value)}
                    />
                )}
            </div>
            <button
                type="button"
                className={`chip together-chip ${together ? 'selected' : ''}`}
                aria-pressed={together}
                onClick={() => onTogether(!together)}
            >
                💞 {together ? 'Together: tied with a red thread' : 'Release together (couples)'}
            </button>

            {festival && (
                <div className="maker-row">
                    <div className="maker-label">{festival.icon} {festival.name} lanterns</div>
                    <div className="maker-chips">
                        {festival.presets.map(p => (
                            <button
                                key={p.label}
                                type="button"
                                className={`chip festival-chip ${sameStyle(style, p.style) ? 'selected' : ''}`}
                                onClick={() => onStyle({ ...p.style })}
                            >
                                {p.label}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            <Chips label="Shape" options={SHAPES} value={style.shape} onChange={set('shape')} icons={SHAPE_ICONS} />
            <Swatches label="Paper" options={PAPERS} value={style.paper} onChange={set('paper')} />
            <Chips label="Pattern" options={PATTERNS} value={style.pattern} onChange={set('pattern')} />
            <Swatches label="Flame" options={FLAMES} value={style.flame} onChange={set('flame')} />

            <div className="maker-hint">Drag the lantern to turn it</div>
            {error && <div className="maker-error" role="alert">{error}</div>}

            <div className="maker-actions">
                <button type="button" className="maker-random" onClick={() => onStyle(randomStyle())} title="Surprise me">
                    🎲
                </button>
                <button type="submit" className="submit-btn maker-release">Light &amp; Release</button>
            </div>
        </form>
    );
}
