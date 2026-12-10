# Generates tileable weathered-wood textures (albedo, normal, roughness).
# Texture spans 2 m along the grain (u) x 0.5 m across (v).
import bpy, numpy as np, os

OUT = r"E:\Github\global-wish-lanterns\frontend\public\textures"
os.makedirs(OUT, exist_ok=True)
W, H = 1024, 512
rng = np.random.default_rng(7)

def pnoise(gx, gy, seed):
    """Periodic value noise on a gx x gy lattice, sampled at W x H."""
    r = np.random.default_rng(seed).random((gy, gx))
    xs = np.arange(W) / W * gx
    ys = np.arange(H) / H * gy
    x0 = np.floor(xs).astype(int); fx = xs - x0; x1 = (x0 + 1) % gx
    y0 = np.floor(ys).astype(int); fy = ys - y0; y1 = (y0 + 1) % gy
    sx = fx * fx * (3 - 2 * fx); sy = fy * fy * (3 - 2 * fy)
    a = r[np.ix_(y0, x0)]; b = r[np.ix_(y0, x1)]
    c = r[np.ix_(y1, x0)]; d = r[np.ix_(y1, x1)]
    top = a + (b - a) * sx[None, :]
    bot = c + (d - c) * sx[None, :]
    return top + (bot - top) * sy[:, None]

def fbm(gx, gy, octaves, seed):
    v = np.zeros((H, W)); amp = 0.5; tot = 0
    for o in range(octaves):
        v += amp * pnoise(gx * 2 ** o, gy * 2 ** o, seed + o * 17)
        tot += amp; amp *= 0.5
    return v / tot

u = np.arange(W)[None, :] / W   # along grain
v = np.arange(H)[:, None] / H   # across grain

# Growth rings: stripes along the grain, warped by noise.
warp = fbm(2, 4, 4, 1)
rings = np.sin(2 * np.pi * (v * 22 + warp * 3.2 + u * 0.0))
rings = 0.5 + 0.5 * rings
rings_sharp = rings ** 3

# Fine fibres: noise stretched along the grain.
fibres = fbm(4, 128, 3, 5)
# Weathering blotches.
weather = fbm(3, 2, 5, 9)
# Cracks: thin dark lines following the grain.
crack_field = np.abs(np.sin(2 * np.pi * (v * 6 + fbm(2, 3, 3, 13) * 1.4)))
crack_mask = fbm(6, 2, 3, 21) > 0.58
cracks = np.where(crack_mask, np.clip(1 - crack_field / 0.025, 0, 1), 0)

# Knots: a few elliptical ring patterns (periodic distance).
knots = np.zeros((H, W))
for k in range(3):
    cu, cv = rng.random(), rng.random()
    du = (u - cu + 0.5) % 1.0 - 0.5
    dv = (v - cv + 0.5) % 1.0 - 0.5
    d = np.sqrt((du * 2.0 / 0.03) ** 2 + (dv / 0.12) ** 2)
    knots += np.clip(1 - d, 0, 1) ** 1.5 * (0.6 + 0.4 * np.sin(d * 18))

light = np.array([0.44, 0.37, 0.30])
dark = np.array([0.19, 0.15, 0.115])
grey = np.array([0.40, 0.39, 0.37])
t = np.clip(0.25 + 0.5 * rings_sharp + 0.35 * (fibres - 0.5) - 0.6 * knots, 0, 1)
col = dark[None, None, :] * (1 - t[..., None]) + light[None, None, :] * t[..., None]
g = np.clip((weather - 0.45) * 1.8, 0, 1)[..., None] * 0.55
col = col * (1 - g) + grey[None, None, :] * g
col *= (1 - 0.75 * cracks)[..., None]
col *= (0.92 + 0.16 * fbm(8, 8, 2, 33))[..., None]
col = np.clip(col, 0, 1)

height = 0.35 * rings + 0.35 * fibres - 1.2 * cracks - 0.3 * knots
gxh = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5
gyh = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5
strength = 6.0
nx, ny, nz = -gxh * strength, -gyh * strength, np.ones_like(height)
ln = np.sqrt(nx * nx + ny * ny + nz * nz)
normal = np.stack([nx / ln, ny / ln, nz / ln], -1) * 0.5 + 0.5

rough = np.clip(0.70 + 0.18 * fibres + 0.12 * cracks - 0.08 * (weather - 0.5), 0, 1)

def save(name, rgb, non_color=False):
    img = bpy.data.images.get(name) or bpy.data.images.new(name, W, H, alpha=False)
    if non_color:
        img.colorspace_settings.name = 'Non-Color'
    rgba = np.concatenate([rgb, np.ones((H, W, 1))], -1).astype(np.float32)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = os.path.join(OUT, name)
    img.file_format = 'JPEG'
    bpy.context.scene.render.image_settings.quality = 90
    img.save()
    return img.filepath_raw

# Albedo is authored in sRGB-looking values; store as-is (sRGB JPEG).
paths = [
    # the site loads WebP copies of these: convert before replacing them
    save('wood_albedo.jpg', col),
    save('wood_normal.jpg', normal, True),
    save('wood_rough.jpg', np.repeat(rough[..., None], 3, -1), True),
]
result = {'saved': paths}
