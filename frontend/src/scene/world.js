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
import { LanternSystem } from './lanterns.js';
import { LabelPool } from './labels.js';
import { createFireflies } from './fireflies.js';
import { playPlip } from '../ambience.js';
import { createTerrain } from './terrain.js';
import { createStructures } from './structures.js';
import { createVegetation } from './vegetation.js';

const EYE = new THREE.Vector3(0, 2.0, 7);   // standing on the pier, 1.6 m above the deck
const RIPPLE_CENTER = new THREE.Vector2(0, -12); // open water beyond the pier end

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

function initialPosition(viewer) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 14 + Math.pow(Math.random(), 1.6) * 750;
    const y = 4 + Math.random() * (25 + radius * 0.28);
    return new THREE.Vector3(viewer.x + Math.cos(angle) * radius, y, viewer.z + Math.sin(angle) * radius);
}

export function createWorld(container, { tier, onLanternClick, onStats, cameraMode: initialCameraMode = 'shore' }) {
    const width = () => container.clientWidth || window.innerWidth;
    const height = () => container.clientHeight || window.innerHeight;

    // --- Renderer ------------------------------------------------------------
    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    let dpr = Math.min(window.devicePixelRatio || 1, tier.maxPixelRatio);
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
    let lanterns = null;

    function setCameraMode(mode) {
        if (mode === cameraMode) return;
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
            controls.maxDistance = 450;
            controls.minPolarAngle = THREE.MathUtils.degToRad(5);
            controls.maxPolarAngle = THREE.MathUtils.degToRad(100);
        } else {
            camera.fov = 60;
            camera.position.copy(EYE);
            const lookDir = new THREE.Vector3(0.05, 0.12, -1).normalize();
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
        if (cameraMode !== 'shore') return;
        e.preventDefault();
        camera.fov = THREE.MathUtils.clamp(camera.fov + e.deltaY * 0.02, 22, 70);
        camera.updateProjectionMatrix();
        updateViewportUniforms();
    };
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    // --- World ---------------------------------------------------------------
    const sky = createSky();
    scene.add(sky.mesh);

    const hills = createHills();
    scene.add(hills.group);

    // Moonlight + faint sky fill. Lanterns on the pier/bridge add warm point lights.
    const moonLight = new THREE.DirectionalLight(new THREE.Color(0.62, 0.70, 1.0), 0.55);
    moonLight.position.copy(sky.moonDir).multiplyScalar(200);
    scene.add(moonLight);
    const skyFill = new THREE.HemisphereLight(new THREE.Color(0.10, 0.13, 0.24), new THREE.Color(0.02, 0.018, 0.015), 0.9);
    scene.add(skyFill);

    const terrain = createTerrain(tier);
    scene.add(terrain.mesh);
    const structures = createStructures(renderer, tier);
    scene.add(structures.group);
    const vegetation = createVegetation(tier);
    scene.add(vegetation.group);

    const water = createWater(renderer, tier, RIPPLE_CENTER);
    scene.add(water.mesh);

    lanterns = new LanternSystem(tier.maxLanterns, { radialSegments: tier.name === 'low' ? 12 : 24 });
    scene.add(lanterns.group);

    const labels = new LabelPool(tier.labels);
    scene.add(labels.group);

    const fireflies = createFireflies(tier.fireflies, EYE);
    scene.add(fireflies.points);
    const updateViewportUniforms = () => {
        lanterns.setViewport(camera, height());
        fireflies.setScale(height() * dpr, camera.fov);
    };
    setCameraMode(initialCameraMode); // also sets the viewport uniforms

    // --- Post-processing -----------------------------------------------------
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: tier.msaa });
    const composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(dpr);
    composer.setSize(width(), height());
    composer.addPass(new RenderPass(scene, camera));

    const bloom = new UnrealBloomPass(new THREE.Vector2(width(), height()), 0.65, 0.5, 1.0);
    const bloomSetSize = bloom.setSize.bind(bloom);
    bloom.setSize = (w, h) => bloomSetSize(Math.round(w * tier.bloomScale), Math.round(h * tier.bloomScale));
    composer.addPass(bloom);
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
    let downX = 0, downY = 0;

    const onPointerDown = (e) => { downX = e.clientX; downY = e.clientY; };
    const onPointerUp = (e) => {
        if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return; // it was a drag
        const rect = renderer.domElement.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const item = lanterns.pick(x, y, camera, rect.width, rect.height);
        if (item) {
            onLanternClick?.(item.wish);
            return;
        }
        // Touch the water.
        ndc.set((x / rect.width) * 2 - 1, -(y / rect.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        if (raycaster.ray.intersectPlane(waterPlane, hit) && hit.distanceTo(camera.position) < 30) {
            water.ripples.addDrop(hit.x, hit.z, 0.22, 0.07);
            playPlip(0.6);
        }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // --- Wishes --------------------------------------------------------------
    const scheduled = []; // [timeLeft, fn]

    function addWish(wish, { live = false, own = false } = {}) {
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
            lanterns.add(wish, { position: pos, fadeIn: 0.6, own: true });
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
            lanterns.add(wish, { position: initialPosition(EYE), fadeIn: 2 + Math.random() * 4 });
        }
    }

    function resetWishes(list) {
        lanterns.clear();
        list.slice(-tier.maxLanterns).forEach(w => addWish(w));
    }

    // --- Loop ----------------------------------------------------------------
    const timer = new THREE.Timer();
    timer.connect(document); // ignores time spent in a hidden tab
    let elapsed = 0;
    let animationId = 0;
    let nextAmbientDrop = 2;
    let frames = 0, statTime = 0, goodWindows = 0;

    function applyPixelRatio(next) {
        dpr = next;
        renderer.setPixelRatio(dpr);
        composer.setPixelRatio(dpr);
        water.setSize(width() * dpr, height() * dpr);
        updateViewportUniforms();
    }

    function frame(timestamp) {
        animationId = requestAnimationFrame(frame);
        timer.update(timestamp);
        const dt = Math.min(timer.getDelta(), 0.1);
        elapsed += dt;

        controls.update();
        if (cameraMode === 'free' && camera.position.y < 0.6) camera.position.y = 0.6;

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
        structures.update(elapsed);
        vegetation.update(elapsed);
        if (film) film.uniforms.uTime.value = elapsed;

        composer.render(dt);

        // Adaptive resolution: hold the target frame rate.
        frames++;
        statTime += dt;
        if (statTime >= 2) {
            const fps = frames / statTime;
            frames = 0;
            statTime = 0;
            if (fps < tier.targetFps * 0.9 && dpr > tier.minPixelRatio) {
                applyPixelRatio(Math.max(tier.minPixelRatio, +(dpr - 0.1).toFixed(2)));
                goodWindows = 0;
            } else if (fps >= Math.min(tier.targetFps + 4, 58)) {
                const cap = Math.min(window.devicePixelRatio || 1, tier.maxPixelRatio);
                if (++goodWindows >= 3 && dpr < cap) {
                    applyPixelRatio(Math.min(cap, +(dpr + 0.1).toFixed(2)));
                    goodWindows = 0;
                }
            } else {
                goodWindows = 0;
            }
            onStats?.({ fps: Math.round(fps), dpr, tier: tier.name, lanterns: lanterns.count });
        }
    }
    frame();

    // Debug handle for development only (stripped from production builds).
    if (import.meta.env.DEV) window.__gwl = { renderer, scene, camera, water, lanterns, controls, addWish };

    // --- Resize & cleanup ----------------------------------------------------
    const onResize = () => {
        camera.aspect = width() / height();
        camera.updateProjectionMatrix();
        renderer.setSize(width(), height());
        composer.setSize(width(), height());
        water.setSize(width() * dpr, height() * dpr);
        updateViewportUniforms();
    };
    window.addEventListener('resize', onResize);

    function dispose() {
        cancelAnimationFrame(animationId);
        timer.dispose();
        window.removeEventListener('resize', onResize);
        renderer.domElement.removeEventListener('wheel', onWheel);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        controls.dispose();
        sky.dispose();
        hills.dispose();
        water.dispose();
        lanterns.dispose();
        labels.dispose();
        fireflies.dispose();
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

    return { addWish, resetWishes, setCameraMode, dispose };
}
