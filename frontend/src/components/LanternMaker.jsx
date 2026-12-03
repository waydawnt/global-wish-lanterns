import { useEffect, useRef, useState } from 'react';
import { SHAPES, PAPERS, PATTERNS, FLAMES, DESIGNS, TWIN_DESIGN, randomStyle } from '../lanternStyles';
import LanternThumb from './LanternThumb';

const sameStyle = (a, b) => a.shape === b.shape && a.paper === b.paper && a.pattern === b.pattern && a.flame === b.flame;

const SHAPE_ICONS = { classic: '🏮', lotus: '🪷', orb: '◯', star: '☆', heart: '♡', twin: '💞' };

// Same breakpoint as the bottom-sheet CSS.
const COMPACT_QUERY = '(max-width: 760px), (max-aspect-ratio: 1/1)';
function useCompact() {
    const [compact, setCompact] = useState(() => !!window.matchMedia?.(COMPACT_QUERY).matches);
    useEffect(() => {
        const mq = window.matchMedia?.(COMPACT_QUERY);
        if (!mq) return undefined;
        const on = () => setCompact(mq.matches);
        mq.addEventListener('change', on);
        return () => mq.removeEventListener('change', on);
    }, []);
    return compact;
}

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

/** Shape, paper, pattern and flame controls (the full customizer). */
function Customizer({ style, onStyle }) {
    const set = (key) => (v) => onStyle({ ...style, [key]: v });
    return (
        <>
            <Chips label="Shape" options={SHAPES} value={style.shape} onChange={set('shape')} icons={SHAPE_ICONS} />
            <Swatches label="Paper" options={PAPERS} value={style.paper} onChange={set('paper')} />
            <Chips label="Pattern" options={PATTERNS} value={style.pattern} onChange={set('pattern')} />
            <Swatches label="Flame" options={FLAMES} value={style.flame} onChange={set('flame')} />
        </>
    );
}

function WishFields({ messageRef, message, onMessage, author, onAuthor, together, onTogether, partner, onPartner }) {
    return (
        <>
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
                    enterKeyHint={together ? 'next' : 'done'}
                    placeholder={together ? 'Your name' : 'Your name (written on the lantern)'}
                    value={author}
                    onChange={(e) => onAuthor(e.target.value)}
                />
                {together && (
                    <input
                        className="maker-author"
                        type="text"
                        maxLength={18}
                        enterKeyHint="done"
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
        </>
    );
}

/**
 * The lantern maker panel. The lantern itself is rendered in the 3D scene
 * (standing on the pier); this panel only edits its style and the wish.
 * Phones get two short steps (write, then pick a design) so the keyboard
 * and the controls never fight over the small screen.
 */
export default function LanternMaker(props) {
    const { style, onStyle, message, error, onRelease, onClose, festival, together } = props;
    const compact = useCompact();
    const [step, setStep] = useState(1);
    const [customize, setCustomize] = useState(false);
    const messageRef = useRef(null);

    // Desktop: start typing straight away. Phones: let the viewer see the
    // lantern on the pier first (focusing would pop the keyboard up).
    useEffect(() => { if (!compact) messageRef.current?.focus({ preventScroll: true }); }, [compact]);
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const festivalRow = festival && (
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
    );

    if (!compact) {
        return (
            <form className="maker-panel" onSubmit={(e) => { e.preventDefault(); onRelease(); }} aria-label="Make your lantern">
                <div className="maker-header">
                    <span>Your lantern</span>
                    <button type="button" className="maker-close" onClick={onClose} aria-label="Close">✕</button>
                </div>
                <WishFields messageRef={messageRef} {...props} />
                {festivalRow}
                <Customizer style={style} onStyle={onStyle} />
                <div className="maker-hint">Drag the lantern to turn it</div>
                {error && <div className="maker-error" role="alert">{error}</div>}
                <div className="maker-actions">
                    <button type="button" className="maker-random" onClick={() => onStyle(randomStyle())} title="Surprise me">🎲</button>
                    <button type="submit" className="submit-btn maker-release">Light &amp; Release</button>
                </div>
            </form>
        );
    }

    // --- Phones: step 1 = the wish, step 2 = the lantern.
    const designs = [
        ...(festival ? festival.presets : []),
        ...(together ? [TWIN_DESIGN] : []),
        ...DESIGNS,
    ];
    const next = (e) => {
        e?.preventDefault();
        messageRef.current?.blur(); // close the keyboard
        setStep(2);
    };

    return (
        <form
            className={`maker-panel maker-compact step-${step}`}
            onSubmit={(e) => {
                e.preventDefault();
                if (step === 1) { next(); return; }
                if (message.trim().length < 5) setStep(1); // the error is about the wish text
                onRelease();
            }}
            aria-label="Make your lantern"
        >
            <div className="maker-header">
                {step === 2
                    ? <button type="button" className="maker-back" onClick={() => setStep(1)} aria-label="Back to your wish">‹</button>
                    : null}
                <span>{step === 1 ? 'Your wish' : 'Your lantern'}</span>
                <span className="maker-steps" aria-hidden="true"><i className={step === 1 ? 'on' : ''} /><i className={step === 2 ? 'on' : ''} /></span>
                <button type="button" className="maker-close" onClick={onClose} aria-label="Close">✕</button>
            </div>

            {step === 1 ? (
                <>
                    <WishFields messageRef={messageRef} {...props} />
                    {error && <div className="maker-error" role="alert">{error}</div>}
                    <div className="maker-actions">
                        <button type="submit" className="submit-btn maker-release" disabled={message.trim().length === 0}>
                            Choose your lantern ›
                        </button>
                    </div>
                </>
            ) : (
                <>
                    <div className="design-strip" role="radiogroup" aria-label="Lantern designs">
                        {designs.map((d, i) => (
                            <button
                                key={d.label}
                                type="button"
                                role="radio"
                                aria-checked={sameStyle(style, d.style)}
                                className={`design-card ${sameStyle(style, d.style) ? 'selected' : ''}`}
                                onClick={() => onStyle({ ...d.style })}
                            >
                                <LanternThumb style={d.style} id={i} />
                                <span>{d.label}</span>
                            </button>
                        ))}
                        <button type="button" className="design-card" onClick={() => onStyle(randomStyle())}>
                            <span className="design-dice" aria-hidden="true">🎲</span>
                            <span>Surprise me</span>
                        </button>
                    </div>
                    <button
                        type="button"
                        className="customize-toggle"
                        aria-expanded={customize}
                        onClick={() => setCustomize(!customize)}
                    >
                        {customize ? 'Hide options ▴' : 'Customize shape, colours & pattern ▾'}
                    </button>
                    {customize && <Customizer style={style} onStyle={onStyle} />}
                    {error && <div className="maker-error" role="alert">{error}</div>}
                    <div className="maker-actions">
                        <button type="submit" className="submit-btn maker-release">Light &amp; Release</button>
                    </div>
                </>
            )}
        </form>
    );
}
