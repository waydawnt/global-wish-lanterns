import * as THREE from 'three';
import { shoreZ, landDistance, terrainHeight, fbm2 } from './terrain.js';

// Quiet, dark framing for the lanterns: reeds + cattails in the shallows,
// lily pads near the pier, and pine woods on the banks. Nothing here glows. Every kind is a single
// InstancedMesh (one draw call each).

function rng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Wind sway added to a standard material: bends with height (local y).
function addSway(material, uniforms, strength) {
    material.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = uniforms.uTime;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float uTime;')
            .replace('#include <begin_vertex>', `
                #include <begin_vertex>
                #ifdef USE_INSTANCING
                    vec3 iPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
                #else
                    vec3 iPos = vec3(0.0);
                #endif
                float bend = position.y * position.y;
                float w = sin(uTime * 0.9 + iPos.x * 0.15 + iPos.z * 0.11) * 0.6
                        + sin(uTime * 2.3 + iPos.x * 0.7) * 0.25;
                transformed.x += w * bend * ${strength.toFixed(3)};
                transformed.z += w * bend * ${(strength * 0.5).toFixed(3)};
            `);
    };
}

function reedGeometry() {
    // A thin tapered blade with 4 segments, slightly curved, two-sided.
    const segs = 4;
    const pos = [];
    const idx = [];
    for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const w = 0.018 * (1 - t) + 0.002;
        const bend = t * t * 0.12;
        pos.push(-w, t, bend, w, t, bend);
    }
    for (let i = 0; i < segs; i++) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
}

function pineGeometry(heightSegments = 1) {
    const parts = [];
    const trunk = new THREE.CylinderGeometry(0.12, 0.18, 1.6, 6);
    trunk.translate(0, 0.8, 0);
    parts.push(trunk);
    const tiers = 4;
    for (let i = 0; i < tiers; i++) {
        const r = 1.5 * (1 - i / (tiers + 0.6));
        const h = 2.4 - i * 0.25;
        const c = new THREE.ConeGeometry(r, h, 7, heightSegments);
        c.translate(0, 1.4 + i * 1.25 + h / 2, 0);
        parts.push(c);
    }
    const merged = mergeGeometries(parts);
    parts.forEach(p => p.dispose());
    return merged;
}

