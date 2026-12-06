import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NOISE_GLSL } from './shaders/noise.glsl.js';

// Lantern shapes + the shared "paper lit from inside" shader.
// Every shape spans local y = 0..1.2 so labels, picking and the minimum
// on-screen size work the same for all of them.

export const LANTERN_HEIGHT = 1.2;

export const SHAPE_DEFS = {
    classic: { flameY: 0.14, ribs: 8, hoop: 1, crown: 1, flat: 0, repeat: 6 },
    lotus: { flameY: 0.36, ribs: 8, hoop: 0, crown: 1, flat: 0, repeat: 8 },
    orb: { flameY: 0.42, ribs: 10, hoop: 1, crown: 0, flat: 0, repeat: 6 },
    star: { flameY: 0.60, ribs: 0, hoop: 0, crown: 0, flat: 1, repeat: 5 },
    heart: { flameY: 0.55, ribs: 0, hoop: 0, crown: 0, flat: 1, repeat: 5 },
    // two lanterns tied by a red thread (for couples)
    twin: { flameY: 0.11, ribs: 8, hoop: 1, crown: 1, flat: 0, repeat: 6, twin: 1 },
};

// ---------------------------------------------------------------- geometry
function lathe(points, segments) {
    const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);
    g.deleteAttribute('uv');
    return g;
}

function classicGeometry(seg) {
    return lathe([
        [0.30, 0.00], [0.33, 0.12], [0.38, 0.35], [0.43, 0.62], [0.46, 0.86],
        [0.46, 1.00], [0.43, 1.09], [0.36, 1.15], [0.24, 1.19], [0.10, 1.20], [0.0, 1.20],
    ], seg);
}

function orbGeometry(seg) {
    const pts = [];
    for (let i = 0; i <= 16; i++) {
        const t = 0.1 + 0.9 * (i / 16);                 // leave a small opening at the bottom
        const a = t * Math.PI;
        pts.push([0.52 * Math.sin(a), 0.6 - 0.6 * Math.cos(a)]);
    }
    pts.push([0.0, 1.2]);
    return lathe(pts, seg);
}

