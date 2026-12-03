import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

// Loads the pier, bridge, lanterns and rowboat (modelled in Blender) and
// applies the real materials by name.

const BASE = import.meta.env.BASE_URL || '/';

function loadTexture(loader, url, srgb, anisotropy) {
    const t = loader.load(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = anisotropy;
    return t;
}

export function createStructures(renderer, tier, { onLoaded } = {}) {
    const group = new THREE.Group();
    group.name = 'structures';

    const anisotropy = Math.min(tier.name === 'low' ? 2 : 8, renderer.capabilities.getMaxAnisotropy());
    const texLoader = new THREE.TextureLoader();
    const woodMap = loadTexture(texLoader, `${BASE}textures/wood_albedo.jpg`, true, anisotropy);
    const woodNormal = loadTexture(texLoader, `${BASE}textures/wood_normal.jpg`, false, anisotropy);
    const woodRough = loadTexture(texLoader, `${BASE}textures/wood_rough.jpg`, false, anisotropy);

    const materials = {
        Wood: new THREE.MeshStandardMaterial({
            map: woodMap, normalMap: woodNormal, roughnessMap: woodRough,
            normalScale: new THREE.Vector2(0.8, 0.8), vertexColors: true, roughness: 1, metalness: 0,
        }),
        Iron: new THREE.MeshStandardMaterial({ color: 0x141210, metalness: 0.8, roughness: 0.5 }),
        LanternGlass: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.15, 0.42) }),
        BoatPaint: new THREE.MeshStandardMaterial({
            color: 0x2b4a4c, normalMap: woodNormal, roughnessMap: woodRough, roughness: 1, metalness: 0,
        }),
        Rope: new THREE.MeshStandardMaterial({ color: 0x5a4c3a, roughness: 1, metalness: 0 }),
    };

    const lights = [];
    const glassMaterial = materials.LanternGlass;
    const baseGlass = glassMaterial.color.clone();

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
        const pierCount = tier.name === 'low' ? 1 : 2;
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
        onLoaded?.();
    }, undefined, (err) => {
        console.warn('Could not load lake structures:', err);
        onLoaded?.();
    });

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
            const avg = lights.length ? f / lights.length : 1;
            glassMaterial.color.copy(baseGlass).multiplyScalar(avg);
        },
        dispose() {
            Object.values(materials).forEach(m => m.dispose());
            [woodMap, woodNormal, woodRough].forEach(t => t.dispose());
            group.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
        },
    };
}
