import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

// Loads the pier, bridge, lanterns and rowboat (modelled in Blender) and
// applies the real materials by name.

const BASE = import.meta.env.BASE_URL || '/';
const MAX_LANTERNS = 4;

// Frosted glass lit by a candle: a small visible flame, a hot glow around
// it and warm amber falling off towards the iron frame.
function createGlassMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: {
            ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
            uCenters: { value: Array.from({ length: MAX_LANTERNS }, () => new THREE.Vector3(0, -999, 0)) },
            uCount: { value: 0 },
            uFlicker: { value: 1 },
            uTime: { value: 0 },
        },
        vertexShader: /* glsl */ `
            varying vec3 vWorld;
            varying vec3 vNormalW;
            #include <fog_pars_vertex>
            void main() {
                vec4 w = modelMatrix * vec4(position, 1.0);
                vWorld = w.xyz;
                vNormalW = normalize(mat3(modelMatrix) * normal);
                vec4 mvPosition = viewMatrix * w;
                gl_Position = projectionMatrix * mvPosition;
                #include <fog_vertex>
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 uCenters[${MAX_LANTERNS}];
            uniform int uCount;
            uniform float uFlicker;
            uniform float uTime;
            varying vec3 vWorld;
            varying vec3 vNormalW;
            #include <fog_pars_fragment>
            void main() {
                vec3 c = uCenters[0];
                float best = 1e9;
                for (int i = 0; i < ${MAX_LANTERNS}; i++) {
                    if (i >= uCount) break;
                    float d = distance(vWorld, uCenters[i]);
                    if (d < best) { best = d; c = uCenters[i]; }
                }
                // offset within the pane (remove the component along the face normal)
                vec3 p = vWorld - c;
                vec3 n = normalize(vNormalW);
                vec3 q = p - n * dot(p, n);
                float sway = 0.004 * sin(uTime * 9.0) + 0.003 * sin(uTime * 23.0);
                vec2 f = vec2(length(q.xz - n.xz * dot(q.xz, n.xz)) + sway, q.y + 0.03);
                // flame: a small teardrop above the wick
                float fy = f.y / 0.045;
                float flame = 1.0 - smoothstep(0.7, 1.0, length(vec2(f.x / (0.016 * (1.0 - 0.6 * clamp(fy, 0.0, 1.0))), fy)));
                float glow = exp(-dot(f, f) / 0.0035);
                float wide = exp(-dot(f, f) / 0.02);
                vec3 col = vec3(0.32, 0.12, 0.035)                 // frosted glass at the frame
                         + vec3(0.9, 0.42, 0.13) * wide
                         + vec3(1.4, 0.8, 0.32) * glow;
                col *= uFlicker;
                col = mix(col, vec3(5.0, 3.2, 1.6) * uFlicker, flame);
                gl_FragColor = vec4(col, 1.0);
                #include <fog_fragment>
            }`,
        fog: true,
    });
}

function loadTexture(loader, url, srgb, anisotropy, pending) {
    let done;
    pending.push(new Promise(resolve => { done = resolve; }));
    const t = loader.load(url, done, undefined, done);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = anisotropy;
    return t;
}