function petalRing(count, angleOffset, { profile, baseY, rise, gap, flare, width, cup }) {
    // Curved paper petals around the base, like the lotus sky lanterns sold
    // for festivals: each petal is a pointed leaf, cupped and tilted outward.
    const rows = 10, cols = 8;
    const geos = [];
    for (let k = 0; k < count; k++) {
        const theta0 = angleOffset + (k / count) * Math.PI * 2;
        const pos = [];
        const idx = [];
        for (let j = 0; j <= rows; j++) {
            const sAlong = j / rows;
            // hug the balloon, curling outward towards the tip
            const y = baseY + rise * sAlong;
            const r = profile(y) + gap + flare * sAlong * sAlong;
            const w = width * Math.pow(Math.sin(Math.PI * Math.pow(sAlong, 0.8)), 0.7) + 0.002; // broad, rounded petal
            for (let i = 0; i <= cols; i++) {
                const t = i / cols * 2 - 1;
                const theta = theta0 + (t * w) / Math.max(r, 0.05);
                const rr = r + cup * (1 - t * t) * Math.sin(Math.PI * sAlong); // rounded, cupped petal
                pos.push(Math.cos(theta) * rr, y, Math.sin(theta) * rr);
            }
        }
        for (let j = 0; j < rows; j++) {
            for (let i = 0; i < cols; i++) {
                const p0 = j * (cols + 1) + i;
                const p1 = p0 + cols + 1;
                idx.push(p0, p1, p0 + 1, p0 + 1, p1, p1 + 1);
            }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        geos.push(g);
    }
    return geos;
}

function lotusGeometry(seg) {
    // Rounded paper balloon (open at the bottom for the candle) ...
    const pts = [
        [0.17, 0.24], [0.24, 0.30], [0.33, 0.42], [0.39, 0.58], [0.41, 0.74],
        [0.39, 0.90], [0.33, 1.04], [0.22, 1.14], [0.09, 1.19], [0.0, 1.20],
    ];
    const profile = (y) => {
        if (y <= pts[0][1]) return pts[0][0];
        for (let i = 1; i < pts.length; i++) {
            if (y <= pts[i][1]) {
                const t = (y - pts[i - 1][1]) / (pts[i][1] - pts[i - 1][1]);
                return pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t;
            }
        }
        return 0;
    };
    const body = lathe(pts, seg);
    // ... held by two rings of paper petals wrapping its lower half.
    const outer = petalRing(8, 0, { profile, baseY: 0.20, rise: 0.46, gap: 0.03, flare: 0.10, width: 0.20, cup: 0.03 });
    const inner = petalRing(8, Math.PI / 8, { profile, baseY: 0.22, rise: 0.58, gap: 0.012, flare: 0.05, width: 0.18, cup: 0.025 });
    const merged = mergeGeometries([body, ...outer, ...inner].map(g => g.index ? g.toNonIndexed() : g), false);
    [body, ...outer, ...inner].forEach(g => g.dispose());
    merged.computeVertexNormals();
    return merged;
}

function extruded(shape, depth, bevel) {
    const g = new THREE.ExtrudeGeometry(shape, {
        depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.7,
        bevelSegments: 4, curveSegments: 18,
    });
    g.deleteAttribute('uv');
    g.computeBoundingBox();
    const bb = g.boundingBox;
    const h = bb.max.y - bb.min.y;
    const s = LANTERN_HEIGHT / h;
    g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    g.scale(s, s, s);
    return g;
}

function starGeometry() {
    const shape = new THREE.Shape();
    const pts = 5;
    for (let i = 0; i <= pts * 2; i++) {
        const r = i % 2 === 0 ? 0.6 : 0.27;
        const a = Math.PI / 2 + (i / (pts * 2)) * Math.PI * 2;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
    }
    return extruded(shape, 0.12, 0.14);
}

function heartGeometry() {
    const s = new THREE.Shape();
    s.moveTo(0, -0.55);
    s.bezierCurveTo(-0.15, -0.38, -0.62, -0.12, -0.6, 0.18);
    s.bezierCurveTo(-0.58, 0.48, -0.22, 0.6, 0, 0.36);
    s.bezierCurveTo(0.22, 0.6, 0.58, 0.48, 0.6, 0.18);
    s.bezierCurveTo(0.62, -0.12, 0.15, -0.38, 0, -0.55);
    return extruded(s, 0.12, 0.15);
}

export const TWIN_OFFSET = 0.42;
const TWIN_SCALE = 0.8;

function twinGeometry(seg) {
    // Two classic lanterns side by side ...
    const parts = [-1, 1].map(side => {
        const g = classicGeometry(seg);
        g.scale(TWIN_SCALE, TWIN_SCALE, TWIN_SCALE);
        g.translate(side * TWIN_OFFSET, 0, 0);
        return g.toNonIndexed();
    });
    // ... joined at their bottom hoops by a sagging red thread.
    const inner = 0.3 * TWIN_SCALE;
    const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-(TWIN_OFFSET - inner), 0.02, 0),
        new THREE.Vector3(0, -0.07, 0.01),
        new THREE.Vector3(TWIN_OFFSET - inner, 0.02, 0),
    ]);
    const thread = new THREE.TubeGeometry(curve, 16, 0.016, 6, false);
    thread.deleteAttribute('uv');
    const threadNI = thread.index ? thread.toNonIndexed() : thread;
    const part = (g, v) => g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1));
    parts.forEach(g => part(g, 0));
    part(threadNI, 1);
    const merged = mergeGeometries([...parts, threadNI], false);
    [...parts, thread, threadNI].forEach(g => g.dispose());
    return merged;
}

