import * as THREE from 'three';

// Shore around the lake. The viewer stands on a pier that runs out from the
// near shore; the banks curve away on both sides, forming a cove.
//
// Coordinates: lake extends toward -z. Shoreline: z = 10 - 0.0125 x²
// (land is on the +z side of that curve).

export function shoreZ(x) {
    return 10 - 0.0125 * x * x;
}

// Deterministic 2D value noise + fbm (same results every load).
function hash(ix, iz) {
    let h = (ix * 374761393 + iz * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
    return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}
export function fbm2(x, z, octaves = 4) {
    let v = 0, a = 0.5, t = 0;
    for (let i = 0; i < octaves; i++) {
        v += a * noise(x, z);
        t += a;
        x *= 2.03; z *= 2.03; a *= 0.5;
    }
    return v / t;
}

const smooth = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/** Signed distance-ish from the shoreline: > 0 on land, < 0 in the lake. */
export function landDistance(x, z) {
    return z - shoreZ(x);
}

/** Ground height at (x, z). Water surface is y = 0. */
export function terrainHeight(x, z) {
    const d = landDistance(x, z);
    let h = -1.8 + 2.5 * smooth(-7, 3, d);                         // lake bed -> beach
    h += smooth(2, 45, d) * (2.0 + 10 * fbm2(x * 0.012 + 3, z * 0.012 - 7)); // rising banks
    h += smooth(30, 200, d) * 14 * fbm2(x * 0.004 + 11, z * 0.004 + 5, 3);  // distant hills
    h += (fbm2(x * 0.35, z * 0.35, 2) - 0.5) * 0.35 * smooth(0, 4, d);    // small bumps
    return h;
}

export function createTerrain(tier, { winter = false } = {}) {
    const N = tier.name === 'low' || tier.name === 'phone' ? 110 : 190;
    const R = 470; // edge sits just behind the treeline ring (radius 420)
    const positions = [];
    const colors = [];
    const indices = [];
    const warp = (u) => Math.sign(u) * Math.pow(Math.abs(u), 1.7) * R; // dense near the viewer

    // Winter: snow over everything, frozen mud at the edge, rock poking out.
    const mud = winter ? [0.22, 0.28, 0.38] : [0.030, 0.024, 0.018];
    const grass = winter ? [0.40, 0.49, 0.64] : [0.020, 0.030, 0.016];
    const grassLight = winter ? [0.70, 0.78, 0.92] : [0.034, 0.045, 0.024];
    const rock = winter ? [0.10, 0.12, 0.17] : [0.040, 0.040, 0.042];

    for (let j = 0; j <= N; j++) {
        for (let i = 0; i <= N; i++) {
            // square -> disc (elliptical grid mapping), then denser near the viewer
            const u = i / N * 2 - 1;
            const v = j / N * 2 - 1;
            const du = u * Math.sqrt(1 - v * v / 2);
            const dv = v * Math.sqrt(1 - u * u / 2);
            const rr = Math.hypot(du, dv);
            const k = rr > 1e-6 ? warp(rr) / rr : 0;
            const x = du * k;
            const z = dv * k;
            const y = terrainHeight(x, z);
            positions.push(x, y, z);
            const d = landDistance(x, z);
            const n = fbm2(x * 0.08, z * 0.08, 3);
            const wet = 1 - smooth(-0.5, 2.5, d);
            const rocky = smooth(0.62, 0.75, fbm2(x * 0.03 + 50, z * 0.03, 3)) * smooth(5, 15, d);
            const c = [0, 1, 2].map(k => {
                let v = grass[k] + (grassLight[k] - grass[k]) * n;
                v = v + (mud[k] - v) * wet;
                v = v + (rock[k] - v) * rocky;
                return v;
            });
            colors.push(...c);
        }
    }
    for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
            const a = j * (N + 1) + i;
            const b = a + 1;
            const c = a + N + 1;
            const d = c + 1;
            indices.push(a, c, b, b, c, d);
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    // snow picks up the moonlit sky
    if (winter) material.emissive.setRGB(0.010, 0.016, 0.030);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'terrain';

    return {
        mesh,
        dispose() { geometry.dispose(); material.dispose(); },
    };
}
