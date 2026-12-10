import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { NOISE_GLSL } from './shaders/noise.glsl.js';
import { RippleSim } from './ripples.js';
import { createIceTexture } from './iceTexture.js';

// A still night lake: a planar mirror with physically based Fresnel, tiny
// non-flowing surface tremor, and real ripples where something touches it.

const RIPPLE_AREA = 64; // metres simulated around the viewer

const WaterShader = {
    name: 'LakeWater',
    uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
            color: { value: null },
            tDiffuse: { value: null },
            textureMatrix: { value: null },
            tRipple: { value: null },
            tRipplePrev: { value: null },
            uRippleBlend: { value: 0 },
            uRippleOn: { value: 0 },
            uRippleRect: { value: new THREE.Vector4() },
            uRippleTexel: { value: 1 / 512 },
            uRippleStrength: { value: 1 },
            uTime: { value: 0 },
            uMicro: { value: 1 },
            uIce: { value: 0 },
            uIceMap: { value: null },
            uDeep: { value: new THREE.Color().setRGB(0.002, 0.004, 0.007, THREE.LinearSRGBColorSpace) },
        },
    ]),
    vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 vUv;
        varying vec3 vWorld;
        #include <fog_pars_vertex>
        void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorld = wp.xyz;
            vUv = textureMatrix * vec4(position, 1.0);
            vec4 mvPosition = viewMatrix * wp;
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
        }
    `,
    fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform sampler2D tRipple;
        uniform sampler2D tRipplePrev;
        uniform float uRippleBlend;
        uniform float uRippleOn;
        uniform vec4 uRippleRect;
        uniform float uRippleTexel;
        uniform float uRippleStrength;
        uniform float uTime;
        uniform float uMicro;
        uniform float uIce;            // 1 = the lake is frozen (Christmas)
        uniform sampler2D uIceMap;     // r = snow drifts, g = cracks, b = scratches
        uniform vec3 uDeep;
        varying vec4 vUv;
        varying vec3 vWorld;
        #include <fog_pars_fragment>

        ${NOISE_GLSL}

        // Tiny surface tremor: evolves in place (no drift), so the lake
        // reads as still water rather than a flowing river.
        float tremor(vec2 p) {
            float t = uTime;
            return vnoise(vec3(p * 0.35, t * 0.05)) * 0.6
                 + vnoise(vec3(p * 1.1, t * 0.09 + 4.0)) * 0.25;
        }

        float rippleHeight(vec2 uv) {
            return mix(texture2D(tRipplePrev, uv).r, texture2D(tRipple, uv).r, uRippleBlend);
        }

        // Frozen lake: a frosted mirror with drifts of snow, hairline cracks
        // and scratches. The reflection is softer where the frost is thick.
        vec3 ice(vec3 V, float dist) {
            vec2 p = vWorld.xz;
            // three scales, each turned differently, so no repeat is visible
            vec4 big = texture2D(uIceMap, p / 71.0);
            vec4 mid = texture2D(uIceMap, mat2(0.8, 0.6, -0.6, 0.8) * p / 23.0);
            vec4 fine = texture2D(uIceMap, mat2(0.28, -0.96, 0.96, 0.28) * p / 6.5);
            float frost = big.r * 0.62 + mid.r * 0.28 + fine.r * 0.10;
            float near = 1.0 - smoothstep(15.0, 90.0, dist);
            vec2 off = (vec2(fine.r, mid.r) - 0.5) * 0.014 * near;
            float r = (0.002 + 0.012 * frost) / max(1.0, dist * 0.03);
            vec3 refl = vec3(0.0);
            vec2 taps[5] = vec2[5](vec2(0.0), vec2(0.4, 1.0), vec2(-0.5, -1.3), vec2(0.9, -0.5), vec2(-0.8, 1.9));
            for (int i = 0; i < 5; i++) {
                vec4 uv = vUv;
                uv.xy += (off + taps[i] * vec2(r * 0.5, r * 1.5)) * uv.w;
                refl += texture2DProj(tDiffuse, uv).rgb;
            }
            refl *= 0.2;
            float cosT = clamp(V.y, 0.0, 1.0);
            float fresnel = 0.09 + 0.91 * pow(1.0 - cosT, 4.0);
            vec3 base = vec3(0.018, 0.038, 0.066) * (0.7 + 0.65 * mid.r);
            vec3 col = mix(base, base * 0.35 + refl * 0.85, fresnel);
            // snow drifts with a crisp, powdery edge
            float drift = smoothstep(0.47, 0.56, frost + (fine.r - 0.5) * 0.22);
            vec3 powder = vec3(0.105, 0.14, 0.21) * (0.78 + 0.45 * fine.r + 0.25 * fine.b);
            col = mix(col, powder + refl * 0.08, drift * 0.9);
            float clear = 1.0 - drift;
            float crack = max(mid.g, fine.g * 0.55 * near);
            col += vec3(0.13, 0.18, 0.27) * crack * clear;
            col += vec3(0.05, 0.07, 0.11) * fine.b * clear * near;
            col += vec3(0.16) * smoothstep(0.55, 0.8, fine.b) * drift * near; // glints
            return col;
        }

        void main() {
            vec3 toCam = cameraPosition - vWorld;
            float dist = length(toCam);
            vec3 V = toCam / dist;
            if (uIce > 0.5) {
                gl_FragColor = vec4(ice(V, dist), 1.0);
                #include <fog_fragment>
                return;
            }
            vec3 n = vec3(0.0, 1.0, 0.0);
            vec2 rip = vec2(0.0);

            // Micro tremor, faded with distance to avoid shimmering.
            float microFade = (1.0 - smoothstep(20.0, 160.0, dist)) * uMicro;
            if (microFade > 0.001) {
                vec2 p = vWorld.xz;
                float e = 0.15;
                float h0 = tremor(p);
                vec2 g = vec2(tremor(p + vec2(e, 0.0)) - h0, tremor(p + vec2(0.0, e)) - h0) / e;
                n.xz -= g * 0.010 * microFade;
            }

            // Ripples from the simulation.
            if (uRippleOn > 0.5) {
                vec2 ruv = vec2((vWorld.x - uRippleRect.x) / uRippleRect.z + 0.5,
                          1.0 - ((vWorld.z - uRippleRect.y) / uRippleRect.z + 0.5));
                if (all(greaterThan(ruv, vec2(0.0))) && all(lessThan(ruv, vec2(1.0)))) {
                    vec2 eb = min(ruv, 1.0 - ruv);
                    float fade = smoothstep(0.0, 0.1, min(eb.x, eb.y));
                    float t = uRippleTexel;
                    float hx = rippleHeight(ruv + vec2(t, 0.0)) - rippleHeight(ruv - vec2(t, 0.0));
                    float hz = rippleHeight(ruv - vec2(0.0, t)) - rippleHeight(ruv + vec2(0.0, t));
                    rip = vec2(hx, hz) * uRippleStrength * fade;
                    n.xz -= rip;
                }
            }
            n = normalize(n);

            // Schlick Fresnel for water (F0 = 0.02).
            float cosT = clamp(dot(n, V), 0.0, 1.0);
            float fresnel = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);

            // Distort the mirror lookup by the surface normal.
            vec4 uv = vUv;
            // Ripples bend the reflection more strongly than the faint tremor.
            vec2 tremorSlope = n.xz + rip;
            uv.xy += (tremorSlope * 0.12 / max(1.0, dist * 0.08) - rip * 0.35) * uv.w;
            vec3 refl = texture2DProj(tDiffuse, uv).rgb;

            vec3 col = mix(uDeep, refl, fresnel);
            // Ripple slopes tilt towards the brighter horizon sky and catch
            // nearby light, so rings and wakes read as soft silver lines.
            float slope = length(rip);
            float sheen = smoothstep(0.02, 0.35, slope) * (0.35 + 0.65 * smoothstep(0.0, 0.25, rip.y));
            col += (vec3(0.022, 0.03, 0.05) + refl * 0.45) * sheen;
            gl_FragColor = vec4(col, 1.0);
            #include <fog_fragment>
        }
    `,
};