const geometryCache = new Map();
export function getShapeGeometry(shape, radialSegments) {
    const key = `${shape}:${radialSegments}`;
    if (!geometryCache.has(key)) {
        let g;
        switch (shape) {
            case 'lotus': g = lotusGeometry(radialSegments); break;
            case 'orb': g = orbGeometry(radialSegments); break;
            case 'star': g = starGeometry(); break;
            case 'heart': g = heartGeometry(); break;
            case 'twin': g = twinGeometry(radialSegments); break;
            default: g = classicGeometry(radialSegments);
        }
        if (!g.attributes.aPart) {
            g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count), 1));
        }
        geometryCache.set(key, g);
    }
    return geometryCache.get(key);
}

export function disposeGeometryCache() {
    geometryCache.forEach(g => g.dispose());
    geometryCache.clear();
}

// ------------------------------------------------------------------ shader
const MIN_SIZE_GLSL = /* glsl */ `
uniform float uPixelAngle;
uniform float uMinPx;
float lanternEnlarge(out vec3 centre) {
    centre = vec3(0.0, ${(LANTERN_HEIGHT / 2).toFixed(2)}, 0.0);
    vec4 c = viewMatrix * modelMatrix * instanceMatrix * vec4(centre, 1.0);
    float s = length(instanceMatrix[0].xyz);
    float px = (${LANTERN_HEIGHT.toFixed(2)} * s) / max(-c.z * uPixelAngle, 1e-6);
    return max(1.0, uMinPx / max(px, 1e-3));
}
`;

const shellVertex = /* glsl */ `
attribute vec3 aTint;
attribute vec3 aFlame;
attribute vec3 aSeed;          // x = random, y = brightness, z = pattern id
varying vec3 vLocal;
varying vec3 vTint;
varying vec3 vFlame;
varying vec3 vSeed;
varying float vFar;
varying float vDist;
attribute float aPart;
attribute float aNamed;        // 1 = this instance shows the shared name texture
varying float vPart;
varying float vNamed;
${MIN_SIZE_GLSL}
#include <fog_pars_vertex>
void main() {
    vLocal = position;
    vPart = aPart;
    vNamed = aNamed;
    vTint = aTint;
    vFlame = aFlame;
    vSeed = aSeed;
    vec3 centre;
    float k = lanternEnlarge(centre);
    vFar = k;
    vec3 p = (position - centre) * k + centre;
    vec4 mvPosition = viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);
    vDist = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
}
`;

