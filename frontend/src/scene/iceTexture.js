import * as THREE from 'three';

// A seamless ice texture, painted once at startup (nothing to download):
//   R = snow drifts (soft, large shapes with grainy edges)
//   G = cracks (crisp hairlines that branch)
//   B = skate-like scratches and fine speckle

function rng(seed) {
    return () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };
}

/** Value noise that repeats every `period` cells, so the texture tiles. */
function tileNoise(rand, period) {
    const v = Float32Array.from({ length: period * period }, rand);
    const at = (x, y) => v[(y % period) * period + (x % period)];
    return (u, w) => {
        const x = u * period, y = w * period;
        const ix = Math.floor(x), iy = Math.floor(y);
        const fx = x - ix, fy = y - iy;
        const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
        const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1);
        return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    };
}

/** Draw white lines on black; each stroke is repeated across the edges. */
function paint(size, draw) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#fff';
    draw((points, width, alpha) => {
        ctx.lineWidth = width;
        ctx.globalAlpha = alpha;
        for (const ox of [-size, 0, size]) {
            for (const oy of [-size, 0, size]) {
                ctx.beginPath();
                points.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x + ox, y + oy));
                ctx.stroke();
            }
        }
    });
    return ctx.getImageData(0, 0, size, size).data;
}

export function createIceTexture(size = 1024) {
    const rand = rng(4021);
    const k = size / 1024;

    const cracks = paint(size, (line) => {
        const walk = (x, y, angle, length, width, depth) => {
            const points = [[x, y]];
            for (let s = 0; s < length; s++) {
                angle += (rand() - 0.5) * 0.7;
                x += Math.cos(angle) * 14 * k;
                y += Math.sin(angle) * 14 * k;
                points.push([x, y]);
                if (depth > 0 && rand() < 0.11) {
                    walk(x, y, angle + (rand() < 0.5 ? 1 : -1) * (0.6 + rand() * 0.7), Math.floor(length * 0.45), width * 0.65, depth - 1);
                }
            }
            line(points, width * k, 0.5 + rand() * 0.5);
        };
        for (let i = 0; i < 11; i++) walk(rand() * size, rand() * size, rand() * Math.PI * 2, 18 + Math.floor(rand() * 30), 2.4, 2);
    });

    const scratches = paint(size, (line) => {
        for (let i = 0; i < 260; i++) {
            let x = rand() * size, y = rand() * size, a = rand() * Math.PI * 2;
            const bend = (rand() - 0.5) * 0.12;
            const points = [[x, y]];
            for (let s = 0; s < 8; s++) {
                a += bend;
                x += Math.cos(a) * (6 + rand() * 6) * k;
                y += Math.sin(a) * (6 + rand() * 6) * k;
                points.push([x, y]);
            }
            line(points, (0.7 + rand() * 0.7) * k, 0.15 + rand() * 0.4);
        }
    });

    const octaves = [[5, 0.5], [11, 0.25], [23, 0.13], [53, 0.08], [131, 0.04]].map(([p, a]) => [tileNoise(rand, p), a]);
    // The drift noise is soft, so it is worked out at half resolution (four
    // times quicker); the cracks and scratches stay at full sharpness.
    const half = size / 2;
    const soft = new Uint8Array(half * half);
    for (let y = 0; y < half; y++) {
        for (let x = 0; x < half; x++) {
            let n = 0;
            for (const [fn, amp] of octaves) n += fn(x / half, y / half) * amp;
            soft[y * half + x] = Math.max(0, Math.min(255, n * 255));
        }
    }
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
        const row = (y >> 1) * half;
        for (let x = 0; x < size; x++) {
            const i = (y * size + x) * 4;
            const speckle = rand() > 0.993 ? 200 : rand() * 40;
            data[i] = soft[row + (x >> 1)];
            data[i + 1] = cracks[i];
            data[i + 2] = Math.min(255, scratches[i] + speckle);
            data[i + 3] = 255;
        }
    }

    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
}
