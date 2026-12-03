import * as THREE from 'three';
import {
    LANTERN_HEIGHT, SHAPE_DEFS, getShapeGeometry, getFlameGeometry, disposeGeometryCache,
    createSharedUniforms, createLanternMaterials,
} from './lanternMesh.js';
import { SHAPES, PAPER_BY_ID, FLAME_BY_ID, PATTERN_BY_ID, styleForWish, normalizeStyle } from '../lanternStyles.js';

// Lanterns are drawn in one batch per shape (paper shell + flame, two
// InstancedMeshes each), so 1,500 styled lanterns cost ~10 draw calls.
// Motion is simulated on the CPU with a cheap buoyancy + wind model.

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _v = new THREE.Vector3();

function styleAttributes(style) {
    const s = normalizeStyle(style);
    return {
        tint: PAPER_BY_ID[s.paper].rgb,
        flame: FLAME_BY_ID[s.flame].rgb,
        pattern: PATTERN_BY_ID[s.pattern].index,
    };
}

class ShapeBatch {
    constructor(shape, capacity, radialSegments, shared) {
        this.shape = shape;
        this.capacity = capacity;
        this.count = 0;
        this.items = new Array(capacity);

        const shellGeo = getShapeGeometry(shape, radialSegments).clone();
        const flameGeo = getFlameGeometry().clone();
        this.tint = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
        this.flame = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
        this.seed = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
        for (const a of [this.tint, this.flame, this.seed]) a.setUsage(THREE.DynamicDrawUsage);
        shellGeo.setAttribute('aTint', this.tint);
        shellGeo.setAttribute('aFlame', this.flame);
        shellGeo.setAttribute('aSeed', this.seed);
        flameGeo.setAttribute('aFlame', this.flame);
        flameGeo.setAttribute('aSeed', this.seed);

        const { shell, flame } = createLanternMaterials(shape, shared);
        this.shell = new THREE.InstancedMesh(shellGeo, shell, capacity);
        this.shell.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.shell.frustumCulled = false;
        this.shell.count = 0;
        this.shell.name = `lanterns-${shape}`;
        this.flames = new THREE.InstancedMesh(flameGeo, flame, capacity);
        this.flames.instanceMatrix = this.shell.instanceMatrix; // share transforms
        this.flames.frustumCulled = false;
        this.flames.count = 0;
    }

    add(item, attrs, brightness) {
        const slot = this.count++;
        this.items[slot] = item;
        item.batch = this;
        item.slot = slot;
        this.tint.setXYZ(slot, ...attrs.tint);
        this.flame.setXYZ(slot, ...attrs.flame);
        this.seed.setXYZ(slot, Math.random(), brightness, attrs.pattern);
        this.markDirty();
    }

    remove(item) {
        const slot = item.slot;
        const last = this.count - 1;
        if (slot !== last) {
            const moved = this.items[last];
            for (const a of [this.tint, this.flame, this.seed]) {
                a.setXYZ(slot, a.getX(last), a.getY(last), a.getZ(last));
            }
            this.items[slot] = moved;
            moved.slot = slot;
        }
        this.items[last] = undefined;
        this.count = last;
        item.batch = null;
        this.markDirty();
    }

    markDirty() {
        this.tint.needsUpdate = this.flame.needsUpdate = this.seed.needsUpdate = true;
        this.shell.count = this.flames.count = this.count;
    }

    clear() {
        this.items.fill(undefined);
        this.count = 0;
        this.shell.count = this.flames.count = 0;
    }

    dispose() {
        this.shell.geometry.dispose();
        this.flames.geometry.dispose();
        this.shell.material.dispose();
        this.flames.material.dispose();
        this.shell.dispose();
        this.flames.dispose();
    }
}

export class LanternSystem {
    constructor(capacity, { radialSegments = 24 } = {}) {
        this.capacity = capacity;
        this.count = 0;
        this.next = 0; // ring-buffer cursor once full
        this.items = new Array(capacity);
        this.time = 0;
        this.radialSegments = radialSegments;

        this.shared = createSharedUniforms();
        this.uniforms = this.shared;
        this.group = new THREE.Group();
        this.batches = {};
        for (const { id } of SHAPES) {
            const b = new ShapeBatch(id, capacity, radialSegments, this.shared);
            this.batches[id] = b;
            this.group.add(b.shell, b.flames);
        }
    }