const shellFragment = /* glsl */ `
uniform float uTime;
uniform float uFlameY;
uniform float uRibs;
uniform float uHoop;
uniform float uCrown;
uniform float uFlat;
uniform float uRepeat;
uniform float uLit;            // 0 = unlit paper, 1 = burning
uniform vec3 uAmbient;         // light on unlit paper
uniform sampler2D uNameMap;
uniform float uHasName;
uniform float uTwin;
varying vec3 vLocal;
varying float vPart;
varying float vNamed;
varying vec3 vTint;
varying vec3 vFlame;
varying vec3 vSeed;
varying float vFar;
varying float vDist;
#include <fog_pars_fragment>
${NOISE_GLSL}

float dot2(vec2 v) { return dot(v, v); }
float sdHeart(vec2 p) {
    p.x = abs(p.x);
    if (p.y + p.x > 1.0) return sqrt(dot2(p - vec2(0.25, 0.75))) - sqrt(2.0) / 4.0;
    return sqrt(min(dot2(p - vec2(0.0, 1.0)), dot2(p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);
}

// Ink density (0..1) of the chosen pattern; ink blocks the light.
float inkPattern(float id, vec2 uv) {
    if (id < 0.5) return 0.0;
    vec2 cell = floor(uv);
    vec2 f = fract(uv) - 0.5;
    if (id < 1.5) {                       // mandala
        float r = length(f);
        float a = atan(f.y, f.x);
        float petals = abs(r - (0.30 + 0.05 * cos(8.0 * a)));
        float ring = abs(r - 0.14);
        float d = min(min(petals, ring), r - 0.035);
        return 1.0 - smoothstep(0.012, 0.03, d);
    } else if (id < 2.5) {                // scattered four-point stars
        float h = hash12(cell * 1.7);
        vec2 o = vec2(hash12(cell + 3.1), hash12(cell + 7.7)) * 0.5 - 0.25;
        vec2 q = abs(f - o);
        float size = 0.10 + 0.14 * h;
        float star = 1.0 - (q.x * q.y * 120.0 + length(q) / size);
        return clamp(star * 1.8, 0.0, 1.0);
    } else if (id < 3.5) {                // waves
        float y = uv.y + 0.16 * sin(uv.x * 6.2831);
        float d = abs(fract(y * 2.0) - 0.5);
        return 1.0 - smoothstep(0.05, 0.1, d);
    } else if (id < 4.5) {                // hearts
        vec2 p = f * 2.4;
        p.y += 0.55;
        return 1.0 - smoothstep(0.0, 0.07, sdHeart(p));
    } else if (id < 5.5) {                // blossoms
        float r = length(f);
        float a = atan(f.y, f.x);
        float petal = 0.27 * (0.55 + 0.45 * abs(cos(2.5 * a)));
        float flower = 1.0 - smoothstep(petal - 0.02, petal + 0.01, r);
        float centre = 1.0 - smoothstep(0.05, 0.07, r);
        return flower * (1.0 - centre * 0.85);
    }
    vec2 q = abs(f);                      // rangoli lattice
    float diamond = abs(q.x + q.y - 0.35);
    float dots = length(f) - 0.05;
    float edge = min(abs(q.x - 0.5), abs(q.y - 0.5));
    float d = min(min(diamond, dots), edge);
    return 1.0 - smoothstep(0.015, 0.035, d);
}

void main() {
    float h = vLocal.y / ${LANTERN_HEIGHT.toFixed(2)};
    // twin: each lantern has its own axis at x = ±offset
    float side = vLocal.x < 0.0 ? -1.0 : 1.0;
    vec3 axisP = vLocal - vec3(side * 0.42 * uTwin, 0.0, 0.0);
    float around = atan(axisP.z, axisP.x) / 6.2831853 + 0.5;

    float flick = 0.82 + 0.18 * vnoise(vec3(uTime * 6.0, vSeed.x * 50.0, 0.0))
                       + 0.06 * sin(uTime * 23.0 + vSeed.x * 90.0);

    float d = length(axisP - vec3(0.0, uFlameY, 0.0));
    float light = 1.0 / (1.0 + d * d * 3.2);

    float fibre = 0.9 + 0.1 * vnoise(vLocal * vec3(26.0, 9.0, 26.0) + vSeed.x * 10.0);

    float rib = 1.0;
    float h1 = uTwin > 0.5 ? vLocal.y / 0.960 : h;
    if (uRibs > 0.5) {
        float a = around * uRibs;
        rib = 1.0 - 0.55 * (1.0 - smoothstep(0.0, 0.05, abs(fract(a) - 0.5) - 0.44));
    }
    float hoop = mix(1.0, mix(0.25, 1.0, smoothstep(0.02, 0.05, h1)), uHoop);
    float crown = mix(1.0, mix(1.0, 0.55, smoothstep(0.85, 1.0, h1)), uCrown);

    // Pattern coordinates: around the body for round shapes, planar for flat ones.
    vec2 puv = uFlat > 0.5 ? vLocal.xy * 2.6 + 0.5 : vec2(around * uRepeat, h1 * 3.0);
    float ink = inkPattern(vSeed.z, puv);

    // Name brushed onto the front of the paper (own lantern only).
    if (uHasName > 0.5 || vNamed > 0.5) {
        // twin: one name per lantern (left half / right half of the texture)
        vec2 nuv = uFlat > 0.5
            ? vec2(vLocal.x * 0.85 + 0.5, (vLocal.y - 0.62) * 1.7 + 0.5)
            : uTwin > 0.5
                ? vec2(((0.75 - around) * 3.0 + 0.5) * 0.5 + (side > 0.0 ? 0.5 : 0.0), (h1 - 0.55) * 2.4 + 0.5)
                : vec2((0.75 - around) * 3.0 + 0.5, (h - 0.55) * 2.4 + 0.5);
        bool front = uFlat > 0.5 ? vLocal.z > 0.0 : true;
        if (uTwin > 0.5 && abs((0.75 - around) * 3.0) > 0.5) front = false;
        if (front && all(greaterThan(nuv, vec2(0.0))) && all(lessThan(nuv, vec2(1.0)))) {
            // clear the pattern in a soft band behind the name so it reads
            float band = smoothstep(0.0, 0.12, nuv.y) * smoothstep(1.0, 0.88, nuv.y)
                       * smoothstep(0.0, 0.08, nuv.x) * smoothstep(1.0, 0.92, nuv.x);
            ink = mix(ink, 0.0, band * 0.9);
            ink = max(ink, texture2D(uNameMap, nuv).a);
        }
    }

    vec3 flameTint = mix(vec3(1.0), vFlame, 0.6);
    vec3 lit = (vTint * flameTint * 1.5 * light + vFlame * light * light * 0.75)
             * fibre * rib * hoop * crown * flick * (1.0 - 0.7 * ink);
    lit *= gl_FrontFacing ? 2.2 : 3.6;
    lit *= vSeed.y;
    lit *= mix(1.0, 1.8, smoothstep(1.0, 3.0, vFar));
    // Close up, a paper lantern is a soft glow, not a lamp: keep the
    // pattern and the paper readable. Far away it stays bright for bloom.
    lit *= mix(0.32, 1.0, smoothstep(3.0, 28.0, vDist));

    // Unlit paper: dimly lit by the pier lanterns, ink visible as dark lines.
    // (lit from above by the pier lanterns, darker towards the open bottom)
    float topLight = 0.35 + 0.9 * smoothstep(0.0, 1.0, h);
    vec3 unlit = vTint * uAmbient * topLight * fibre * rib * (1.0 - 0.6 * ink);

    vec3 col = mix(unlit, lit, uLit);
    // the red thread between twin lanterns glows softly in their light
    if (vPart > 0.5) col = vec3(0.9, 0.05, 0.08) * mix(0.25, 1.6 * flick, uLit) * mix(0.5, 1.0, smoothstep(3.0, 28.0, vDist));
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
}
`;

