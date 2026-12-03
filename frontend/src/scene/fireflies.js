import * as THREE from 'three';

// Fireflies: GPU-animated points that drift and blink near the shore and
// over the water. One draw call; they also appear in the lake reflection.

const vertexShader = /* glsl */ `
uniform float uTime;
uniform float uScale;
attribute vec4 aSeed;   // x,y,z = random, w = drift radius
varying float vGlow;
#include <fog_pars_vertex>
void main() {
    float t = uTime;
    vec3 p = position;
    // slow, looping wander around the home position
    p.x += sin(t * (0.21 + aSeed.x * 0.2) + aSeed.y * 6.28) * aSeed.w
         + sin(t * (0.57 + aSeed.z * 0.3)) * 0.35;
    p.z += cos(t * (0.17 + aSeed.y * 0.2) + aSeed.z * 6.28) * aSeed.w
         + cos(t * (0.49 + aSeed.x * 0.3)) * 0.35;
    p.y += sin(t * (0.33 + aSeed.z * 0.25) + aSeed.x * 6.28) * 0.45;

    // blink: long dark pauses, short soft pulses (each firefly its own rhythm)
    float period = 2.5 + aSeed.y * 4.0;
    float ph = fract(t / period + aSeed.x);
    vGlow = smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(0.08, 0.35, ph));

    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = clamp(uScale * (0.10 + 0.9 * vGlow) / -mvPosition.z, 1.0, 26.0);
    #include <fog_vertex>
}
`;

const fragmentShader = /* glsl */ `
varying float vGlow;
#include <fog_pars_fragment>
void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    float core = smoothstep(0.5, 0.0, d);
    float a = core * core;
    vec3 col = vec3(1.00, 0.78, 0.35) * (0.05 + 1.1 * vGlow) * a; // warm, faint sparks
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
}
`;

export function createFireflies(count, center) {
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
        // Most hover near the viewer's shore and reeds, some out over the water.
        const nearShore = true; // only around the reeds, never out in the lantern sky
        const angle = nearShore
            ? (Math.random() < 0.5 ? Math.PI * 0.5 : -Math.PI * 0.5) + (Math.random() - 0.5) * 1.6 + Math.PI
            : Math.random() * Math.PI * 2;
        const r = nearShore ? 4 + Math.random() * 28 : 10 + Math.random() * 70;
        positions[i * 3] = center.x + Math.sin(angle) * r;
        positions[i * 3 + 1] = 0.4 + Math.random() * 2.6;
        positions[i * 3 + 2] = center.z + Math.cos(angle) * r;
        seeds.set([Math.random(), Math.random(), Math.random(), 0.6 + Math.random() * 1.8], i * 4);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));

    const material = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
            uTime: { value: 0 },
            uScale: { value: 300 },
        }]),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: true,
    });

    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.name = 'fireflies';

    return {
        points,
        update(time) { material.uniforms.uTime.value = time; },
        setScale(heightPx, fov) {
            // point size in pixels for a ~6 cm glow, independent of resolution
            material.uniforms.uScale.value = 0.06 * heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2)) * 4;
        },
        dispose() { geometry.dispose(); material.dispose(); },
    };
}
