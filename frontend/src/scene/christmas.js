import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { createSnow } from './snow.js';

// Everything that only exists at Christmas: a decorated tree with gifts on
// the frozen lake, a string of lights, the Christmas star, snowfall, and
// Santa crossing the sky now and then. The decorations stay dimmer than the
// wish lanterns.

const BASE = import.meta.env.BASE_URL || '/';
export const TREE_POS = new THREE.Vector3(0.5, 0, -52); // in the middle of the ice, beyond the pier

const BULBS = [[1.0, 0.18, 0.12], [1.0, 0.72, 0.22], [0.25, 0.9, 0.4], [0.3, 0.55, 1.0]];

// Seeded, so the tree looks the same on every visit.
function rng(seed) {
    return () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };
}

/** Small glowing points that twinkle: tree lights and the pier string. */
function createBulbs(points, size) {
    const position = new Float32Array(points.length * 3);
    const color = new Float32Array(points.length * 3);
    const phase = new Float32Array(points.length);
    const rand = rng(77);
    points.forEach((p, i) => {
        position.set([p.x, p.y, p.z], i * 3);
        color.set(BULBS[i % BULBS.length], i * 3);
        phase[i] = rand() * Math.PI * 2;
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    const material = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uScale: { value: 800 }, uSize: { value: size } },
        vertexShader: /* glsl */ `
            uniform float uTime;
            uniform float uScale;
            uniform float uSize;
            attribute vec3 aColor;
            attribute float aPhase;
            varying vec3 vColor;
            void main() {
                float twinkle = 0.7 + 0.3 * sin(uTime * 2.2 + aPhase * 3.0);
                vColor = aColor * twinkle;
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = clamp(uSize * uScale / max(-mv.z, 0.1), 2.0, 40.0);
            }`,
        fragmentShader: /* glsl */ `
            varying vec3 vColor;
            void main() {
                float d = length(gl_PointCoord - 0.5) * 2.0;
                float a = smoothstep(0.45, 0.2, d) + 0.35 * smoothstep(1.0, 0.2, d);
                gl_FragColor = vec4(vColor * a * 1.1, a);
            }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Points(geometry, material);
    mesh.frustumCulled = false;
    return { mesh, material };
}

/** One tier of branches: a cone with a ragged, snow-tipped lower edge. */
function branchTier(radius, height, y, rand) {
    const geometry = new THREE.ConeGeometry(radius, height, 22, 3, true);
    const pos = geometry.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const green = new THREE.Color(0x1f5236), snow = new THREE.Color(0xaebfd6), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), py = pos.getY(i), z = pos.getZ(i);
        const low = py < -height / 2 + 0.01;
        const tip = Math.round((Math.atan2(z, x) / (Math.PI * 2)) * 22) % 2 === 0;
        if (low) {
            const k = tip ? 1.12 : 0.82;
            pos.setXYZ(i, x * k, py - (tip ? 0.35 : 0), z * k);
        }
        c.copy(green).lerp(snow, low && tip ? 0.8 : rand() * 0.08);
        colors.set([c.r, c.g, c.b], i * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    geometry.translate(0, y, 0);
    return geometry;
}

function createTree() {
    const group = new THREE.Group();
    group.position.copy(TREE_POS);
    const rand = rng(1225);
    const own = []; // for dispose
    const std = (params) => {
        const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...params });
        own.push(m);
        return m;
    };
    const add = (geometry, material, x = 0, y = 0, z = 0) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        group.add(mesh);
        own.push(geometry);
        return mesh;
    };

    // snow mound and trunk
    const snowMat = std({ color: 0x9fb2cc, emissive: 0x121a28 });
    add(new THREE.SphereGeometry(7, 32, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.11, 1), snowMat);
    add(new THREE.CylinderGeometry(0.45, 0.6, 2.2, 10), std({ color: 0x3a2717 }), 0, 1.4, 0);

    const needles = std({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x04100a });
    const tiers = [[4.2, 3.4, 3.6], [3.5, 3.1, 5.4], [2.8, 2.8, 7.1], [2.1, 2.5, 8.7], [1.35, 2.2, 10.1]];
    tiers.forEach(([r, h, y]) => add(branchTier(r, h, y, rand), needles));

    // lights spiralling up the branches
    const bulbs = [];
    const turns = 6.5, count = 110;
    for (let i = 0; i < count; i++) {
        const u = i / count;
        const y = 2.3 + u * 8.4;
        const a = u * turns * Math.PI * 2;
        // radius of the outermost branch tier at this height
        let r = 0.2;
        for (const [tr, th, ty] of tiers) {
            const k = (ty + th / 2 - y) / th;
            if (k >= 0 && k <= 1) r = Math.max(r, tr * k);
        }
        bulbs.push(new THREE.Vector3(Math.cos(a) * (r + 0.12), y, Math.sin(a) * (r + 0.12)));
    }

    // star on top
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
        const a = Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? 0.34 : 0.85;
        shape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    const starMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.1, 0.4) });
    own.push(starMat);
    add(new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelEnabled: false }), starMat, 0, 11.8, -0.09);

    // gifts around the foot of the tree, mostly on the side facing the pier
    const wraps = [0xb3242c, 0x1f6f4a, 0x2a4f9e, 0xc8962c, 0x7d3a8c];
    const ribbon = std({ color: 0xf0e0b0, emissive: 0x3a2f14 });
    const spots = [[-0.9, 4.3, 1.5], [1.1, 4.7, 1.1], [2.8, 3.8, 1.35], [-2.9, 3.6, 1.0], [0.1, 5.6, 0.8], [4.4, 2.2, 0.9], [-4.3, 2.0, 1.2]];
    spots.forEach(([x, z, s], i) => {
        const color = new THREE.Color(wraps[i % wraps.length]);
        const gift = new THREE.Group();
        const paper = std({ color, emissive: color.clone().multiplyScalar(0.16) });
        const h = s * (0.7 + rand() * 0.35);
        for (const [geo, mat] of [
            [new THREE.BoxGeometry(s, h, s), paper],
            [new THREE.BoxGeometry(s * 1.03, h * 1.03, s * 0.18), ribbon],
            [new THREE.BoxGeometry(s * 0.18, h * 1.03, s * 1.03), ribbon],
        ]) {
            gift.add(new THREE.Mesh(geo, mat));
            own.push(geo);
        }
        for (const side of [-1, 1]) {
            const geo = new THREE.TorusGeometry(s * 0.16, s * 0.05, 6, 12);
            const bow = new THREE.Mesh(geo, ribbon);
            bow.position.set(side * s * 0.15, h / 2 + s * 0.12, 0);
            bow.rotation.z = side * -0.7;
            gift.add(bow);
            own.push(geo);
        }
        const ground = 0.77 * Math.sqrt(Math.max(0, 1 - (x * x + z * z) / 49));
        gift.position.set(x, ground + h / 2 - 0.1, z);
        gift.rotation.y = rand() * 1.2 - 0.6;
        group.add(gift);
    });

    const lights = createBulbs(bulbs, 0.55);
    group.add(lights.mesh);
    own.push(lights.mesh.geometry, lights.material);
    return { group, lights: lights.material, dispose: () => own.forEach(o => o.dispose()) };
}

/** Swags of lights hung along both sides of the pier. */
function createPierLights() {
    const points = [];
    const posts = [3.5, 1.0, -1.5, -3.5]; // the pier's rope posts
    for (const x of [-1.37, 1.37]) {
        for (let s = 0; s < posts.length - 1; s++) {
            for (let i = 0; i < 12; i++) {
                const u = i / 12;
                points.push(new THREE.Vector3(x, 1.29 - Math.sin(u * Math.PI) * 0.17, THREE.MathUtils.lerp(posts[s], posts[s + 1], u)));
            }
        }
    }
    return createBulbs(points, 0.06);
}

/** The Christmas star: one still, bright star with soft rays. */
function createSkyStar() {
    const geometry = new THREE.BufferGeometry();
    const dir = new THREE.Vector3(-0.22, 0.56, -0.8).normalize().multiplyScalar(3000);
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dir.toArray()), 3));
    const material = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uPx: { value: 90 } },
        vertexShader: /* glsl */ `
            uniform float uPx;
            void main() {
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                gl_PointSize = uPx;
            }`,
        fragmentShader: /* glsl */ `
            uniform float uTime;
            void main() {
                vec2 p = (gl_PointCoord - 0.5) * 2.0;
                float d = length(p);
                float core = exp(-d * d * 180.0) * 3.0;
                float halo = exp(-d * 7.0) * 0.45;
                float rays = exp(-abs(p.x) * 55.0) * exp(-abs(p.y) * 3.2)
                           + exp(-abs(p.y) * 55.0) * exp(-abs(p.x) * 4.5);
                float a = (core + halo + rays * 0.8 * (0.9 + 0.1 * sin(uTime * 1.7))) * smoothstep(1.0, 0.6, d);
                gl_FragColor = vec4(vec3(1.0, 0.93, 0.76) * a, a);
            }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Points(geometry, material);
    mesh.frustumCulled = false;
    return { mesh, material };
}

const FLIGHT_SECONDS = 18;
const FIRST_FLIGHT = 6;   // seconds after arriving
const FLIGHT_EVERY = 75;

/** Santa's sleigh (modelled in Blender), flying past the moon now and then. */
function createSanta(eye, onArrive) {
    const group = new THREE.Group();
    group.visible = false;
    // Moonlit silhouette: dim blue body with a brighter edge.
    const body = new THREE.ShaderMaterial({
        vertexShader: /* glsl */ `
            varying vec3 vN;
            varying vec3 vView;
            void main() {
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                vN = normalize(normalMatrix * normal);
                vView = -mv.xyz;
                gl_Position = projectionMatrix * mv;
            }`,
        fragmentShader: /* glsl */ `
            varying vec3 vN;
            varying vec3 vView;
            void main() {
                float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vView))), 1.5);
                gl_FragColor = vec4(vec3(0.075, 0.095, 0.155) + vec3(0.36, 0.45, 0.66) * rim, 1.0);
            }`,
    });
    const nose = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.12, 0.08) });
    const legs = [];

    const draco = new DRACOLoader();
    draco.setDecoderPath(`${BASE}draco/`);
    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);
    const model = new THREE.Group();
    model.position.set(-5.4, -1.8, 0); // centre the team on its flight path
    group.add(model);
    let loaded = false;
    loader.load(`${BASE}models/santa.glb`, (gltf) => {
        gltf.scene.traverse((o) => {
            if (!o.isMesh) return;
            o.material.dispose();
            o.material = o.name.startsWith('nose') ? nose : body;
            const leg = /^leg_([fb])_(\d)_(\d)/.exec(o.name);
            if (leg) legs.push({ o, phase: Number(leg[2]) * 1.1 + (leg[1] === 'b' ? Math.PI : 0) + Number(leg[3]) * 0.35 });
        });
        model.add(gltf.scene);
        loaded = true;
        draco.dispose();
    }, undefined, (err) => console.warn('Could not load Santa:', err));

    // a faint trail of sparkles behind the sleigh
    const TRAIL = 70;
    const trailPos = new Float32Array(TRAIL * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
    const trailMat = new THREE.PointsMaterial({
        color: 0xffe3a8, size: 2, sizeAttenuation: false, transparent: true,
        opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const trail = new THREE.Points(trailGeo, trailMat);
    trail.frustumCulled = false;
    trail.visible = false;

    // Arc across the view, passing in front of the moon.
    const pathAt = (u, out) => {
        const az = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(-52, 58, u));
        const el = THREE.MathUtils.degToRad(17 + 6 * Math.sin(u * Math.PI * 0.8));
        return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))
            .multiplyScalar(150).add(eye);
    };
    const ahead = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3();
    const basis = new THREE.Matrix4();
    let clock = 0;
    let next = FIRST_FLIGHT;
    let flight = -1;

    return {
        group,
        trail,
        update(dt, allowed) {
            clock += dt;
            if (flight < 0 && loaded && clock >= next) {
                flight = 0;
                for (let i = 0; i < TRAIL; i++) pathAt(0, ahead).toArray(trailPos, i * 3);
                if (allowed) onArrive?.();
            }
            if (flight >= 0) {
                flight += dt;
                if (flight > FLIGHT_SECONDS) {
                    flight = -1;
                    next = clock + FLIGHT_EVERY;
                }
            }
            group.visible = trail.visible = allowed && flight >= 0;
            if (!group.visible) return;
            const u = flight / FLIGHT_SECONDS;
            pathAt(u, group.position);
            group.position.y += Math.sin(clock * 2.1) * 0.7;
            x.copy(pathAt(u + 0.02, ahead)).sub(pathAt(u, y)).normalize();
            z.crossVectors(x, y.set(0, 1, 0)).normalize();
            y.crossVectors(z, x);
            group.quaternion.setFromRotationMatrix(basis.makeBasis(x, y, z));
            group.scale.setScalar(2.3);
            for (const { o, phase } of legs) o.rotation.z = Math.sin(clock * 8 + phase) * 0.45;
            // sparkles: each one trails a little further back along the path
            for (let i = 0; i < TRAIL; i++) {
                const back = pathAt(u - 0.055 - (i / TRAIL) * 0.12, ahead);
                back.y += Math.sin(i * 12.9 + clock * 3) * (0.4 + i * 0.035) - 1.5;
                back.toArray(trailPos, i * 3);
            }
            trailGeo.attributes.position.needsUpdate = true;
        },
        dispose() {
            group.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
            body.dispose();
            nose.dispose();
            trailGeo.dispose();
            trailMat.dispose();
        },
    };
}

