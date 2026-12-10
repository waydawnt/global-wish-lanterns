import * as THREE from 'three';

// Layered silhouettes around the lake: a near treeline, rolling hills and
// distant mountains. Vertex-coloured, fogged, one draw call per layer.

function makeRng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Periodic 1D value noise (wraps around the circle seamlessly).
function periodicNoise(rng, period) {
    const values = Array.from({ length: period }, rng);
    return (x) => {
        const i = Math.floor(x);
        const f = x - i;
        const a = values[((i % period) + period) % period];
        const b = values[(((i + 1) % period) + period) % period];
        const u = f * f * (3 - 2 * f);
        return a + (b - a) * u;
    };
}

function makeLayer({ radius, base, amplitude, octaves, trees, seed, segments, top, bottom }) {
    const rng = makeRng(seed);
    const noises = octaves.map(o => ({ ...o, fn: periodicNoise(rng, o.period) }));
    const treeNoise = trees ? periodicNoise(rng, trees.period) : null;

    const positions = new Float32Array((segments + 1) * 2 * 3);
    const colors = new Float32Array((segments + 1) * 2 * 3);
    const indices = [];

    for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const angle = t * Math.PI * 2;
        let h = base;
        for (const o of noises) h += o.fn(t * o.period) * o.amp * amplitude;
        if (treeNoise) {
            // Spiky conifer-like crowns.
            const v = treeNoise(t * trees.period);
            h += Math.pow(v, 3) * trees.height + (rng() - 0.5) * trees.jitter;
        }
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;
        const k = i * 6;
        positions.set([x, h, z, x, -4, z], k);
        colors.set([...top, ...bottom], k);
        if (i < segments) {
            const a = i * 2;
            indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    return geometry;
}

// Winter versions of each layer's colours: snowy slopes under the moon.
const WINTER = [
    { top: [0.042, 0.056, 0.090], bottom: [0.020, 0.028, 0.047] },
    { top: [0.018, 0.026, 0.044], bottom: [0.036, 0.050, 0.082] },
    { top: [0.010, 0.016, 0.028], bottom: [0.030, 0.042, 0.070] },
];

export function createHills({ winter = false } = {}) {
    const group = new THREE.Group();
    group.name = 'hills';

    const layers = [
        {   // distant mountains: lighter, bluer (more atmosphere in front)
            radius: 2600, base: 90, amplitude: 330, segments: 720, seed: 11,
            octaves: [{ period: 5, amp: 0.6 }, { period: 13, amp: 0.3 }, { period: 41, amp: 0.1 }],
            top: [0.0075, 0.010, 0.019], bottom: [0.016, 0.021, 0.034],
        },
        {   // rolling hills
            radius: 1100, base: 30, amplitude: 150, segments: 900, seed: 23,
            octaves: [{ period: 7, amp: 0.55 }, { period: 23, amp: 0.3 }, { period: 70, amp: 0.15 }],
            trees: { period: 900, height: 9, jitter: 2 },
            top: [0.0035, 0.005, 0.009], bottom: [0.010, 0.014, 0.022],
        },
        {   // near treeline around the shore
            radius: 420, base: 6, amplitude: 26, segments: 2400, seed: 37,
            octaves: [{ period: 9, amp: 0.6 }, { period: 31, amp: 0.4 }],
            trees: { period: 1400, height: 16, jitter: 3 },
            top: [0.0015, 0.002, 0.003], bottom: [0.006, 0.008, 0.012],
        },
    ];

    // No scene fog: each layer already carries its own aerial-perspective
    // colours. With fog the far ridges took on exactly the sky's horizon
    // colour and read as an empty band of sky above the treeline.
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
    const geometries = layers.map((layer, i) => makeLayer(winter ? { ...layer, ...WINTER[i] } : layer));
    geometries.forEach(g => group.add(new THREE.Mesh(g, material)));

    return {
        group,
        dispose() { geometries.forEach(g => g.dispose()); material.dispose(); },
    };
}
