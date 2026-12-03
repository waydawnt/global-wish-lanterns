import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

// GPU heightfield ripple simulation (discrete wave equation, ping-pong
// render targets). Only drops create waves: the lake is otherwise still.
//
// Channels: r = height, g = velocity.

const MAX_DROPS = 8;

const quadVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const stepFragment = /* glsl */ `
uniform sampler2D tPrev;
uniform vec2 uDelta;
uniform float uDamping;
uniform vec4 uDrops[${MAX_DROPS}];   // xy = uv centre, z = radius (uv), w = strength
uniform int uDropCount;
varying vec2 vUv;
const float PI = 3.14159265;
void main() {
    vec4 info = texture2D(tPrev, vUv);

    for (int i = 0; i < ${MAX_DROPS}; i++) {
        if (i >= uDropCount) break;
        vec4 d = uDrops[i];
        float k = max(0.0, 1.0 - length(d.xy - vUv) / d.z);
        info.r += (0.5 - cos(k * PI) * 0.5) * d.w;
    }

    vec2 dx = vec2(uDelta.x, 0.0);
    vec2 dy = vec2(0.0, uDelta.y);
    float avg = (texture2D(tPrev, vUv - dx).r + texture2D(tPrev, vUv + dx).r +
                 texture2D(tPrev, vUv - dy).r + texture2D(tPrev, vUv + dy).r) * 0.25;
    info.g += (avg - info.r) * 1.0;
    info.g *= uDamping;
    info.r += info.g;

    // Absorb waves near the border so they never bounce back.
    vec2 e = min(vUv, 1.0 - vUv);
    float edge = smoothstep(0.0, 0.08, min(e.x, e.y));
    info.rg *= mix(0.9, 1.0, edge);

    gl_FragColor = info;
}
`;

export class RippleSim {
    /**
     * @param {THREE.WebGLRenderer} renderer
     * @param {number} resolution texels per side (0 disables the simulation)
     * @param {THREE.Vector2} center world XZ centre of the simulated area
     * @param {number} size world size of the simulated square
     */
    constructor(renderer, resolution, center, size) {
        this.renderer = renderer;
        this.enabled = resolution > 0;
        this.center = center.clone();
        this.size = size;
        this.resolution = resolution;
        this.pending = [];
        this.accumulator = 0;

        if (!this.enabled) return;

        const opts = {
            type: THREE.HalfFloatType,
            format: THREE.RGBAFormat,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            depthBuffer: false,
            stencilBuffer: false,
        };
        this.targets = [
            new THREE.WebGLRenderTarget(resolution, resolution, opts),
            new THREE.WebGLRenderTarget(resolution, resolution, opts),
        ];
        this.current = 0;

        // Waves travel ~0.45 m/s regardless of resolution.
        const texel = size / resolution;
        const texelsPerStep = 0.5;
        this.stepsPerSecond = 0.45 / (texelsPerStep * texel);
        // Gentle damping: rings spread for a few seconds (2D spreading and the
        // absorbing border do most of the fading).
        const damping = Math.pow(0.35, 1 / (4 * this.stepsPerSecond));

        const drops = [];
        for (let i = 0; i < MAX_DROPS; i++) drops.push(new THREE.Vector4());
        this.material = new THREE.ShaderMaterial({
            vertexShader: quadVertex,
            fragmentShader: stepFragment,
            uniforms: {
                tPrev: { value: null },
                uDelta: { value: new THREE.Vector2(1 / resolution, 1 / resolution) },
                uDamping: { value: damping },
                uDrops: { value: drops },
                uDropCount: { value: 0 },
            },
            depthTest: false,
            depthWrite: false,
        });
        this.quad = new FullScreenQuad(this.material);

        // Start flat (render targets are not guaranteed to be zeroed).
        const prevTarget = renderer.getRenderTarget();
        const prevClear = renderer.getClearColor(new THREE.Color());
        const prevAlpha = renderer.getClearAlpha();
        renderer.setClearColor(0x000000, 0);
        for (const t of this.targets) { renderer.setRenderTarget(t); renderer.clear(); }
        renderer.setRenderTarget(prevTarget);
        renderer.setClearColor(prevClear, prevAlpha);
    }

    get texture() {
        return this.enabled ? this.targets[this.current].texture : null;
    }

    get previousTexture() {
        return this.enabled ? this.targets[1 - this.current].texture : null;
    }

    /** 0..1 progress towards the next step, for smooth interpolation. */
    get blend() {
        return this.enabled ? Math.min(Math.max(this.accumulator, 0), 1) : 0;
    }

    /** Drop something into the water at world (x, z). radius in metres. */
    addDrop(x, z, radius = 0.25, strength = 0.06) {
        if (!this.enabled) return;
        const u = (x - this.center.x) / this.size + 0.5;
        const v = 1 - ((z - this.center.y) / this.size + 0.5);
        if (u < 0.02 || u > 0.98 || v < 0.02 || v > 0.98) return;
        if (this.pending.length >= MAX_DROPS) this.pending.shift();
        this.pending.push(new THREE.Vector4(u, v, radius / this.size, strength));
    }

    update(dt) {
        if (!this.enabled) return;
        this.accumulator = Math.min(this.accumulator + dt * this.stepsPerSecond, 8);
        if (this.accumulator < 1 && this.pending.length === 0) return;
        const steps = Math.max(1, Math.floor(this.accumulator));
        this.accumulator -= steps;

        const prevTarget = this.renderer.getRenderTarget();
        const prevXr = this.renderer.xr.enabled;
        this.renderer.xr.enabled = false;
        for (let i = 0; i < steps; i++) {
            const u = this.material.uniforms;
            if (i === 0 && this.pending.length) {
                this.pending.forEach((d, j) => u.uDrops.value[j].copy(d));
                u.uDropCount.value = this.pending.length;
                this.pending.length = 0;
            } else {
                u.uDropCount.value = 0;
            }
            u.tPrev.value = this.targets[this.current].texture;
            const next = 1 - this.current;
            this.renderer.setRenderTarget(this.targets[next]);
            this.quad.render(this.renderer);
            this.current = next;
        }
        this.renderer.xr.enabled = prevXr;
        this.renderer.setRenderTarget(prevTarget);
    }

    dispose() {
        if (!this.enabled) return;
        this.targets.forEach(t => t.dispose());
        this.material.dispose();
        this.quad.dispose();
    }
}