    /**
     * Add a lantern. Returns its item.
     * @param {object} wish  { message, author, createdAt, style }
     * @param {object} opts  { position, fadeIn, own, scale, yaw, style }
     */
    add(wish, { position, fadeIn = 3, own = false, scale, yaw, style } = {}) {
        let i;
        if (this.count < this.capacity) {
            i = this.count++;
        } else {
            i = this.next;
            this.next = (this.next + 1) % this.capacity;
            const old = this.items[i];
            if (old?.batch) old.batch.remove(old);
        }
        const s = style ? normalizeStyle(style) : styleForWish(wish);
        const item = {
            wish,
            own,
            style: s,
            pos: position.clone(),
            vel: new THREE.Vector3(0, 0, 0),
            rise: 0.35 + Math.random() * 0.45,      // terminal rise speed m/s
            phase: Math.random() * Math.PI * 2,
            spin: (Math.random() - 0.5) * 0.25,     // slow yaw rad/s
            yaw: yaw ?? Math.random() * Math.PI * 2,
            age: 0,
            fadeIn,
            scale: scale ?? 0.9 + Math.random() * 0.25,
            batch: null,
            slot: -1,
        };
        this.items[i] = item;
        const brightness = own ? 1.5 : 0.85 + Math.random() * 0.3;
        item.bright = brightness;
        item.dying = 0;
        item.ceiling = own ? 230 : undefined; // set on first update (needs the viewer)
        this.batches[s.shape].add(item, styleAttributes(s), brightness);
        return item;
    }

    clear() {
        this.count = 0;
        this.next = 0;
        this.items.fill(undefined);
        Object.values(this.batches).forEach(b => b.clear());
    }

    /**
     * Real sky lanterns burn out after a few minutes. When one reaches its
     * ceiling its flame dies and it fades away; a lantern is then released
     * again from the lake, so the sky stays full at every height.
     */
    static ceilingFor(item, viewer) {
        const r = Math.hypot(item.pos.x - viewer.x, item.pos.z - viewer.z);
        return Math.max(item.pos.y + 6, 22 + Math.random() * (40 + r * 0.35));
    }

    respawn(item, viewer) {
        const angle = Math.random() * Math.PI * 2;
        const radius = 30 + Math.pow(Math.random(), 1.5) * 610;
        item.pos.set(viewer.x + Math.cos(angle) * radius, 0.3, viewer.z + Math.sin(angle) * radius);
        item.vel.set(0, 0, 0);
        item.age = 0;
        item.fadeIn = 3;
        item.dying = 0;
        item.ceiling = LanternSystem.ceilingFor(item, viewer);
        this.setBrightness(item, item.bright);
    }

    setBrightness(item, v) {
        const b = item.batch;
        b.seed.setY(item.slot, v);
        b.seed.needsUpdate = true;
    }

    /** Call when the camera FOV or viewport height changes. */
    setViewport(camera, heightPx) {
        this.shared.uPixelAngle.value = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.max(1, heightPx);
    }