const flameVertex = /* glsl */ `
attribute vec3 aFlame;
attribute vec3 aSeed;
uniform float uFlameY;
varying vec3 vFlame;
varying vec3 vSeed;
${MIN_SIZE_GLSL}
#include <fog_pars_vertex>
void main() {
    vFlame = aFlame;
    vSeed = aSeed;
    vec3 centre;
    float k = lanternEnlarge(centre);
    vec3 p = (position + vec3(0.0, uFlameY, 0.0) - centre) * k + centre;
    vec4 mvPosition = viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
}
`;

const flameFragment = /* glsl */ `
uniform float uTime;
uniform float uLit;
varying vec3 vFlame;
varying vec3 vSeed;
#include <fog_pars_fragment>
${NOISE_GLSL}
void main() {
    float flick = 0.75 + 0.25 * vnoise(vec3(uTime * 9.0, vSeed.x * 50.0, 3.0));
    vec3 col = mix(vec3(9.0, 4.2, 1.3), vFlame * 8.0 + vec3(1.0), 0.5);
    gl_FragColor = vec4(col * flick * vSeed.y * uLit, 1.0);
    #include <fog_fragment>
}
`;

// --------------------------------------------------------------- halo
// Phones skip the full-screen bloom pass; instead every lantern draws a soft
// camera-facing glow (one quad per lantern, additive), sized in world units up
// close and kept at a few pixels far away so distant lanterns still sparkle.
const haloVertex = /* glsl */ `
attribute vec3 aFlame;
attribute vec3 aSeed;
uniform float uPixelAngle;
uniform float uHaloPx;
varying vec2 vUv;
varying vec3 vCol;
varying float vI;
void main() {
    vec4 c = viewMatrix * modelMatrix * instanceMatrix * vec4(0.0, ${(LANTERN_HEIGHT * 0.42).toFixed(3)}, 0.0, 1.0);
    float s = length(instanceMatrix[0].xyz);
    float dist = max(-c.z, 0.1);
    float world = ${(LANTERN_HEIGHT * 2.0).toFixed(3)} * s;
    float size = max(world, uHaloPx * dist * uPixelAngle);
    // enlarged (far) halos get dimmer so they don't outshine near ones
    vI = aSeed.y * mix(0.45, 1.0, clamp(world / size, 0.0, 1.0));
    c.xy += position.xy * size;
    gl_Position = projectionMatrix * c;
    vUv = position.xy * 2.0;
    vCol = aFlame;
}
`;

