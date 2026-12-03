import * as THREE from 'three';
import { NOISE_GLSL } from './shaders/noise.glsl.js';

// All lanterns are drawn with two InstancedMeshes (paper shell + flame), so
// 1,500 lanterns cost two draw calls. Motion is simulated on the CPU with a
// cheap buoyancy + wind model.

const LANTERN_HEIGHT = 1.2;
const FLAME_Y = 0.14;

// Paper tints (linear RGB): warm white, amber, peach, rose-gold.
const PAPER_TINTS = [
    [1.0, 0.50, 0.17],
    [1.0, 0.42, 0.11],
    [1.0, 0.56, 0.24],
    [1.0, 0.38, 0.13],
    [1.0, 0.60, 0.30],
];

function lanternGeometry(radialSegments) {
    // Sky-lantern profile: open bottom ring, widening body, rounded crown.
    const pts = [
        [0.30, 0.00], [0.33, 0.12], [0.38, 0.35], [0.43, 0.62], [0.46, 0.86],
        [0.46, 1.00], [0.43, 1.09], [0.36, 1.15], [0.24, 1.19], [0.10, 1.20], [0.0, 1.20],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const g = new THREE.LatheGeometry(pts, radialSegments);
    g.deleteAttribute('uv');
    return g;
}


// Shared vertex helper: keeps far lanterns at least uMinPx tall on screen so
// they read as warm lanterns, never as star-like points.
const MIN_SIZE_GLSL = /* glsl */ `
uniform float uPixelAngle;   // radians per pixel (vertical)
uniform float uMinPx;
float lanternEnlarge(out vec3 centre) {
    centre = vec3(0.0, ${(0.6).toFixed(2)}, 0.0);
    vec4 c = viewMatrix * modelMatrix * instanceMatrix * vec4(centre, 1.0);
    float s = length(instanceMatrix[0].xyz);
    float px = (${LANTERN_HEIGHT.toFixed(2)} * s) / max(-c.z * uPixelAngle, 1e-6);
    return max(1.0, uMinPx / max(px, 1e-3));
}
`;

const lanternVertex = /* glsl */ `
attribute vec3 aTint;
attribute vec2 aSeed;          // x = random seed, y = brightness boost
varying vec3 vLocal;
varying vec3 vTint;
varying vec2 vSeed;
varying float vFar;
${MIN_SIZE_GLSL}
#include <fog_pars_vertex>
void main() {
    vLocal = position;
    vTint = aTint;
    vSeed = aSeed;
    vec3 centre;
    float k = lanternEnlarge(centre);
    vFar = k;
    vec3 p = (position - centre) * k + centre;
    vec4 mvPosition = viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
}
`;

const lanternFragment = /* glsl */ `
uniform float uTime;
varying vec3 vLocal;
varying vec3 vTint;
varying vec2 vSeed;
varying float vFar;
#include <fog_pars_fragment>
${NOISE_GLSL}

void main() {
    float h = vLocal.y / ${LANTERN_HEIGHT.toFixed(2)};

    // Candle flicker: smooth noise, unique per lantern.
    float flick = 0.82 + 0.18 * vnoise(vec3(uTime * 6.0, vSeed.x * 50.0, 0.0))
                       + 0.06 * sin(uTime * 23.0 + vSeed.x * 90.0);

    // Light from the flame falls off across the paper.
    vec3 flamePos = vec3(0.0, ${FLAME_Y.toFixed(2)}, 0.0);
    float d = length(vLocal - flamePos);
    float light = 1.0 / (1.0 + d * d * 3.2);

    // Paper fibres and slight wrinkles.
    float fibre = 0.9 + 0.1 * vnoise(vLocal * vec3(26.0, 9.0, 26.0) + vSeed.x * 10.0);

    // Bamboo frame: 8 vertical ribs and the bottom hoop cast dark lines.
    float a = atan(vLocal.z, vLocal.x) / 6.2831853 * 8.0;
    float rib = 1.0 - 0.55 * (1.0 - smoothstep(0.0, 0.05, abs(fract(a) - 0.5) - 0.44));
    float hoop = mix(0.25, 1.0, smoothstep(0.02, 0.05, h));

    // The crown is gathered, thicker paper: dimmer and warmer.
    float crown = mix(1.0, 0.55, smoothstep(0.85, 1.0, h));

    // Hotter (yellower) close to the flame, deep amber further away.
    vec3 col = (vTint * light + vec3(1.0, 0.72, 0.38) * light * light * 0.7) * fibre * rib * hoop * crown * flick;
    // Seen from inside (through the open bottom) the paper is brighter.
    col *= gl_FrontFacing ? 3.2 : 5.5;
    col *= vSeed.y;
    // Enlarged distant lanterns glow a little stronger (a soft warm halo
    // through bloom), clearly different from cool pin-point stars.
    col *= mix(1.0, 1.8, smoothstep(1.0, 3.0, vFar));

    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
}
`;

const flameFragment = /* glsl */ `
uniform float uTime;
varying vec2 vSeed;
#include <fog_pars_fragment>
${NOISE_GLSL}
void main() {
    float flick = 0.75 + 0.25 * vnoise(vec3(uTime * 9.0, vSeed.x * 50.0, 3.0));
    gl_FragColor = vec4(vec3(9.0, 4.2, 1.3) * flick * vSeed.y, 1.0);
    #include <fog_fragment>
}
`;

const flameVertex = /* glsl */ `
attribute vec2 aSeed;
varying vec2 vSeed;
${MIN_SIZE_GLSL}
#include <fog_pars_vertex>
void main() {
    vSeed = aSeed;
    vec3 centre;
    float k = lanternEnlarge(centre);
    vec3 p = (position + vec3(0.0, ${FLAME_Y.toFixed(2)}, 0.0) - centre) * k + centre;
    vec4 mvPosition = viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
}
`;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _v = new THREE.Vector3();

export class LanternSystem {
    constructor(capacity, { radialSegments = 24 } = {}) {
        this.capacity = capacity;
        this.count = 0;
        this.next = 0; // ring-buffer cursor once full
        this.items = new Array(capacity);
        this.time = 0;

        this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
            uTime: { value: 0 },
            uPixelAngle: { value: 0.001 },
            uMinPx: { value: 3.5 },
        }]);

        const shellGeo = lanternGeometry(radialSegments);
        this.tint = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
        this.seed = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
        this.tint.setUsage(THREE.DynamicDrawUsage);
        this.seed.setUsage(THREE.DynamicDrawUsage);
        shellGeo.setAttribute('aTint', this.tint);
        shellGeo.setAttribute('aSeed', this.seed);

        const shellMat = new THREE.ShaderMaterial({
            vertexShader: lanternVertex,
            fragmentShader: lanternFragment,
            uniforms: this.uniforms,
            side: THREE.DoubleSide,
            fog: true,
        });
        this.shell = new THREE.InstancedMesh(shellGeo, shellMat, capacity);
        this.shell.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.shell.frustumCulled = false;
        this.shell.count = 0;
        this.shell.name = 'lanterns';

        const flameGeo = new THREE.SphereGeometry(0.06, 8, 6);
        flameGeo.scale(1, 1.6, 1);
        flameGeo.setAttribute('aSeed', this.seed);
        const flameMat = new THREE.ShaderMaterial({
            vertexShader: flameVertex,
            fragmentShader: flameFragment,
            uniforms: this.uniforms,
            fog: true,
        });
        this.flames = new THREE.InstancedMesh(flameGeo, flameMat, capacity);
        this.flames.instanceMatrix = this.shell.instanceMatrix; // share transforms
        this.flames.frustumCulled = false;
        this.flames.count = 0;

        this.group = new THREE.Group();
        this.group.add(this.shell, this.flames);
    }

    /**
     * Add a lantern. Returns its index.
     * @param {object} wish  { message, author, createdAt }
     * @param {object} opts  { position: Vector3, fadeIn: seconds, own: bool }
     */
    add(wish, { position, fadeIn = 3, own = false } = {}) {
        let i;
        if (this.count < this.capacity) {
            i = this.count++;
        } else {
            i = this.next;
            this.next = (this.next + 1) % this.capacity;
        }
        const r = Math.random();
        const item = {
            wish,
            own,
            pos: position.clone(),
            vel: new THREE.Vector3(0, 0, 0),
            rise: 0.35 + Math.random() * 0.45,      // terminal rise speed m/s
            phase: Math.random() * Math.PI * 2,
            spin: (Math.random() - 0.5) * 0.25,     // slow yaw rad/s
            yaw: Math.random() * Math.PI * 2,
            age: 0,
            fadeIn,
            scale: 0.9 + Math.random() * 0.25,
        };
        this.items[i] = item;

        const tint = PAPER_TINTS[Math.floor(r * PAPER_TINTS.length)];
        this.tint.setXYZ(i, tint[0], tint[1], tint[2]);
        this.seed.setXY(i, Math.random(), own ? 1.5 : 0.85 + Math.random() * 0.3);
        this.tint.needsUpdate = true;
        this.seed.needsUpdate = true;

        this.shell.count = this.flames.count = this.count;
        return i;
    }

    clear() {
        this.count = 0;
        this.next = 0;
        this.items.fill(undefined);
        this.shell.count = this.flames.count = 0;
    }

    /** Where a recycled lantern re-enters the sky. */
    respawn(item, viewer) {
        const angle = Math.random() * Math.PI * 2;
        const radius = 60 + Math.pow(Math.random(), 1.4) * 800;
        item.pos.set(viewer.x + Math.cos(angle) * radius, 2 + Math.random() * 25, viewer.z + Math.sin(angle) * radius);
        item.vel.set(0, 0, 0);
        item.age = 0;
        item.fadeIn = 4;
    }

    /** Call when the camera FOV or viewport height changes. */
    setViewport(camera, heightPx) {
        this.uniforms.uPixelAngle.value = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.max(1, heightPx);
    }

    update(dt, time, viewer) {
        this.time = time;
        this.uniforms.uTime.value = time;
        const arr = this.shell.instanceMatrix.array;

        for (let i = 0; i < this.count; i++) {
            const it = this.items[i];
            it.age += dt;

            // Wind: steady breeze plus slow, large swirls shared by
            // neighbouring lanterns so they drift together.
            const p = it.pos;
            const wx = 0.22 + 0.35 * Math.sin(p.z * 0.011 + time * 0.05) + 0.12 * Math.sin(p.y * 0.05 + time * 0.13);
            const wz = -0.30 + 0.35 * Math.cos(p.x * 0.009 - time * 0.04) + 0.12 * Math.cos(p.y * 0.04 + time * 0.11);

            // Buoyancy with drag towards terminal velocity (first seconds:
            // slow lift-off as the air inside heats).
            const lift = Math.min(1, it.age / 6);
            const k = Math.min(1, dt * 0.6);
            it.vel.x += (wx * lift - it.vel.x) * k;
            it.vel.z += (wz * lift - it.vel.z) * k;
            it.vel.y += (it.rise * (0.35 + 0.65 * lift) - it.vel.y) * k;
            p.addScaledVector(it.vel, dt);

            if (p.y > 280 || Math.abs(p.x - viewer.x) > 1500 || Math.abs(p.z - viewer.z) > 1500) {
                this.respawn(it, viewer);
            }

            // Pendulum sway + lean into the wind + slow spin.
            it.yaw += it.spin * dt;
            const sway = 0.05 + 0.03 * Math.sin(time * 0.3 + it.phase);
            _e.set(
                Math.sin(time * 0.7 + it.phase) * sway - it.vel.z * 0.08,
                it.yaw,
                Math.cos(time * 0.55 + it.phase * 1.3) * sway + it.vel.x * 0.08,
            );
            _q.setFromEuler(_e);
            const grow = Math.min(1, it.age / it.fadeIn);
            const s = it.scale * (grow * grow * (3 - 2 * grow));
            _s.set(s, s, s);
            _m.compose(p, _q, _s);
            _m.toArray(arr, i * 16);
        }
        this.shell.instanceMatrix.needsUpdate = true;
    }

    /**
     * Screen-space picking: the lantern nearest to the click (in pixels),
     * preferring closer lanterns. Works even for tiny distant lanterns.
     */
    pick(clientX, clientY, camera, width, height) {
        let best = -1;
        let bestScore = Infinity;
        for (let i = 0; i < this.count; i++) {
            const it = this.items[i];
            _p.copy(it.pos);
            _p.y += LANTERN_HEIGHT * 0.5 * it.scale;
            _v.copy(_p).project(camera);
            if (_v.z > 1 || _v.z < -1) continue;
            const sx = (_v.x * 0.5 + 0.5) * width;
            const sy = (-_v.y * 0.5 + 0.5) * height;
            const dpx = Math.hypot(sx - clientX, sy - clientY);
            const distance = camera.position.distanceTo(_p);
            const radiusPx = Math.max(16, (0.7 * it.scale / distance) * (height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2))));
            if (dpx > radiusPx) continue;
            const score = dpx / radiusPx + distance * 0.002;
            if (score < bestScore) { bestScore = score; best = i; }
        }
        return best >= 0 ? this.items[best] : null;
    }

    /** Indices of the n lanterns nearest the camera (within maxDist). */
    nearest(cameraPos, n, maxDist) {
        const out = [];
        const max2 = maxDist * maxDist;
        for (let i = 0; i < this.count; i++) {
            const d2 = this.items[i].pos.distanceToSquared(cameraPos);
            if (d2 > max2) continue;
            if (out.length < n) {
                out.push([d2, i]);
                out.sort((a, b) => a[0] - b[0]);
            } else if (d2 < out[n - 1][0]) {
                out[n - 1] = [d2, i];
                out.sort((a, b) => a[0] - b[0]);
            }
        }
        return out.map(([, i]) => this.items[i]);
    }

    dispose() {
        this.shell.geometry.dispose();
        this.shell.material.dispose();
        this.flames.geometry.dispose();
        this.flames.material.dispose();
        this.shell.dispose();
        this.flames.dispose();
    }
}

export { LANTERN_HEIGHT };