    update(dt, time, viewer) {
        this.time = time;
        this.shared.uTime.value = time;

        for (let i = 0; i < this.count; i++) {
            const it = this.items[i];
            it.age += dt;

            // Wind: steady breeze plus slow, large swirls shared by
            // neighbouring lanterns so they drift together.
            const p = it.pos;
            const wx = 0.22 + 0.35 * Math.sin(p.z * 0.011 + time * 0.05) + 0.12 * Math.sin(p.y * 0.05 + time * 0.13);
            const wz = -0.30 + 0.35 * Math.cos(p.x * 0.009 - time * 0.04) + 0.12 * Math.cos(p.y * 0.04 + time * 0.11);

            // Buoyancy with drag towards terminal velocity (first seconds:
            // slow lift-off as the air inside heats).
            const lift = Math.min(1, it.age / 6);
            const k = Math.min(1, dt * 0.6);
            it.vel.x += (wx * lift - it.vel.x) * k;
            it.vel.z += (wz * lift - it.vel.z) * k;
            it.vel.y += (it.rise * (0.35 + 0.65 * lift) - it.vel.y) * k;
            p.addScaledVector(it.vel, dt);

            if (it.ceiling === undefined) it.ceiling = LanternSystem.ceilingFor(it, viewer);
            if (p.y > it.ceiling || it.dying > 0) {
                // the candle gutters out over ~6 s
                it.dying += dt;
                const f = Math.max(0, 1 - it.dying / 6);
                this.setBrightness(it, it.bright * f * f * (0.85 + 0.15 * Math.sin(time * 17 + it.phase)));
                if (f <= 0) this.respawn(it, viewer);
            }
            if (Math.abs(p.x - viewer.x) > 1500 || Math.abs(p.z - viewer.z) > 1500) {
                this.respawn(it, viewer);
            }

            // Pendulum sway + lean into the wind + slow spin.
            it.yaw += it.spin * dt;
            const sway = 0.05 + 0.03 * Math.sin(time * 0.3 + it.phase);
            _e.set(
                Math.sin(time * 0.7 + it.phase) * sway - it.vel.z * 0.08,
                it.yaw,
                Math.cos(time * 0.55 + it.phase * 1.3) * sway + it.vel.x * 0.08,
            );
            _q.setFromEuler(_e);
            const grow = Math.min(1, it.age / it.fadeIn);
            const s = it.scale * (grow * grow * (3 - 2 * grow));
            _s.set(s, s, s);
            _m.compose(p, _q, _s);
            _m.toArray(it.batch.shell.instanceMatrix.array, it.slot * 16);
        }
        for (const b of Object.values(this.batches)) {
            if (b.count) b.shell.instanceMatrix.needsUpdate = true;
        }
    }

    /**
     * Screen-space picking: the lantern nearest to the click (in pixels),
     * preferring closer lanterns. Works even for tiny distant lanterns.
     */
    pick(clientX, clientY, camera, width, height) {
        let best = -1;
        let bestScore = Infinity;
        const focal = height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
        for (let i = 0; i < this.count; i++) {
            const it = this.items[i];
            _p.copy(it.pos);
            _p.y += LANTERN_HEIGHT * 0.5 * it.scale;
            _v.copy(_p).project(camera);
            if (_v.z > 1 || _v.z < -1) continue;
            const sx = (_v.x * 0.5 + 0.5) * width;
            const sy = (-_v.y * 0.5 + 0.5) * height;
            const dpx = Math.hypot(sx - clientX, sy - clientY);
            const distance = camera.position.distanceTo(_p);
            const radiusPx = Math.max(16, (0.7 * it.scale / distance) * focal);
            if (dpx > radiusPx) continue;
            const score = dpx / radiusPx + distance * 0.002;
            if (score < bestScore) { bestScore = score; best = i; }
        }
        return best >= 0 ? this.items[best] : null;
    }

    /** The n lanterns nearest the camera (within maxDist). */
    nearest(cameraPos, n, maxDist) {
        const out = [];
        const max2 = maxDist * maxDist;
        for (let i = 0; i < this.count; i++) {
            const d2 = this.items[i].pos.distanceToSquared(cameraPos);
            if (d2 > max2) continue;
            if (out.length < n) {
                out.push([d2, i]);
                out.sort((a, b) => a[0] - b[0]);
            } else if (d2 < out[n - 1][0]) {
                out[n - 1] = [d2, i];
                out.sort((a, b) => a[0] - b[0]);
            }
        }
        return out.map(([, i]) => this.items[i]);
    }

    dispose() {
        Object.values(this.batches).forEach(b => b.dispose());
        disposeGeometryCache();
    }
}

// ---------------------------------------------------------------------------
// The lantern you are making: stands on the pier, unlit, and updates live as
// you change its style. Drawn as a 1-instance mesh with the same shader.
// ---------------------------------------------------------------------------
function nameTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    return { canvas, tex };
}

export class HeroLantern {
    constructor(shared, radialSegments) {
        this.shared = shared;
        this.radialSegments = radialSegments;
        this.group = new THREE.Group();
        this.group.visible = false;
        this.shape = null;
        this.mesh = null;
        this.flameMesh = null;
        this.lit = 0;
        this.yaw = 0;
        this.scale = 0.8;
        this.swell = 0;
        this.name = '';
        this.style = normalizeStyle(null);
        const { canvas, tex } = nameTexture();
        this.nameCanvas = canvas;
        this.nameTex = tex;
    }