export function createWater(renderer, tier, viewerXZ, { frozen = false } = {}) {
    const geometry = new THREE.CircleGeometry(4500, 128); // round: no square edge from above
    const size = new THREE.Vector2();
    renderer.getDrawingBufferSize(size);

    const water = new Reflector(geometry, {
        shader: WaterShader,
        textureWidth: Math.max(64, Math.round(size.x * tier.reflectionScale)),
        textureHeight: Math.max(64, Math.round(size.y * tier.reflectionScale)),
        clipBias: 0.0,
        multisample: tier.msaa > 0 ? 4 : 0,
    });
    water.rotation.x = -Math.PI / 2;
    water.name = 'water';
    water.material.fog = true;

    const ripples = new RippleSim(renderer, tier.rippleRes, viewerXZ, RIPPLE_AREA);
    const u = water.material.uniforms;
    u.uMicro.value = tier.microDetail;
    u.uRippleOn.value = ripples.enabled ? 1 : 0;
    u.uIce.value = frozen ? 1 : 0;
    const iceMap = frozen ? createIceTexture(tier.name === 'low' ? 512 : 1024) : null;
    u.uIceMap.value = iceMap;
    u.uRippleRect.value.set(viewerXZ.x, viewerXZ.y, RIPPLE_AREA, 0);
    if (ripples.enabled) {
        u.uRippleTexel.value = 1 / tier.rippleRes;
        // Slope scale: keep ripple steepness the same at every resolution.
        u.uRippleStrength.value = 8.0 * (tier.rippleRes / 512);
    }

    return {
        mesh: water,
        ripples,
        update(time, dt) {
            ripples.update(dt);
            u.uTime.value = time;
            if (ripples.enabled) {
                u.tRipple.value = ripples.texture;
                u.tRipplePrev.value = ripples.previousTexture;
                u.uRippleBlend.value = ripples.blend;
            }
        },
        setSize(w, h) {
            water.getRenderTarget().setSize(
                Math.max(64, Math.round(w * tier.reflectionScale)),
                Math.max(64, Math.round(h * tier.reflectionScale)));
        },
        dispose() {
            ripples.dispose();
            iceMap?.dispose();
            water.dispose();
            geometry.dispose();
        },
    };
}
