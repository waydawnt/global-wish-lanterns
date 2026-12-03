import * as THREE from 'three';
import { NOISE_GLSL } from './shaders/noise.glsl.js';

// Real moon phase: 0 = new, 0.5 = full, 1 = new again.
export function moonPhase(date = new Date()) {
    const synodic = 29.530588853;
    const knownNewMoon = Date.UTC(2000, 0, 6, 18, 14);
    const days = (date.getTime() - knownNewMoon) / 86400000;
    return ((days % synodic) + synodic) % synodic / synodic;
}

// Horizon colour, shared with the scene fog so distant hills melt into the sky.
export const HORIZON_COLOR = new THREE.Color().setRGB(0.012, 0.018, 0.032, THREE.LinearSRGBColorSpace);

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // always at the far plane
}
`;

// The Milky Way's smooth structure: x = brightness, y = wide band, z = spine.
// Several 5-octave noise calls per pixel: on phones it is baked once into a
// small cube texture (see createSky) and looked up instead.
const MILKY_WAY_GLSL = /* glsl */ `
vec3 milkyWay(vec3 dir) {
    vec3 galN = normalize(vec3(0.42, 0.55, 0.72));
    float bd = dot(dir, galN);
    // warp the band edge so it is not a perfect stripe
    bd += (fbm(dir * 2.2 + 7.0) - 0.5) * 0.12;
    float band = exp(-bd * bd / 0.035);          // wide, soft outer glow
    float spine = exp(-bd * bd / 0.006);         // brighter inner river
    float structure = fbm(dir * 3.0 + 3.0);
    float clumps = fbm(dir * 11.0 + 1.3);
    float dust = fbm(dir * 6.5 + 11.0);
    // dark dust lanes along the spine, blended with a wide smoothstep
    float lanes = 1.0 - 0.6 * spine * smoothstep(0.35, 0.75, dust);
    float mw = (band * (0.35 + 0.65 * structure) + spine * clumps * 0.9) * lanes;
    return vec3(mw, band, spine);
}
`;

const fragmentShader = /* glsl */ `
uniform float uTime;
#ifdef BAKED_MW
uniform samplerCube uMilkyWay;
#endif
uniform vec3 uMoonDir;
uniform float uMoonPhase;
uniform vec3 uHorizon;
varying vec3 vDir;

${NOISE_GLSL}
${MILKY_WAY_GLSL}

const float PI = 3.14159265;

// One layer of stars. Each 3D cell may hold a star; its brightness follows a
// steep power law so there are many faint stars and few bright ones.
vec3 starLayer(vec3 dir, float scale, float density, float boost, float px) {
    vec3 p = dir * scale;
    vec3 cell = floor(p);
    float h = hash13(cell);
    if (h > density) return vec3(0.0);
    vec3 r = hash33(cell + 17.0);
    vec3 starDir = normalize(cell + 0.15 + r * 0.7);
    float d = length(dir - starDir);
    float sigma = px * 0.45;
    float glow = exp(-d * d / (2.0 * sigma * sigma));
    float m = hash13(cell + 3.1);
    float mag = 0.035 + pow(m, 6.0) * 0.35 + pow(m, 40.0) * 2.2; // a handful exceed the bloom threshold
    // colour temperature: blue-white to warm orange
    float t = hash13(cell + 8.7);
    vec3 col = mix(vec3(0.72, 0.82, 1.00), vec3(1.00, 0.93, 0.82), smoothstep(0.65, 1.0, t)); // cool, never lantern-amber
    // atmospheric twinkle, stronger near the horizon
    float tw = 1.0 + (0.12 + 0.5 * (1.0 - smoothstep(0.0, 0.35, dir.y))) * sin(uTime * (2.0 + r.x * 5.0) + r.y * 40.0);
    return col * glow * mag * tw * boost;
}