    build(shape) {
        if (this.mesh) {
            this.group.remove(this.mesh, this.flameMesh);
            this.mesh.geometry.dispose();
            this.flameMesh.geometry.dispose();
            this.mesh.material.dispose();
            this.flameMesh.material.dispose();
        }
        const shellGeo = getShapeGeometry(shape, this.radialSegments).clone();
        const flameGeo = getFlameGeometry().clone();
        this.tint = new THREE.InstancedBufferAttribute(new Float32Array(3), 3);
        this.flameAttr = new THREE.InstancedBufferAttribute(new Float32Array(3), 3);
        this.seed = new THREE.InstancedBufferAttribute(new Float32Array([0.37, 1.5, 0]), 3);
        shellGeo.setAttribute('aTint', this.tint);
        shellGeo.setAttribute('aFlame', this.flameAttr);
        shellGeo.setAttribute('aSeed', this.seed);
        flameGeo.setAttribute('aFlame', this.flameAttr);
        flameGeo.setAttribute('aSeed', this.seed);
        const { shell, flame, uniforms } = createLanternMaterials(shape, this.shared, { hero: true });
        this.uniforms = uniforms;
        uniforms.uNameMap.value = this.nameTex;
        uniforms.uAmbient.value.setRGB(0.16, 0.11, 0.08);
        this.mesh = new THREE.InstancedMesh(shellGeo, shell, 1);
        this.flameMesh = new THREE.InstancedMesh(flameGeo, flame, 1);
        this.flameMesh.instanceMatrix = this.mesh.instanceMatrix;
        this.mesh.frustumCulled = this.flameMesh.frustumCulled = false;
        this.group.add(this.mesh, this.flameMesh);
        this.shape = shape;
    }

    setStyle(style, name) {
        const s = normalizeStyle(style);
        if (s.shape !== this.shape) this.build(s.shape);
        this.style = s;
        const a = styleAttributes(s);
        this.tint.setXYZ(0, ...a.tint);
        this.flameAttr.setXYZ(0, ...a.flame);
        this.seed.setZ(0, a.pattern);
        this.tint.needsUpdate = this.flameAttr.needsUpdate = this.seed.needsUpdate = true;
        this.setName(name);
        this.applyUniforms();
    }

    setName(name) {
        name = (name || '').trim().slice(0, 24);
        if (name === this.name && this.uniforms.uHasName.value === (name ? 1 : 0)) return;
        this.name = name;
        const ctx = this.nameCanvas.getContext('2d');
        ctx.clearRect(0, 0, 512, 256);
        if (name) {
            let size = 120;
            ctx.font = `${size}px 'Segoe Script', 'Brush Script MT', 'Lucida Handwriting', cursive`;
            while (ctx.measureText(name).width > 470 && size > 40) {
                size -= 6;
                ctx.font = `${size}px 'Segoe Script', 'Brush Script MT', 'Lucida Handwriting', cursive`;
            }
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = 'rgba(0,0,0,0.9)';
            ctx.fillText(name, 256, 128);
        }
        this.nameTex.needsUpdate = true;
        this.applyUniforms();
    }

    applyUniforms() {
        if (!this.uniforms) return;
        this.uniforms.uHasName.value = this.name ? 1 : 0;
        this.uniforms.uLit.value = this.lit;
    }

    /** Write the instance transform (local to group). */
    update(time) {
        if (!this.mesh) return;
        const sway = 0.02 * Math.sin(time * 0.9);
        _e.set(sway, this.yaw, 0.015 * Math.cos(time * 0.7));
        _q.setFromEuler(_e);
        const s = this.scale * (1 + 0.04 * this.swell);
        _s.set(s, s, s);
        _m.compose(_p.set(0, 0, 0), _q, _s);
        this.mesh.setMatrixAt(0, _m);
        this.mesh.instanceMatrix.needsUpdate = true;
        this.uniforms.uLit.value = this.lit;
    }

    get heightWorld() {
        return LANTERN_HEIGHT * this.scale;
    }

    get flameY() {
        return (SHAPE_DEFS[this.shape] || SHAPE_DEFS.classic).flameY * this.scale;
    }

    dispose() {
        if (this.mesh) {
            this.mesh.geometry.dispose();
            this.flameMesh.geometry.dispose();
            this.mesh.material.dispose();
            this.flameMesh.material.dispose();
        }
        this.nameTex.dispose();
    }
}

export { LANTERN_HEIGHT };