function mergeGeometries(geoms) {
    // tiny merge for non-indexed + indexed simple geometries (position/normal only)
    const pos = [];
    const nrm = [];
    for (const g of geoms) {
        const gg = g.index ? g.toNonIndexed() : g;
        pos.push(...gg.attributes.position.array);
        nrm.push(...gg.attributes.normal.array);
        if (gg !== g) gg.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    return out;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

/** Paint snow on the lower edge and the tip of every tier of branches. */
function addSnow(geometry) {
    const pos = geometry.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const green = [0.030, 0.062, 0.058], snow = [0.80, 0.90, 1.0];
    for (let i = 0; i < pos.count; i += 3) {
        // one triangle at a time: cone sides have two corners on the rim
        const ys = [pos.getY(i), pos.getY(i + 1), pos.getY(i + 2)];
        const top = Math.max(...ys);
        for (let k = 0; k < 3; k++) {
            const tip = ys[k] === top && top > 1.7;
            colors.set(tip ? snow : green, (i + k) * 3);
        }
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

export function createVegetation(tier, { winter = false } = {}) {
    const r = rng(1234);
    const group = new THREE.Group();
    group.name = 'vegetation';
    const uniforms = { uTime: { value: 0 } };
    const scale = tier.vegetationScale ?? { low: 0.35, medium: 0.7, high: 1, ultra: 1.4 }[tier.name] ?? 1;
    const disposables = [];

    // --- Reeds & cattails in clumps along the shallows ---------------------
    const reedCount = Math.round(3200 * scale);
    const reedGeo = reedGeometry();
    const reedMat = new THREE.MeshStandardMaterial({ color: winter ? 0x8793a6 : 0x2a3518, roughness: 0.9, side: THREE.DoubleSide });
    addSway(reedMat, uniforms, 0.05);
    const reeds = new THREE.InstancedMesh(reedGeo, reedMat, reedCount);
    const headGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.28, 6);
    headGeo.translate(0, 0, 0);
    const headMat = new THREE.MeshStandardMaterial({ color: 0x3a2617, roughness: 1 });
    const heads = new THREE.InstancedMesh(headGeo, headMat, Math.ceil(reedCount * 0.08));
    let reedN = 0, headN = 0;
    const clumps = Math.round(reedCount / 55);
    for (let c = 0; c < clumps && reedN < reedCount; c++) {
        // along the shore, mostly within 90 m of the pier, never on the pier
        const x = (r() * 2 - 1) * (r() < 0.7 ? 60 : 150);
        if (Math.abs(x) < 2.6) continue;
        const zs = shoreZ(x) - 0.5 - r() * 4.5;  // shallow water, just off the beach
        const n = 30 + Math.floor(r() * 50);
        for (let k = 0; k < n && reedN < reedCount; k++) {
            const px = x + (r() - 0.5) * 3.5;
            const pz = zs + (r() - 0.5) * 2.5;
            if (Math.abs(px) < 2.4 && pz < 27) continue;
            const ground = Math.max(terrainHeight(px, pz), -0.6);
            const h = 1.1 + r() * 1.3;
            _p.set(px, ground, pz);
            _e.set((r() - 0.5) * 0.2, r() * Math.PI * 2, (r() - 0.5) * 0.2);
            _q.setFromEuler(_e);
            _s.set(1, h - ground * 0.3, 1);
            reeds.setMatrixAt(reedN++, _m.compose(_p, _q, _s));
            if (r() < 0.08 && headN < heads.count) {
                _p.set(px, ground + h * 0.92, pz);
                _s.set(1, 1, 1);
                heads.setMatrixAt(headN++, _m.compose(_p, _q, _s));
            }
        }
    }
    reeds.count = reedN;
    heads.count = headN;
    group.add(reeds, heads);
    disposables.push(reedGeo, reedMat, headGeo, headMat);

    // --- Lily pads (dark, matte) -----------------------------------------
    const padCount = Math.round(110 * Math.max(scale, 0.5));
    const padShape = new THREE.Shape();
    padShape.moveTo(0, 0);
    padShape.absarc(0, 0, 1, 0.25, Math.PI * 2 - 0.05, false);
    padShape.lineTo(0, 0);
    const padGeo = new THREE.ShapeGeometry(padShape, 16);
    padGeo.rotateX(-Math.PI / 2);
    const padMat = new THREE.MeshStandardMaterial({ color: 0x0f1a0a, roughness: 0.85, metalness: 0 });
    const pads = new THREE.InstancedMesh(padGeo, padMat, padCount);
    let padN = 0;
    const padGroups = 14;
    for (let g = 0; g < padGroups; g++) {
        const side = g % 2 ? 1 : -1;
        const cx = side * (3.5 + r() * 25);
        const cz = shoreZ(cx) - 4 - r() * 14;
        const n = Math.floor(padCount / padGroups);
        for (let k = 0; k < n && padN < padCount; k++) {
            const px = cx + (r() - 0.5) * 7;
            const pz = cz + (r() - 0.5) * 5;
            if (Math.abs(px) < 2.2 && pz < 27) continue;
            if (landDistance(px, pz) > -1) continue;
            const s = 0.2 + r() * 0.3;
            _p.set(px, 0.012 + r() * 0.004, pz);
            _e.set(0, r() * Math.PI * 2, 0);
            _q.setFromEuler(_e);
            _s.set(s, 1, s);
            pads.setMatrixAt(padN++, _m.compose(_p, _q, _s));
        }
    }
    pads.count = padN;
    pads.name = 'lilypads';
    group.add(pads);
    disposables.push(padGeo, padMat);

    // --- Pine woods on the banks -----------------------------------------
    const treeCount = Math.round(900 * scale);
    const pineGeo = pineGeometry(winter ? 2 : 1);
    if (winter) addSnow(pineGeo);
    const pineMat = new THREE.MeshStandardMaterial(winter
        ? { vertexColors: true, roughness: 0.95, emissive: 0x070c14 }
        : { color: 0x0c140c, roughness: 0.95 });
    addSway(pineMat, uniforms, 0.0012);
    if (winter) {
        // let the snow catch the moonlight, so it shows at night
        const sway = pineMat.onBeforeCompile;
        pineMat.onBeforeCompile = (shader) => {
            sway(shader);
            shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
                '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * 0.055;');
        };
    }
    const pines = new THREE.InstancedMesh(pineGeo, pineMat, treeCount);
    let treeN = 0;
    for (let tries = 0; tries < treeCount * 6 && treeN < treeCount; tries++) {
        const x = (r() * 2 - 1) * 400;
        const z = -380 + r() * 760;
        const d = landDistance(x, z);
        if (d < 6) continue;
        if (Math.hypot(x, z) > 405) continue;
        // keep the view along the pier open
        if (Math.abs(x) < 12 && z < 60) continue;
        // forest density follows noise: clearings and groves
        if (fbm2(x * 0.02, z * 0.02, 3) < 0.45 + 0.1 * r()) continue;
        const s = 0.8 + r() * 1.1;
        _p.set(x, terrainHeight(x, z) - 0.2, z);
        _e.set((r() - 0.5) * 0.06, r() * Math.PI * 2, (r() - 0.5) * 0.06);
        _q.setFromEuler(_e);
        _s.set(s, s * (0.9 + r() * 0.5), s);
        pines.setMatrixAt(treeN++, _m.compose(_p, _q, _s));
    }
    pines.count = treeN;
    group.add(pines);
    disposables.push(pineGeo, pineMat);

    for (const m of [reeds, heads, pads, pines]) {
        m.instanceMatrix.needsUpdate = true;
        m.computeBoundingSphere();
    }

    return {
        group,
        update(time) { uniforms.uTime.value = time; },
        dispose() { disposables.forEach(d => d.dispose()); },
    };
}