export function createChristmas(tier, eye, { onSanta } = {}) {
    const group = new THREE.Group();
    group.name = 'christmas';
    const tree = createTree();
    const pier = createPierLights();
    const star = createSkyStar();
    const snow = createSnow({ phone: 600, low: 500, medium: 1500, high: 3000, ultra: 5000 }[tier.name] ?? 1500);
    const santa = createSanta(eye, onSanta);
    group.add(tree.group, pier.mesh, star.mesh, snow.points, santa.group, santa.trail);

    return {
        group,
        /** `santaAllowed` is false in free camera, where the model would be seen up close. */
        update(time, dt, camera, santaAllowed) {
            tree.lights.uniforms.uTime.value = time;
            pier.material.uniforms.uTime.value = time;
            star.material.uniforms.uTime.value = time;
            snow.update(time, camera);
            santa.update(dt, santaAllowed);
        },
        setScale(heightPx, fov) {
            const scale = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
            tree.lights.uniforms.uScale.value = scale;
            pier.material.uniforms.uScale.value = scale;
            star.material.uniforms.uPx.value = Math.min(160, heightPx * 0.09);
            snow.setScale(heightPx, fov);
        },
        dispose() {
            tree.dispose();
            pier.mesh.geometry.dispose();
            pier.material.dispose();
            star.mesh.geometry.dispose();
            star.material.dispose();
            snow.dispose();
            santa.dispose();
        },
    };
}