const haloFragment = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying vec3 vCol;
varying float vI;
void main() {
    float r2 = dot(vUv, vUv);
    if (r2 >= 1.0) discard;
    float g = (exp(-r2 * 12.0) * 0.75 + exp(-r2 * 4.0) * 0.12) * (1.0 - r2);
    vec3 col = mix(vec3(1.0, 0.52, 0.18), vCol, 0.45);
    gl_FragColor = vec4(col * g * vI * 0.8, 1.0);
}
`;

let haloGeometry = null;
export function getHaloGeometry() {
    if (!haloGeometry) haloGeometry = new THREE.PlaneGeometry(1, 1);
    return haloGeometry;
}

export function createHaloMaterial(shared) {
    return new THREE.ShaderMaterial({
        vertexShader: haloVertex,
        fragmentShader: haloFragment,
        uniforms: { ...shared, uHaloPx: { value: 7 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
}

/** Uniforms shared by every lantern batch (time, screen size). */
export function createSharedUniforms() {
    return {
        uTime: { value: 0 },
        uPixelAngle: { value: 0.001 },
        uMinPx: { value: 3.5 },
    };
}

export function createLanternMaterials(shape, shared, { hero = false } = {}) {
    const def = SHAPE_DEFS[shape] || SHAPE_DEFS.classic;
    const own = {
        uFlameY: { value: def.flameY },
        uRibs: { value: def.ribs },
        uHoop: { value: def.hoop },
        uCrown: { value: def.crown },
        uFlat: { value: def.flat },
        uRepeat: { value: def.repeat },
        uLit: { value: 1 },
        uAmbient: { value: new THREE.Color(0.10, 0.07, 0.05) },
        uNameMap: { value: null },
        uHasName: { value: 0 },
        uTwin: { value: def.twin || 0 },
    };
    const uniforms = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...shared, ...own };
    const shell = new THREE.ShaderMaterial({
        vertexShader: shellVertex,
        fragmentShader: shellFragment,
        uniforms,
        side: THREE.DoubleSide,
        fog: true,
    });
    const flame = new THREE.ShaderMaterial({
        vertexShader: flameVertex,
        fragmentShader: flameFragment,
        uniforms,
        fog: true,
    });
    shell.userData.hero = hero;
    return { shell, flame, uniforms };
}

const flameGeometries = {};
export function getFlameGeometry(shape = 'classic') {
    const key = shape === 'twin' ? 'twin' : 'single';
    if (!flameGeometries[key]) {
        const one = () => { const g = new THREE.SphereGeometry(0.06, 8, 6); g.scale(1, 1.6, 1); return g; };
        if (key === 'twin') {
            const a = one(); a.translate(-TWIN_OFFSET, 0, 0);
            const b = one(); b.translate(TWIN_OFFSET, 0, 0);
            flameGeometries[key] = mergeGeometries([a, b], false);
            a.dispose(); b.dispose();
        } else {
            flameGeometries[key] = one();
        }
    }
    return flameGeometries[key];
}
