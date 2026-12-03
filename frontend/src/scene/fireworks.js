import * as THREE from 'three';
import { playBoom } from '../ambience.js';

// Distant fireworks over the hills. A fixed pool of particles is simulated on
// the CPU (a few hundred at a time) and drawn as additive HDR points, so the
// bursts bloom and reflect in the lake.

const COLORS = [
    [1.0, 0.55, 0.2], [1.0, 0.85, 0.45], [1.0, 0.35, 0.45], [0.55, 0.75, 1.0],
    [0.6, 1.0, 0.6], [0.85, 0.55, 1.0], [1.0, 0.95, 0.9],
];

const vertexShader = /* glsl */ `
attribute vec3 aColor;
attribute float aLife;
uniform float uScale;
varying vec3 vColor;
varying float vLife;
void main() {
    vColor = aColor;
    vLife = aLife;
    vec4 mv = viewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(2.2 * uScale / max(-mv.z, 1.0), 1.5, 10.0) * step(0.001, aLife);
}
`;

const fragmentShader = /* glsl */ `
varying vec3 vColor;
varying float vLife;
void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d);
    // bright, then cooling and sparkling out
    float sparkle = vLife < 0.35 ? step(0.5, fract(sin(gl_FragCoord.x * 12.9 + gl_FragCoord.y * 78.2 + vLife * 400.0) * 43758.5)) : 1.0;
    // fade in over the first instant: at detonation every spark overlaps
    float birth = smoothstep(1.0, 0.94, vLife);
    gl_FragColor = vec4(vColor * a * (0.3 + 3.2 * vLife * vLife) * sparkle * birth, 1.0);
}
`;

export function createFireworks(tier, viewer) {
    const perBurst = { phone: 60, low: 50, medium: 110, high: 180, ultra: 260 }[tier.name] ?? 110;
    const capacity = perBurst * 6;
    const pos = new Float32Array(capacity * 3);
    const col = new Float32Array(capacity * 3);
    const life = new Float32Array(capacity);
    const vel = new Float32Array(capacity * 3);
    const decay = new Float32Array(capacity);
    let cursor = 0;

    const geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    const colAttr = new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage);
    const lifeAttr = new THREE.BufferAttribute(life, 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', posAttr);
    geometry.setAttribute('aColor', colAttr);
    geometry.setAttribute('aLife', lifeAttr);
    const material = new THREE.ShaderMaterial({
        vertexShader, fragmentShader,
        uniforms: { uScale: { value: 800 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.name = 'fireworks';

    const rockets = []; // { p, v, t, color }
    let next = 1.5;
    let intensity = 1;

    function burst(at, color) {
        const n = perBurst;
        const speed = 28 + Math.random() * 16;
        const twoTone = Math.random() < 0.35 ? COLORS[Math.floor(Math.random() * COLORS.length)] : null;
        for (let k = 0; k < n; k++) {
            const i = cursor;
            cursor = (cursor + 1) % capacity;
            // uniform directions on a sphere
            const u = Math.random() * 2 - 1;
            const th = Math.random() * Math.PI * 2;
            const r = Math.sqrt(1 - u * u);
            const s = speed * (0.85 + Math.random() * 0.15);
            vel.set([r * Math.cos(th) * s, u * s, r * Math.sin(th) * s], i * 3);
            pos.set([at.x, at.y, at.z], i * 3);
            const c = twoTone && k % 2 ? twoTone : color;
            col.set(c, i * 3);
            life[i] = 1;
            decay[i] = 0.35 + Math.random() * 0.2;
        }
        const dist = at.distanceTo(viewer);
        playBoom(Math.min(1, 300 / dist), dist / 343); // sound arrives later
    }

    function launch() {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.6; // over the far shore
        const r = 260 + Math.random() * 260;
        const p = new THREE.Vector3(viewer.x + Math.cos(angle) * r, 20, viewer.z + Math.sin(angle) * r);
        rockets.push({
            p, v: new THREE.Vector3((Math.random() - 0.5) * 4, 40 + Math.random() * 14, 0),
            t: 1.5 + Math.random() * 0.5,
            color: COLORS[Math.floor(Math.random() * COLORS.length)],
            trail: cursor,
        });
        cursor = (cursor + 1) % capacity;
    }

    return {
        points,
        /** 0 = off, 1 = normal show, >1 = finale */
        setIntensity(v) { intensity = v; },
        update(dt) {
            if (intensity > 0) {
                next -= dt;
                if (next <= 0) {
                    launch();
                    if (intensity > 1.5 && Math.random() < 0.6) launch();
                    next = (2.5 + Math.random() * 4) / intensity;
                }
            }
            for (let i = rockets.length - 1; i >= 0; i--) {
                const r = rockets[i];
                r.t -= dt;
                r.v.y -= 9.8 * dt;
                r.p.addScaledVector(r.v, dt);
                // a single dim spark marks the rising rocket
                const j = r.trail;
                pos.set([r.p.x, r.p.y, r.p.z], j * 3);
                col.set([1.0, 0.7, 0.4], j * 3);
                life[j] = 0.25;
                if (r.t <= 0) {
                    life[j] = 0;
                    burst(r.p, r.color);
                    rockets.splice(i, 1);
                }
            }
            const drag = Math.exp(-1.6 * dt);
            for (let i = 0; i < capacity; i++) {
                if (life[i] <= 0) continue;
                if (rockets.some(r => r.trail === i)) continue;
                vel[i * 3] *= drag;
                vel[i * 3 + 1] = vel[i * 3 + 1] * drag - 6.0 * dt;
                vel[i * 3 + 2] *= drag;
                pos[i * 3] += vel[i * 3] * dt;
                pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
                pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
                life[i] = Math.max(0, life[i] - decay[i] * dt);
            }
            posAttr.needsUpdate = colAttr.needsUpdate = lifeAttr.needsUpdate = true;
        },
        setScale(heightPx, fov) {
            material.uniforms.uScale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
        },
        dispose() { geometry.dispose(); material.dispose(); },
    };
}
