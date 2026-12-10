import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

import { createSky, HORIZON_COLOR } from './sky.js';
import { createWater } from './water.js';
import { createHills } from './hills.js';
import { LanternSystem, HeroLantern } from './lanterns.js';
import { LabelPool } from './labels.js';
import { createFireflies } from './fireflies.js';
import { createChristmas } from './christmas.js';
import { playPlip, playSleighBells } from '../ambience.js';
import { createTerrain, shoreZ, terrainHeight, landDistance } from './terrain.js';
import { createStructures } from './structures.js';
import { createVegetation } from './vegetation.js';
import { createFireworks } from './fireworks.js';
import { secondsToNewYear } from '../festivals.js';

const EYE = new THREE.Vector3(0, 2.0, 7);   // standing on the pier, 1.6 m above the deck
const RIPPLE_CENTER = new THREE.Vector2(0, -12); // open water beyond the pier end
const HERO_SPOT = new THREE.Vector3(0, 0.42, -2.3); // on the deck near the pier end

const smooth = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

// Film grain + vignette, applied after tone mapping.
const FilmShader = {
    uniforms: {
        tDiffuse: { value: null },
        uTime: { value: 0 },
        uGrain: { value: 0.035 },
    },
    vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float uTime;
        uniform float uGrain;
        varying vec2 vUv;
        float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        void main() {
            vec4 c = texture2D(tDiffuse, vUv);
            float v = smoothstep(1.15, 0.35, length((vUv - 0.5) * vec2(1.25, 1.0)));
            c.rgb *= mix(0.72, 1.0, v);
            float n = hash(gl_FragCoord.xy + fract(uTime * 7.13) * 431.0) - 0.5;
            c.rgb += n * uGrain * (1.0 - c.rgb * 0.7);
            gl_FragColor = c;
        }
    `,
};

function initialPosition(viewer, frontBias = 0) {
    // Phones see a narrow slice of the sky: put more lanterns in front of
    // the pier (towards -z), and nearer, so the screen feels full.
    const front = Math.random() < frontBias;
    const angle = front ? -Math.PI / 2 + (Math.random() - 0.5) * 1.3 : Math.random() * Math.PI * 2;
    const radius = front ? 28 + Math.pow(Math.random(), 1.6) * 320 : 14 + Math.pow(Math.random(), 1.6) * 650;
    const y = 2 + Math.random() * (25 + radius * 0.33); // spread below their burn-out ceilings
    return new THREE.Vector3(viewer.x + Math.cos(angle) * radius, y, viewer.z + Math.sin(angle) * radius);
}

export function createWorld(container, { tier, onLanternClick, onStats, onFollowChange, cameraMode: initialCameraMode = 'shore', festival = null }) {
    const width = () => container.clientWidth || window.innerWidth;
    const height = () => container.clientHeight || window.innerHeight;

    // --- Renderer ------------------------------------------------------------
    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    let dpr = Math.min(window.devicePixelRatio || 1, tier.startPixelRatio || tier.maxPixelRatio);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width(), height());
    renderer.toneMapping = THREE.NeutralToneMapping; // keeps lantern hues saturated
    renderer.toneMappingExposure = 1.0;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    // --- Scene & camera ------------------------------------------------------
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(HORIZON_COLOR.clone(), 0.0006);

    const camera = new THREE.PerspectiveCamera(60, width() / height(), 0.1, 8000);
    camera.position.copy(EYE);
    camera.layers.enable(1); // labels

    // Two camera modes:
    //  'shore' – stand on the pier and look around (drag), wheel = binocular zoom
    //  'free'  – orbit, pan and zoom anywhere above the lake
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    let cameraMode = null;
    // Lantern composer state (see enterComposer below).
    const maker = {
        active: false,
        releasing: false,
        pending: null,     // released item waiting for the server's copy
        early: null,       // the server's copy, if it arrived before the hand-over
        awaiting: false,   // between tapping release and the server's copy arriving
        saved: { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 60 },
        look: new THREE.Vector3(),
        anim: null,        // per-frame function(dt) -> false when finished
        deferredMode: null, // camera mode chosen while composing
    };
    // Chase camera following one lantern (yours, or one shared with you).
    // While following you can orbit around the lantern (drag) and move
    // closer or further (pinch / mouse wheel); only Stop following ends it.
    const follow = { item: null, look: new THREE.Vector3(), saved: null, yaw: 0, pitch: -0.28, dist: 9, active: false };
    const touches = new Map(); // pointerId -> {x, y}, for pinch while following
    const ownItems = [];
    let nightItem = null; // the wish of the night, once set
    let lanterns = null;

    // Free camera: never inside the ground or beyond the ring of hills.
    // Moving into a slope slides you up over it instead of through it.
    const FREE_RADIUS = 360;      // the treeline wall stands at ~420 m
    const CAMERA_CLEARANCE = 1.8; // metres above the water and the beach
    const CANOPY = 19;            // the tallest pines; woods start ~6 m inland
    function clampToValley(v, clearance) {
        const r = Math.hypot(v.x, v.z);
        if (r > FREE_RADIUS) { v.x *= FREE_RADIUS / r; v.z *= FREE_RADIUS / r; }
        // over the woods, glide above the treetops instead of through them
        const woods = THREE.MathUtils.smoothstep(landDistance(v.x, v.z), 3, 9);
        const floor = Math.max(0, terrainHeight(v.x, v.z)) + THREE.MathUtils.lerp(clearance, Math.max(clearance, CANOPY), woods);
        if (v.y < floor) v.y = floor;
    }
    function keepAboveGround() {
        clampToValley(controls.target, 0.5);
        clampToValley(camera.position, CAMERA_CLEARANCE);
        if (camera.position.y > 110) camera.position.y = 110;
        camera.lookAt(controls.target);
    }

    function setCameraMode(mode) {
        if (mode === cameraMode) return;
        if (maker.active) {
            maker.deferredMode = mode; // applied when the composer closes
            return;
        }
        cameraMode = mode;
        if (mode === 'free') {
            camera.fov = 60;
            camera.position.set(EYE.x, 9, EYE.z + 22);
            controls.target.set(EYE.x, 14, EYE.z - 45);
            controls.enableZoom = true;
            controls.enablePan = true;
            controls.screenSpacePanning = false;
            controls.rotateSpeed = 0.6;
            controls.minDistance = 3;
            controls.maxDistance = 220;   // stay inside the valley: the world edge is never in view
            controls.minPolarAngle = THREE.MathUtils.degToRad(22);
            controls.maxPolarAngle = THREE.MathUtils.degToRad(100);
        } else {
            // portrait phones: wider view, tilted up, so the screen is mostly
            // sky and lanterns with the pier as a small foreground
            const portrait = height() > width() * 1.05;
            camera.fov = portrait ? 74 : 60;
            camera.position.copy(EYE);
            const lookDir = new THREE.Vector3(0.05, portrait ? 0.3 : 0.12, -1).normalize();
            controls.target.copy(EYE).addScaledVector(lookDir, 0.01);
            controls.enableZoom = false;
            controls.enablePan = false;
            controls.rotateSpeed = -0.35;
            controls.minDistance = 0;
            controls.maxDistance = Infinity;
            controls.minPolarAngle = THREE.MathUtils.degToRad(50);   // look down up to ~40°
            controls.maxPolarAngle = THREE.MathUtils.degToRad(168);  // look up to ~78°
        }
        camera.updateProjectionMatrix();
        controls.update();
        updateViewportUniforms();
    }

    // Mouse wheel in shore mode: change field of view like binoculars.
    const onWheel = (e) => {
        if (follow.item) {
            e.preventDefault();
            follow.dist = THREE.MathUtils.clamp(follow.dist * Math.exp(e.deltaY * 0.001), 3, 40);
            return;
        }
        if (cameraMode !== 'shore') return;
        e.preventDefault();
        camera.fov = THREE.MathUtils.clamp(camera.fov + e.deltaY * 0.02, 22, 70);
        camera.updateProjectionMatrix();
        updateViewportUniforms();
    };
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    // --- World ---------------------------------------------------------------
    const sky = createSky({ renderer, baked: !!tier.bakedSky });
    scene.add(sky.mesh);

    const hills = createHills({ winter: !!festival?.winter });
    scene.add(hills.group);

    // Moonlight + faint sky fill. Lanterns on the pier/bridge add warm point lights.
    const moonLight = new THREE.DirectionalLight(new THREE.Color(0.62, 0.70, 1.0), 0.55);
    moonLight.position.copy(sky.moonDir).multiplyScalar(200);
    scene.add(moonLight);
    const skyFill = new THREE.HemisphereLight(new THREE.Color(0.10, 0.13, 0.24), new THREE.Color(0.02, 0.018, 0.015), 0.9);
    scene.add(skyFill);

    const terrain = createTerrain(tier, { winter: !!festival?.winter });
    scene.add(terrain.mesh);
    let structuresLoaded;
    const ready = new Promise(resolve => { structuresLoaded = resolve; });
    const structures = createStructures(renderer, tier, { onLoaded: () => structuresLoaded() });
    scene.add(structures.group);
    const vegetation = createVegetation(tier, { winter: !!festival?.winter });
    scene.add(vegetation.group);
    if (tier.reflectVegetation === false) {
        // layer 2: seen by the main camera, skipped by the water's mirror
        // camera (which only draws layer 0)
        vegetation.group.traverse(o => o.layers.set(2));
        camera.layers.enable(2);
    }

    const water = createWater(renderer, tier, RIPPLE_CENTER, { frozen: !!festival?.winter });
    scene.add(water.mesh);

    const radialSegments = { low: 12, phone: 16 }[tier.name] ?? 24;
    lanterns = new LanternSystem(tier.maxLanterns, { radialSegments, halo: !!tier.halo, minPx: tier.minLanternPx });
    scene.add(lanterns.group);

    // The lantern you are making, standing on the pier, and the warm light
    // it casts once lit (always in the scene, so lighting it never forces a
    // shader recompile).
    const hero = new HeroLantern(lanterns.shared, 32); // one mesh: always smooth
    hero.group.position.copy(HERO_SPOT);
    scene.add(hero.group);
    const heroLight = new THREE.PointLight(0xffa155, 0, 7, 2);
    heroLight.position.copy(HERO_SPOT);
    scene.add(heroLight);

    const labels = new LabelPool(tier.labels);
    scene.add(labels.group);

    const fireflies = createFireflies(tier.fireflies, EYE);
    scene.add(fireflies.points);

    // Christmas: tree on the ice, lights, snow, Santa. No lily pads on ice.
    if (festival?.winter) {
        const pads = vegetation.group.getObjectByName('lilypads');
        if (pads) pads.visible = false;
    }
    const christmas = festival?.winter ? createChristmas(tier, EYE, { onSanta: playSleighBells }) : null;
    if (christmas) scene.add(christmas.group);

    // New Year sky: fireworks, scaled by quality tier.
    const sky_ = festival?.sky || {};
    const fireworks = sky_.fireworks ? createFireworks(tier, EYE) : null;
    if (fireworks) scene.add(fireworks.points);

    const updateViewportUniforms = () => {
        lanterns.setViewport(camera, height());
        fireflies.setScale(height() * dpr, camera.fov);
        fireworks?.setScale(height() * dpr, camera.fov);
        christmas?.setScale(height() * dpr, camera.fov);
    };
    setCameraMode(initialCameraMode); // also sets the viewport uniforms

    // Welcome: open looking down at the lanterns mirrored in the lake, then
    // tilt up to the sky. Any touch ends it; skipped for shared links (that
    // lantern gets the camera instead).
    let intro = null;
    if (cameraMode === 'shore' && !/[?&]w=/.test(window.location.search)) {
        const to = controls.target.clone().sub(camera.position).normalize();
        const from = to.clone().setY(-0.32).normalize();
        intro = { t: -0.6, from, to, dir: new THREE.Vector3() };
        controls.target.copy(camera.position).addScaledVector(from, 0.01);
    }

    // --- Post-processing -----------------------------------------------------
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: tier.msaa });
    const composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(dpr);
    composer.setSize(width(), height());
    composer.addPass(new RenderPass(scene, camera));

    const bloom = new UnrealBloomPass(new THREE.Vector2(width(), height()), 0.65, 0.5, 1.0);
    const bloomSetSize = bloom.setSize.bind(bloom);
    bloom.setSize = (w, h) => bloomSetSize(Math.round(w * tier.bloomScale), Math.round(h * tier.bloomScale));
    if (tier.bloom !== false) composer.addPass(bloom); // phones: per-lantern halos instead
    composer.addPass(new OutputPass());

    let film = null;
    if (tier.grain) {
        film = new ShaderPass(FilmShader);
        composer.addPass(film);
    }
    composer.setSize(width(), height());

    // --- Interaction ---------------------------------------------------------
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    let downX = 0, downY = 0, lastY = 0;

    let dragging = false, lastX = 0;

    // Water: tap for a single drop.
    const RIPPLE_HALF = 31;
    function waterPoint(clientX, clientY, out) {
        const rect = renderer.domElement.getBoundingClientRect();
        ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        if (!raycaster.ray.intersectPlane(waterPlane, out)) return false;
        if (out.distanceTo(camera.position) > 45) return false;
        return Math.abs(out.x - RIPPLE_CENTER.x) < RIPPLE_HALF && Math.abs(out.z - RIPPLE_CENTER.y) < RIPPLE_HALF
            && out.z < shoreZ(out.x) - 0.5;
    }

    let pinched = false;
    const onPointerDown = (e) => {
        if (intro) { intro = null; } // the viewer takes over
        downX = lastX = e.clientX; downY = lastY = e.clientY;
        pinched = touches.size > 0; // a second finger: this is a gesture, not a tap
        dragging = maker.active && !maker.releasing;
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        follow.active = !!follow.item;
    };
    const pinchSpan = () => {
        const [a, b] = [...touches.values()];
        return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const onPointerMove = (e) => {
        if (follow.item && follow.active && touches.has(e.pointerId)) {
            if (touches.size >= 2) {
                const before = pinchSpan();
                touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
                const after = pinchSpan();
                if (before > 10 && after > 10) follow.dist = THREE.MathUtils.clamp(follow.dist * before / after, 3, 40);
                return;
            }
            touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
            follow.yaw -= (e.clientX - lastX) * 0.008;
            follow.pitch = THREE.MathUtils.clamp(follow.pitch + (e.clientY - lastY) * 0.006, -1.0, 1.2);
            lastX = e.clientX; lastY = e.clientY;
            return;
        }
        if (!dragging) return;
        hero.yaw += (e.clientX - lastX) * 0.012;
        lastX = e.clientX;
    };
    const onPointerUp = (e) => {
        touches.delete(e.pointerId);
        if (touches.size === 1) { const [t] = touches.values(); lastX = t.x; lastY = t.y; } // pinch -> drag
        if (touches.size === 0) follow.active = false;
        dragging = false;
        if (maker.active) return;
        // A thumb rolls a little as it taps, so touch gets more leeway than a mouse.
        const finger = e.pointerType === 'touch';
        if (pinched || Math.hypot(e.clientX - downX, e.clientY - downY) > (finger ? 18 : 6)) return; // it was a drag
        const rect = renderer.domElement.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const item = lanterns.pick(x, y, camera, rect.width, rect.height, finger ? 36 : 16); // fingers are wider than cursors
        if (item) {
            onLanternClick?.(item.wish);
            return;
        }
        // Touch the water: one drop.
        if (waterPoint(e.clientX, e.clientY, hit)) {
            water.ripples.addDrop(hit.x, hit.z, 0.2, 0.08);
            playPlip(0.7);
        }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    const onPointerCancel = (e) => { touches.delete(e.pointerId); if (touches.size === 0) follow.active = false; };
    renderer.domElement.addEventListener('pointercancel', onPointerCancel);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    // --- Wishes --------------------------------------------------------------
    const scheduled = []; // [timeLeft, fn]

    function addWish(wish, { live = false, own = false } = {}) {
        if (own && maker.pending) {
            // The lantern already left the pier: give it the saved wish.
            maker.pending.wish = wish;
            maker.pending = null;
            maker.awaiting = false;
            return;
        }
        if (own && maker.awaiting) {
            // The server answered before the lantern left the pier (fast
            // connection): keep its copy for the hand-over instead of
            // launching a second lantern.
            maker.early = wish;
            maker.awaiting = false;
            return;
        }
        if (own) {
            // Released from the water just in front of the viewer.
            const fwd = new THREE.Vector3();
            camera.getWorldDirection(fwd);
            fwd.y = 0;
            if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
            fwd.normalize();
            const pos = camera.position.clone().addScaledVector(fwd, 5);
            // always over open water, never on the pier or the shore
            if (pos.z > -4.5 || cameraMode === 'free') pos.set(THREE.MathUtils.clamp(fwd.x * 2, -0.8, 0.8), 0, -6.5);
            pos.y = 0.02;
            rememberOwn(lanterns.add(wish, { position: pos, fadeIn: 0.6, own: true, style: wish.style }));
            water.ripples.addDrop(pos.x, pos.z, 0.5, 0.12);
            playPlip(1);
            // A few drips as it lifts off.
            for (let k = 1; k <= 3; k++) {
                const t = 1.2 + k * 0.7 + Math.random() * 0.3;
                const jitter = new THREE.Vector3((Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.3);
                scheduled.push([t, () => { water.ripples.addDrop(pos.x + jitter.x, pos.z + jitter.z, 0.1, 0.03); playPlip(0.35); }]);
            }
        } else if (live) {
            // Someone else's new lantern rises from somewhere on the lake.
            const angle = Math.random() * Math.PI * 2;
            const r = 40 + Math.random() * 220;
            lanterns.add(wish, {
                position: new THREE.Vector3(EYE.x + Math.cos(angle) * r, 0.5, EYE.z + Math.sin(angle) * r),
                fadeIn: 2,
            });
        } else {
            lanterns.add(wish, { position: initialPosition(EYE, tier.frontBias || 0), fadeIn: 2 + Math.random() * 4 });
        }
    }

    function resetWishes(list) {
        // Pinned lanterns (yours, a shared one, the wish of the night) keep
        // their place, look and role across a reload of the wish list.
        const pinned = [];
        for (let i = 0; i < lanterns.count; i++) {
            const it = lanterns.items[i];
            if (it?.pinned) pinned.push(it);
        }
        lanterns.clear();
        const ids = new Set(pinned.map(it => it.wish?._id).filter(Boolean));
        list.slice(-tier.maxLanterns).forEach(w => { if (!ids.has(w._id)) addWish(w); });
        const swap = new Map();
        for (const old of pinned) {
            const it = lanterns.add(old.wish, { position: old.pos.clone(), fadeIn: 0.01, own: old.own, scale: old.scale, yaw: old.yaw, style: old.style });
            it.pinned = true;
            it.age = old.age;
            it.vel.copy(old.vel);
            it.ceiling = old.ceiling;
            it.home = old.home;
            it.bright = old.bright;
            lanterns.setBrightness(it, it.bright * it.fade);
            swap.set(old, it);
        }
        for (let i = 0; i < ownItems.length; i++) ownItems[i] = swap.get(ownItems[i]) || ownItems[i];
        if (nightItem) nightItem = swap.get(nightItem) || nightItem;
        if (follow.item) follow.item = swap.get(follow.item) || follow.item;
    }

    // --- Lantern composer ------------------------------------------------------
    // enterComposer: camera glides to the pier, an unlit lantern waits there.
    // releaseComposer: it is lit, swells, lifts off, and the camera follows it.

    function composerPose() {
        const wide = width() / height() > 1.05;
        const look = HERO_SPOT.clone().add(new THREE.Vector3(0, 0.55, 0));
        const pos = new THREE.Vector3(0.35, 1.45, HERO_SPOT.z + 3.6);
        if (wide) look.x += 0.75;          // side panel on the right
        else { look.y -= 0.75; pos.y += 0.2; pos.z += 0.8; } // bottom sheet
        return { pos, look, fov: wide ? 50 : 58 };
    }

    function currentLook(out) {
        camera.getWorldDirection(out);
        return out.multiplyScalar(4).add(camera.position);
    }

    function tweenCamera(toPos, toLook, toFov, duration, onDone) {
        const fromPos = camera.position.clone();
        const fromLook = maker.look.clone();
        const fromFov = camera.fov;
        let t = 0;
        maker.anim = (dt) => {
            t += dt / duration;
            const k = smooth(t);
            camera.position.lerpVectors(fromPos, toPos, k);
            maker.look.lerpVectors(fromLook, toLook, k);
            camera.fov = THREE.MathUtils.lerp(fromFov, toFov, k);
            camera.updateProjectionMatrix();
            camera.lookAt(maker.look);
            if (t >= 1) { onDone?.(); return false; }
            return true;
        };
    }

    function restoreControls() {
        camera.position.copy(maker.saved.pos);
        controls.target.copy(maker.saved.target);
        camera.fov = maker.saved.fov;
        camera.updateProjectionMatrix();
        controls.enabled = true;
        controls.update();
        updateViewportUniforms();
        maker.active = maker.releasing = false;
        maker.anim = null;
        if (maker.deferredMode) {
            const m = maker.deferredMode;
            maker.deferredMode = null;
            setCameraMode(m);
        }
    }

    function enterComposer(style, name) {
        intro = null;
        if (follow.item) { follow.item = null; onFollowChange?.(false); restoreFollowPoseInstantly(); }
        if (maker.active) { hero.setStyle(style, name); return; }
        maker.active = true;
        maker.saved.pos.copy(camera.position);
        maker.saved.target.copy(controls.target);
        maker.saved.fov = camera.fov;
        currentLook(maker.look);
        controls.enabled = false;

        hero.lit = 0;
        hero.swell = 0;
        hero.yaw = 0;
        hero.setStyle(style, name);
        hero.group.position.copy(HERO_SPOT);
        hero.group.visible = true;
        heroLight.intensity = 0;
        heroLight.position.copy(HERO_SPOT).y += hero.flameY;

        const pose = composerPose();
        tweenCamera(pose.pos, pose.look, pose.fov, 1.6, () => { maker.anim = null; });
    }

    function restoreFollowPoseInstantly() {
        camera.position.copy(follow.saved.pos);
        controls.target.copy(follow.saved.target);
        camera.fov = follow.saved.fov;
        camera.updateProjectionMatrix();
        controls.enabled = true;
        controls.update();
    }

    function updateComposer(style, name) {
        if (maker.active && !maker.releasing) hero.setStyle(style, name);
    }

    function cancelComposer() {
        if (!maker.active || maker.releasing) return;
        currentLook(maker.look);
        const back = maker.saved.target.clone();
        if (back.distanceTo(maker.saved.pos) < 1) {
            // shore mode keeps the target 1 cm ahead: look along that line
            back.sub(maker.saved.pos).normalize().multiplyScalar(4).add(maker.saved.pos);
        }
        tweenCamera(maker.saved.pos, back, maker.saved.fov, 1.2, () => {
            hero.group.visible = false;
            restoreControls();
        });
    }

    function followLantern(item) {
        intro = null;
        if (!item || (maker.active && !maker.releasing)) return false;
        if (maker.releasing) {
            // take over from the release animation; return to the pre-maker view later
            follow.saved = { pos: maker.saved.pos.clone(), target: maker.saved.target.clone(), fov: maker.saved.fov };
            follow.look.copy(maker.look);
            maker.active = maker.releasing = false;
            heroLight.intensity = 0;
        } else if (!follow.item) {
            follow.saved = { pos: camera.position.clone(), target: controls.target.clone(), fov: camera.fov };
            currentLook(follow.look);
        }
        maker.anim = null;
        if (follow.item !== item) { follow.yaw = 0; follow.pitch = -0.28; follow.dist = 9; }
        follow.item = item;
        controls.enabled = false;
        onFollowChange?.(true);
        return true;
    }

    function stopFollow() {
        if (!follow.item) return;
        follow.item = null;
        onFollowChange?.(false);
        // glide back to where you were
        maker.saved.pos.copy(follow.saved.pos);
        maker.saved.target.copy(follow.saved.target);
        maker.saved.fov = follow.saved.fov;
        maker.look.copy(follow.look);
        const back = follow.saved.target.clone();
        if (back.distanceTo(follow.saved.pos) < 1) {
            back.sub(follow.saved.pos).normalize().multiplyScalar(4).add(follow.saved.pos);
        }
        tweenCamera(follow.saved.pos, back, follow.saved.fov, 1.6, restoreControls);
    }

    function followOwn() {
        const item = ownItems[ownItems.length - 1];
        return item ? followLantern(item) : false;
    }

    /** A lantern someone shared with you: it rises in front of you. */
    function addFeatured(wish) {
        let item = wish._id ? lanterns.findByWishId(wish._id) : null;
        if (!item) {
            const pos = new THREE.Vector3((Math.random() - 0.5) * 3, 0.3, -9);
            item = lanterns.add(wish, { position: pos, fadeIn: 2, style: wish.style });
            item.ceiling = 48;
            item.home = 70;
            water.ripples.addDrop(pos.x, pos.z, 0.5, 0.1);
            playPlip(1);
        }
        item.pinned = true;
        scheduled.push([1.2, () => followLantern(item)]);
        return item;
    }

    /**
     * The wish of the night (picked by the admin): it floats in plain view,
     * a little larger, and glows brighter than every other lantern.
     */
    function setWishOfNight(wish) {
        let item = wish._id ? lanterns.findByWishId(wish._id) : null;
        if (!item) {
            const a = -Math.PI / 2 + (Math.random() - 0.5) * 0.7;
            const r = 55 + Math.random() * 25;
            const pos = new THREE.Vector3(EYE.x + Math.cos(a) * r, 26 + Math.random() * 8, EYE.z + Math.sin(a) * r);
            item = lanterns.add(wish, { position: pos, fadeIn: 3, style: wish.style, scale: 1.35 });
            item.age = 20;
        }
        item.scale = Math.max(item.scale, 1.35);
        item.ceiling = Math.min(item.ceiling ?? 34, 34);
        item.home = 70;
        item.bright = 2.0;
        item.pinned = true;
        lanterns.setBrightness(item, item.bright * item.fade);
        nightItem = item;
        return true;
    }
    function followWishOfNight() {
        return nightItem ? followLantern(nightItem) : false;
    }

    /** One of your earlier lanterns (after a reload): floating somewhere in view. */
    function addMine(wish) {
        let item = wish._id ? lanterns.findByWishId(wish._id) : null;
        if (!item) {
            const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.2;
            const r = 40 + Math.random() * 80;
            const pos = new THREE.Vector3(EYE.x + Math.cos(a) * r, 25 + Math.random() * 50, EYE.z + Math.sin(a) * r);
            item = lanterns.add(wish, { position: pos, fadeIn: 3, own: true, style: wish.style });
            item.age = 20;
        }
        rememberOwn(item);
        return item;
    }

    function rememberOwn(item) {
        item.pinned = true;
        ownItems.push(item);
        if (ownItems.length > 10) ownItems.shift();
    }

    function releaseComposer(wish) {
        if (!maker.active || maker.releasing) return;
        maker.releasing = true;
        maker.awaiting = true;
        maker.early = null;
        maker.pending = null;
        const style = hero.style;
        const followFrom = new THREE.Vector3();
        const back = maker.saved.target.clone();
        if (back.distanceTo(maker.saved.pos) < 1) {
            back.sub(maker.saved.pos).normalize().multiplyScalar(4).add(maker.saved.pos);
        }
        let t = 0;
        let item = null;
        let camStart = null;
        playPlip(0.25); // the match
        maker.anim = (dt) => {
            t += dt;
            // 0–1.5 s: the candle catches and the paper glows from inside.
            const flare = Math.exp(-Math.pow((t - 0.2) / 0.12, 2));
            hero.lit = smooth((t - 0.25) / 1.2);
            // 1–2 s: the warm air fills the paper.
            hero.swell = smooth((t - 1.0) / 1.0);
            if (!item) {
                heroLight.intensity = 1.5 * flare + 3.2 * hero.lit * (0.9 + 0.1 * Math.sin(t * 19));
            }
            // 2.2 s: hand over to the sky simulation.
            if (!item && t >= 2.2) {
                const pos = HERO_SPOT.clone();
                item = lanterns.add(wish, {
                    position: pos, fadeIn: 0.001, own: true, style,
                    scale: hero.scale * (1 + 0.04 * hero.swell), yaw: hero.yaw,
                });
                item.age = 1.2;
                item.spin *= 0.5;
                if (maker.early) {
                    item.wish = maker.early; // saved copy (with its id) already here
                    maker.early = null;
                } else {
                    maker.pending = item;
                }
                rememberOwn(item);
                lanterns.setNamed(item, { name: hero.ownName, partner: hero.ownPartner });
                hero.group.visible = false;
                camStart = { pos: camera.position.clone(), look: maker.look.clone(), fov: camera.fov };
                followFrom.copy(maker.look);
            }
            if (item) {
                // The light rises with it and fades as it climbs away.
                const ft = t - 2.2;
                heroLight.position.copy(item.pos).y += hero.flameY;
                heroLight.intensity = 3.2 * Math.max(0, 1 - ft / 7);
                // 2.2–9 s: follow it up while drifting back to your spot.
                const k = smooth(ft / 6.5);
                camera.position.lerpVectors(camStart.pos, maker.saved.pos, k);
                camera.fov = THREE.MathUtils.lerp(camStart.fov, maker.saved.fov, k);
                const target = _tmp.copy(item.pos);
                target.y += 0.5;
                followFrom.lerp(target, Math.min(1, dt * 2.5));
                // 9–11 s: return the gaze to where you were looking.
                const r = smooth((ft - 7) / 2);
                maker.look.lerpVectors(followFrom, back, r);
                camera.updateProjectionMatrix();
                camera.lookAt(maker.look);
                if (ft >= 9) {
                    heroLight.intensity = 0;
                    restoreControls();
                    return false;
                }
            }
            return true;
        };
    }
    const _tmp = new THREE.Vector3();
    const _tmp2 = new THREE.Vector3();
    const _tmp3 = new THREE.Vector3();
    const _up = new THREE.Vector3(0, 1, 0);

    // --- Loop ----------------------------------------------------------------
    const timer = new THREE.Timer();
    timer.connect(document); // ignores time spent in a hidden tab
    let elapsed = 0;
    let animationId = 0;
    let nextAmbientDrop = 2;
    let frames = 0, statTime = 0, goodWindows = 0;
    // Phones: if 60 fps is out of reach, settle at a steady 30 (smoother and
    // cooler than a ragged 40-50) and keep resolution as high as 30 allows.
    let frameCap = 0, slowWindows = 0, lastRender = 0, raiseBlockedUntil = 0;

    // Resizing the canvas wipes it, so a new resolution is only applied right
    // before a frame is drawn; otherwise the screen blinks.
    let pendingDpr = 0;
    function applyPixelRatio(next) {
        dpr = next;
        renderer.setPixelRatio(dpr);
        composer.setPixelRatio(dpr);
        water.setSize(width() * dpr, height() * dpr);
        updateViewportUniforms();
    }

    function frame(timestamp) {
        animationId = requestAnimationFrame(frame);
        if (frameCap && timestamp - lastRender < 1000 / frameCap - 4) return;
        lastRender = timestamp;
        timer.update(timestamp);
        const dt = Math.min(timer.getDelta(), 0.1);
        elapsed += dt;

        if (follow.item) {
            // chase from the viewer's side, a little below, so the lake stays in view
            const it = follow.item;
            const target = _tmp.copy(it.pos);
            target.y += 0.6 * it.scale;
            const away = _tmp2.set(EYE.x - target.x, 0, EYE.z - target.z);
            if (away.lengthSq() < 1e-4) away.set(0, 0, 1);
            away.normalize().applyAxisAngle(_up, follow.yaw);
            const desired = _tmp3.copy(target)
                .addScaledVector(away, follow.dist * Math.cos(follow.pitch))
                .setY(Math.max(1.2, target.y + follow.dist * Math.sin(follow.pitch)));
            // snappier while you are steering it, gentle while it just chases
            camera.position.lerp(desired, 1 - Math.exp(-dt * (follow.active ? 6 : 1.5)));
            follow.look.lerp(target, 1 - Math.exp(-dt * 4));
            camera.lookAt(follow.look);
        } else if (maker.anim) {
            if (maker.anim(dt) === false && !maker.active) maker.anim = null;
        } else if (!maker.active) {
            if (intro && cameraMode === 'shore') {
                intro.t += dt / 3.4;
                const k = smooth(THREE.MathUtils.clamp(intro.t, 0, 1));
                intro.dir.lerpVectors(intro.from, intro.to, k).normalize();
                controls.target.copy(camera.position).addScaledVector(intro.dir, 0.01);
                if (intro.t >= 1) intro = null;
            }
            controls.update();
            if (cameraMode === 'free') keepAboveGround();
        }
        if (hero.group.visible) hero.update(elapsed);

        // Something small touches the water now and then (insects, fish).
        nextAmbientDrop -= dt;
        if (nextAmbientDrop <= 0) {
            nextAmbientDrop = 1.5 + Math.random() * 4;
            const a = Math.random() * Math.PI * 2;
            const r = 4 + Math.random() * 24;
            water.ripples.addDrop(RIPPLE_CENTER.x + Math.cos(a) * r, RIPPLE_CENTER.y + Math.sin(a) * r,
                0.06 + Math.random() * 0.08, 0.015 + Math.random() * 0.02);
        }
        for (let i = scheduled.length - 1; i >= 0; i--) {
            scheduled[i][0] -= dt;
            if (scheduled[i][0] <= 0) { scheduled[i][1](); scheduled.splice(i, 1); }
        }

        sky.update(elapsed);
        lanterns.update(dt, elapsed, EYE);
        labels.update(dt, lanterns, camera);
        water.update(elapsed, dt);
        fireflies.update(elapsed);
        christmas?.update(elapsed, dt, camera, cameraMode === 'shore');
        if (fireworks) {
            // a gentle show all evening, a finale around local midnight
            const toMidnight = secondsToNewYear();
            fireworks.setIntensity(sky_.fireworks * (toMidnight <= 0 && toMidnight > -600 ? 4 : toMidnight < 60 && toMidnight > 0 ? 2 : 1));
            fireworks.update(dt);
        }
        structures.update(elapsed);
        vegetation.update(elapsed);
        if (film) film.uniforms.uTime.value = elapsed;

        if (pendingDpr) {
            applyPixelRatio(pendingDpr);
            pendingDpr = 0;
        }
        composer.render(dt);

        // Adaptive resolution: hold the target frame rate.
        frames++;
        statTime += dt;
        if (statTime >= 2) {
            const fps = frames / statTime;
            frames = 0;
            statTime = 0;
            const warmingUp = elapsed < 6; // loading stutter says nothing about the device
            if (tier.adaptiveCap && !frameCap && !warmingUp) {
                slowWindows = fps < 50 ? slowWindows + 1 : 0;
                if (slowWindows >= 2) frameCap = 30;
            }
            const target = frameCap || tier.targetFps;
            if (!warmingUp && fps < target * 0.9 && dpr > tier.minPixelRatio) {
                const step = fps < target * 0.6 ? 0.25 : 0.1; // far behind: step faster
                pendingDpr = Math.max(tier.minPixelRatio, +(dpr - step).toFixed(2));
                goodWindows = 0;
                raiseBlockedUntil = elapsed + 30; // don't bounce straight back up
            } else if (frameCap ? fps >= frameCap - 0.5 : fps >= Math.min(tier.targetFps + 4, 58)) {
                const cap = Math.min(window.devicePixelRatio || 1, tier.maxPixelRatio);
                if (++goodWindows >= (frameCap ? 5 : 3) && dpr < cap && elapsed > raiseBlockedUntil && !tier.neverRaise) {
                    pendingDpr = Math.min(cap, +(dpr + 0.1).toFixed(2));
                    goodWindows = 0;
                }
            } else {
                goodWindows = 0;
            }
            onStats?.({ fps: Math.round(fps), dpr, tier: tier.name, lanterns: lanterns.count, cap: frameCap });
        }
    }
    frame();

    // Debug handle for development only (stripped from production builds).
    if (import.meta.env.DEV) window.__gwl = { renderer, scene, camera, water, lanterns, hero, controls, addWish, enterComposer, releaseComposer, cancelComposer, followOwn, stopFollow, addFeatured, setWishOfNight, followWishOfNight };

    // --- Resize & cleanup ----------------------------------------------------
    const onResize = () => {
        // rotating a phone: switch between the portrait and landscape view
        if (cameraMode === 'shore' && !maker.active && !follow.item) camera.fov = height() > width() * 1.05 ? 74 : 60;
        camera.aspect = width() / height();
        camera.updateProjectionMatrix();
        renderer.setSize(width(), height());
        composer.setSize(width(), height());
        water.setSize(width() * dpr, height() * dpr);
        updateViewportUniforms();
        lastRender = 0; // don't let the 30 fps cap leave the wiped canvas showing
    };
    window.addEventListener('resize', onResize);

    function dispose() {
        cancelAnimationFrame(animationId);
        timer.dispose();
        window.removeEventListener('resize', onResize);
        renderer.domElement.removeEventListener('wheel', onWheel);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        controls.dispose();
        sky.dispose();
        hills.dispose();
        water.dispose();
        lanterns.dispose();
        hero.dispose();
        labels.dispose();
        fireflies.dispose();
        fireworks?.dispose();
        christmas?.dispose();
        terrain.dispose();
        structures.dispose();
        vegetation.dispose();
        composer.passes.forEach(p => p.dispose?.());
        composer.dispose();
        rt.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
        renderer.domElement.remove();
    }

    return {
        addWish, resetWishes, setCameraMode, enterComposer, updateComposer, cancelComposer, releaseComposer,
        followOwn, stopFollow, addFeatured, addMine, setWishOfNight, followWishOfNight, followWish: (id) => { const it = lanterns.findByWishId(id); return it ? followLantern(it) : false; },
        hasOwn: () => ownItems.length > 0, ready, dispose,
    };
}