void main() {
    vec3 dir = normalize(vDir);
    float y = dir.y;
    float up = max(y, 0.0);

    // Base gradient: deep navy at the zenith, faint haze at the horizon.
    vec3 zenith = vec3(0.0025, 0.0045, 0.012);
    vec3 col = mix(uHorizon, zenith, pow(smoothstep(0.0, 0.6, up), 0.7));

    // Atmospheric extinction: stars dim and redden gently towards the
    // horizon but never vanish, so the sky reaches all the way down to the
    // mountains with no empty band.
    float extinction = smoothstep(-0.015, 0.03, y) * (0.45 + 0.55 * smoothstep(0.0, 0.45, y));

    // Airglow: a faint luminous layer hugging the horizon that blends the
    // star field into the mountain silhouettes.
    col += vec3(0.010, 0.013, 0.020) * exp(-up / 0.07) + vec3(0.004, 0.006, 0.010) * exp(-up / 0.22);

    // Milky Way: a tilted band with clumpy structure and dark dust lanes.
    // Everything is built from smooth functions so the band fades softly into
    // the surrounding sky with no visible edge.
#ifdef BAKED_MW
    vec3 m = textureCube(uMilkyWay, dir).rgb * vec3(2.0, 1.0, 1.0);
#else
    vec3 m = milkyWay(dir);
#endif
    float mw = m.x, band = m.y, spine = m.z;
    float core = pow(max(dot(dir, normalize(vec3(-0.6, 0.25, -0.75))), 0.0), 4.0);
    vec3 mwCol = mix(vec3(0.50, 0.58, 0.80), vec3(1.0, 0.82, 0.62), core * 0.85);
    col += mwCol * mw * (0.022 + core * 0.05) * extinction;

    // Stars: three layers, denser inside the Milky Way.
    float px = max(length(fwidth(dir)), 1e-5); // pixel footprint (outside branches)
    float dens = 0.8 + band * 1.6 + spine * 1.5;
    vec3 stars = starLayer(dir, 160.0, 0.035 * dens, 1.0, px)
               + starLayer(dir, 380.0, 0.030 * dens, 0.55, px)
               + starLayer(dir, 850.0, 0.028 * dens, 0.3, px);
    // low stars shine through more air: slightly warmer and softer
    stars *= mix(vec3(1.0, 0.9, 0.78), vec3(1.0), smoothstep(0.0, 0.3, y));
    col += stars * extinction * 0.9;

    // Moon: a lit sphere with the real phase, maria, earthshine and a halo.
    vec3 md = normalize(uMoonDir);
    vec3 mt = normalize(cross(md, vec3(0.0, 1.0, 0.0)));
    vec3 mb = cross(mt, md);
    float moonR = 0.016;
    vec2 q = vec2(dot(dir, mt), dot(dir, mb)) / moonR;
    float r2 = dot(q, q);
    float phaseAngle = uMoonPhase * 2.0 * PI;              // 0 new, PI full
    float illum = 0.5 - 0.5 * cos(phaseAngle);             // fraction lit
    float ang = acos(clamp(dot(dir, md), -1.0, 1.0));
    float r2w = fwidth(r2);
    if (dot(dir, md) > 0.0 && r2 < 1.2) {
        vec3 n = vec3(q, sqrt(max(1.0 - r2, 0.0)));
        // sun direction in moon-local space (waxing lit on the right)
        vec3 L = normalize(vec3(sin(phaseAngle), 0.0, -cos(phaseAngle)));
        float lambert = max(dot(n, L), 0.0);
        float maria = fbm(vec3(q * 2.2, 5.0));
        float albedo = 0.85 - 0.45 * smoothstep(0.45, 0.7, maria);
        float edge = 1.0 - smoothstep(1.0 - r2w * 1.5, 1.0, r2);
        vec3 moonCol = vec3(1.0, 0.96, 0.88) * albedo * (lambert * 4.0 + 0.015);
        col = mix(col, moonCol, edge);
    }
    // halo from atmospheric scattering, scaled by how much of the moon is lit
    col += vec3(0.55, 0.62, 0.80) * (exp(-ang / 0.02) * 0.25 + exp(-ang / 0.18) * 0.03) * illum;

    // Below the horizon (only seen in reflections at grazing angles).
    col = mix(uHorizon, col, smoothstep(-0.05, 0.0, y));

    gl_FragColor = vec4(col, 1.0);
}
`;

/** Render the Milky Way structure once into a cube texture. */
function bakeMilkyWay(renderer, size = 512) {
    const target = new THREE.WebGLCubeRenderTarget(size, {
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
    });
    const material = new THREE.ShaderMaterial({
        vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `varying vec3 vDir;
${NOISE_GLSL}
${MILKY_WAY_GLSL}
void main() { vec3 m = milkyWay(normalize(vDir)); gl_FragColor = vec4(m.x * 0.5, m.y, m.z, 1.0); }`,
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
    });
    const geometry = new THREE.BoxGeometry(2, 2, 2);
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(geometry, material));
    const cam = new THREE.CubeCamera(0.1, 10, target);
    const prevTone = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    cam.update(renderer, scene);
    renderer.toneMapping = prevTone;
    geometry.dispose();
    material.dispose();
    return target;
}

export function createSky({ renderer = null, baked = false } = {}) {
    const geometry = new THREE.SphereGeometry(1, 64, 32);
    const bakedTarget = baked && renderer ? bakeMilkyWay(renderer) : null;
    const material = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        defines: bakedTarget ? { BAKED_MW: '' } : {},
        uniforms: {
            uMilkyWay: { value: bakedTarget ? bakedTarget.texture : null },
            uTime: { value: 0 },
            uMoonDir: { value: new THREE.Vector3(0.32, 0.36, -0.88).normalize() },
            uMoonPhase: { value: moonPhase() },
            uHorizon: { value: HORIZON_COLOR.clone() },
        },
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.setScalar(4500);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    mesh.name = 'sky';

    // Follows whichever camera is rendering (main or the water's mirror camera).
    mesh.onBeforeRender = (renderer, scene, camera) => {
        mesh.position.copy(camera.position);
        mesh.updateMatrixWorld();
    };

    return {
        mesh,
        moonDir: material.uniforms.uMoonDir.value,
        update(time) { material.uniforms.uTime.value = time; },
        dispose() { geometry.dispose(); material.dispose(); bakedTarget?.dispose(); },
    };
}
