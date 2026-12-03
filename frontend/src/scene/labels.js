import * as THREE from 'three';
import { LANTERN_HEIGHT } from './lanterns.js';

// A small pool of name labels that follow only the nearest lanterns. The old
// approach (two canvas textures per lantern) cost hundreds of MB of GPU memory.

const W = 512;
const H = 96;

function makeLabel() {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const material = new THREE.SpriteMaterial({
        map: texture, transparent: true, depthWrite: false, fog: true, opacity: 0,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(3.2, 3.2 * H / W, 1);
    sprite.visible = false;
    sprite.renderOrder = 2;
    return { sprite, canvas, texture, material, item: null, opacity: 0 };
}

function draw(label, text) {
    const ctx = label.canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    ctx.font = 'italic 44px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = 'rgba(255, 214, 160, 0.95)';
    const t = text.length > 22 ? text.slice(0, 21) + '…' : text;
    ctx.fillText(t, W / 2, H / 2);
    label.texture.needsUpdate = true;
}

export class LabelPool {
    constructor(size) {
        this.labels = Array.from({ length: size }, makeLabel);
        this.group = new THREE.Group();
        this.labels.forEach(l => this.group.add(l.sprite));
        this.timer = 0;
        this.maxDist = 45;
        // Labels should not appear in the water reflection.
        this.group.layers.set(1);
        this.labels.forEach(l => l.sprite.layers.set(1));
    }

    update(dt, lanterns, camera) {
        this.timer -= dt;
        if (this.timer <= 0) {
            this.timer = 0.4;
            const wanted = new Set(lanterns.nearest(camera.position, this.labels.length, this.maxDist));
            // Free labels whose lantern is no longer wanted.
            for (const l of this.labels) {
                if (l.item && !wanted.has(l.item)) l.item = null;
                else if (l.item) wanted.delete(l.item);
            }
            // Assign the rest.
            for (const item of wanted) {
                const free = this.labels.find(l => !l.item && l.opacity < 0.02);
                if (!free) break;
                free.item = item;
                draw(free, item.wish.author || 'Anonymous');
            }
        }

        for (const l of this.labels) {
            const target = l.item ? 1 : 0;
            l.opacity += (target - l.opacity) * Math.min(1, dt * 3);
            if (l.item) {
                const it = l.item;
                l.sprite.position.copy(it.pos);
                l.sprite.position.y += LANTERN_HEIGHT * it.scale + 0.55;
                const d = camera.position.distanceTo(it.pos);
                l.fade = 1 - THREE.MathUtils.smoothstep(d, this.maxDist * 0.6, this.maxDist);
            }
            l.material.opacity = l.opacity * (l.fade ?? 1);
            l.sprite.visible = l.material.opacity > 0.01;
        }
    }

    dispose() {
        this.labels.forEach(l => { l.texture.dispose(); l.material.dispose(); });
    }
}
