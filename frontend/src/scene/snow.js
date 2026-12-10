import * as THREE from 'three';

// Gentle snowfall in a box that follows the camera. All motion is computed
// in the vertex shader from time, so the CPU does no work per flake.

const vertexShader = /* glsl */ `
uniform float uTime;
uniform vec3 uCenter;
uniform vec3 uBox;
uniform float uScale;
attribute vec4 aSeed;
varying float vAlpha;
void main() {
    // fall speed 0.5–1.1 m/s with a slow sideways flutter
    float speed = 0.5 + aSeed.w * 0.6;
    vec3 p = position;
    p.y -= uTime * speed;
    p.x += sin(uTime * (0.6 + aSeed.x) + aSeed.y * 30.0) * 0.35 + uTime * 0.12;
    p.z += cos(uTime * (0.5 + aSeed.y) + aSeed.z * 30.0) * 0.35 - uTime * 0.08;
    // wrap inside the box around the camera
    p = mod(p - uCenter + uBox * 0.5, uBox) - uBox * 0.5 + uCenter;
    p.y = max(p.y, 0.0);
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = (0.04 + aSeed.z * 0.05) * uScale / max(-mv.z, 0.1);
    gl_PointSize = clamp(size, 1.0, 14.0);
    // fade near the box edges and just above the water
    vec3 rel = abs(p - uCenter) / (uBox * 0.5);
    vAlpha = (1.0 - smoothstep(0.75, 1.0, max(rel.x, rel.z))) * smoothstep(0.0, 0.4, p.y);
}
`;

const fragmentShader = /* glsl */ `
varying float vAlpha;
void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.1, d) * vAlpha;
    gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * a, a);
}
`;

export function createSnow(count) {
    const box = new THREE.Vector3(36, 22, 36);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
        positions[i * 3] = (Math.random() - 0.5) * box.x;
        positions[i * 3 + 1] = Math.random() * box.y;
        positions[i * 3 + 2] = (Math.random() - 0.5) * box.z;
        seeds.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    const material = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
            uTime: { value: 0 },
            uCenter: { value: new THREE.Vector3() },
            uBox: { value: box },
            uScale: { value: 800 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.name = 'snow';

    return {
        points,
        update(time, camera) {
            material.uniforms.uTime.value = time;
            material.uniforms.uCenter.value.set(camera.position.x, box.y / 2, camera.position.z);
        },
        setScale(heightPx, fov) {
            material.uniforms.uScale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
        },
        dispose() { geometry.dispose(); material.dispose(); },
    };
}