export function createStructures(renderer, tier, { onLoaded } = {}) {
    const group = new THREE.Group();
    group.name = 'structures';

    const anisotropy = Math.min(tier.name === 'low' || tier.name === 'phone' ? 4 : 8, renderer.capabilities.getMaxAnisotropy());
    const texLoader = new THREE.TextureLoader();
    const pending = []; // everything the pier needs before it can be shown
    let modelDone;
    pending.push(new Promise(resolve => { modelDone = resolve; }));
    const woodMap = loadTexture(texLoader, `${BASE}textures/wood_albedo.webp`, true, anisotropy, pending);
    const woodNormal = loadTexture(texLoader, `${BASE}textures/wood_normal.webp`, false, anisotropy, pending);
    const woodRough = loadTexture(texLoader, `${BASE}textures/wood_rough.webp`, false, anisotropy, pending);

    const materials = {
        Wood: new THREE.MeshStandardMaterial({
            map: woodMap, normalMap: woodNormal, roughnessMap: woodRough,
            normalScale: new THREE.Vector2(0.8, 0.8), vertexColors: true, roughness: 1, metalness: 0,
        }),
        Iron: new THREE.MeshStandardMaterial({ color: 0x141210, metalness: 0.8, roughness: 0.5 }),
        LanternGlass: createGlassMaterial(),
        BoatPaint: new THREE.MeshStandardMaterial({
            color: 0x2b4a4c, normalMap: woodNormal, roughnessMap: woodRough, roughness: 1, metalness: 0,
        }),
        Rope: new THREE.MeshStandardMaterial({ color: 0x5a4c3a, roughness: 1, metalness: 0 }),
    };

    const lights = [];
    const glassMaterial = materials.LanternGlass;

    const draco = new DRACOLoader();
    draco.setDecoderPath(`${BASE}draco/`);
    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);

    loader.load(`${BASE}models/lake_structures.glb`, (gltf) => {
        const anchors = [];
        gltf.scene.traverse((obj) => {
            if (obj.isMesh) {
                const name = obj.material?.name;
                if (materials[name]) {
                    obj.material.dispose();
                    obj.material = materials[name];
                }
            } else if (obj.name.startsWith('Light_')) {
                anchors.push(obj);
            }
        });
        group.add(gltf.scene);
        gltf.scene.updateMatrixWorld(true);

        // Warm lights: the two pier lanterns always (they light the deck you
        // stand on), plus the bridge lanterns closest to the centre.
        const maxBridge = { low: 0, medium: 2, high: 4, ultra: 6 }[tier.name] ?? 2;
        const pier = anchors.filter(a => a.name.startsWith('Light_Pier'));
        const bridge = anchors
            .filter(a => a.name.startsWith('Light_Bridge'))
            .map(a => ({ a, p: a.getWorldPosition(new THREE.Vector3()) }))
            .sort((u, v) => Math.abs(u.p.x) - Math.abs(v.p.x))
            .slice(0, maxBridge)
            .map(o => o.a);
        // every lantern's centre, so the glass shader knows where its candle is
        anchors.slice(0, MAX_LANTERNS).forEach((a, i) => {
            a.getWorldPosition(glassMaterial.uniforms.uCenters.value[i]);
        });
        glassMaterial.uniforms.uCount.value = Math.min(anchors.length, MAX_LANTERNS);
        const pierCount = tier.name === 'low' || tier.name === 'phone' ? 1 : 2;
        [...pier.slice(0, pierCount), ...bridge].forEach((a, i) => {
            const isPier = a.name.startsWith('Light_Pier');
            const light = new THREE.PointLight(0xffa155, isPier ? 4.0 : 6.0, isPier ? 12 : 16, 2);
            light.position.copy(a.getWorldPosition(new THREE.Vector3()));
            light.userData.base = light.intensity;
            light.userData.seed = i * 1.7;
            group.add(light);
            lights.push(light);
        });
        draco.dispose();
        modelDone();
    }, undefined, (err) => {
        console.warn('Could not load lake structures:', err);
        modelDone();
    });

    Promise.all(pending).then(() => onLoaded?.());

    return {
        group,
        update(time) {
            // candle flicker on the lantern lights and glass
            let f = 0;
            for (const l of lights) {
                const s = l.userData.seed;
                const k = 0.85 + 0.1 * Math.sin(time * 7.3 + s) + 0.05 * Math.sin(time * 17.1 + s * 3);
                l.intensity = l.userData.base * k;
                f += k;
            }
            glassMaterial.uniforms.uFlicker.value = lights.length ? f / lights.length : 1;
            glassMaterial.uniforms.uTime.value = time;
        },
        dispose() {
            Object.values(materials).forEach(m => m.dispose());
            [woodMap, woodNormal, woodRough].forEach(t => t.dispose());
            group.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
        },
    };
}
