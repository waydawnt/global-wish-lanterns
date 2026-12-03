# Builds the lake structures (Blender Z-up; glTF export converts to Y-up):
#   - Pier the viewer stands on (viewer eye at Blender (0, 0, 2.0)), lake toward +Y
#   - Long wooden trestle bridge with an arched centre across the lake at y = 62
#   - Hanging iron lanterns (glass marked emissive) + light anchors (empties)
#   - A moored rowboat
# Materials are named placeholders; the web app assigns real materials by name.
import bpy, bmesh, math, random
from mathutils import Vector, Matrix, Euler

random.seed(42)

# Optional set pieces (off: the lanterns should be the only focus).
BUILD_BRIDGE = False
BUILD_BOAT = False
OUT = r"E:\Github\global-wish-lanterns\frontend\public\models\lake_structures.glb"

# ---------------------------------------------------------------- reset scene
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
for m in list(bpy.data.meshes):
    bpy.data.meshes.remove(m)
for m in list(bpy.data.materials):
    bpy.data.materials.remove(m)

def material(name, color, emissive=None, metallic=0.0, rough=0.8):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metallic
    b.inputs['Roughness'].default_value = rough
    if emissive:
        b.inputs['Emission Color'].default_value = (*emissive, 1)
        b.inputs['Emission Strength'].default_value = 6.0
    return m

MAT = {
    'Wood': material('Wood', (0.35, 0.28, 0.21)),
    'Iron': material('Iron', (0.06, 0.055, 0.05), metallic=0.85, rough=0.55),
    'LanternGlass': material('LanternGlass', (1.0, 0.7, 0.4), emissive=(1.0, 0.55, 0.2)),
    'BoatPaint': material('BoatPaint', (0.16, 0.30, 0.32), rough=0.75),
    'Rope': material('Rope', (0.45, 0.38, 0.28), rough=0.95),
}
MAT_INDEX = {name: i for i, name in enumerate(MAT)}

# ------------------------------------------------------------ mesh builder
class Builder:
    """Accumulates parts into one bmesh with per-part UVs, tint and material."""
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')
        self.col = self.bm.loops.layers.color.new('Col')

    def _finish_part(self, geom_verts, mat, grain_axis, tint, uv_offset):
        faces = {f for v in geom_verts for f in v.link_faces}
        mi = MAT_INDEX[mat]
        for f in faces:
            f.material_index = mi
            f.smooth = False
            n = f.normal
            na = max(range(3), key=lambda i: abs(n[i]))
            # u runs along the wood grain; v uses the remaining in-plane axis.
            ga = grain_axis if grain_axis != na else (na + 1) % 3
            oa = 3 - na - ga
            for loop in f.loops:
                co = loop.vert.co
                loop[self.uv].uv = (co[ga] / 2.0 + uv_offset[0], co[oa] / 0.5 + uv_offset[1])
                loop[self.col] = (*tint, 1.0)

    def box(self, center, size, rot=(0, 0, 0), mat='Wood', grain=0, bevel=0.01, tint=None):
        res = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = res['verts']
        m = Matrix.Translation(Vector(center)) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1))
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        if bevel > 0:
            edges = list({e for v in verts for e in v.link_edges})
            out = bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=1, profile=0.5, affect='EDGES')
            verts = [v for v in verts if v.is_valid] + list(out.get('verts', []))
        # grain axis expressed in world space after rotation
        g = Euler(rot).to_matrix() @ Vector([1 if i == grain else 0 for i in range(3)])
        world_grain = max(range(3), key=lambda i: abs(g[i]))
        self._finish_part(verts, mat, world_grain, tint or self.wood_tint(), (random.random(), random.random()))
        return verts

    def cylinder(self, p0, p1, radius, segments=10, mat='Wood', tint=None, cap=True):
        p0, p1 = Vector(p0), Vector(p1)
        d = p1 - p0
        length = d.length
        res = bmesh.ops.create_cone(self.bm, cap_ends=cap, cap_tris=False, segments=segments,
                                    radius1=radius, radius2=radius * random.uniform(0.9, 1.0), depth=length)
        verts = res['verts']
        rot = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        m = Matrix.Translation((p0 + p1) / 2) @ rot
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        axis = max(range(3), key=lambda i: abs(d[i]))
        self._finish_part(verts, mat, axis, tint or self.wood_tint(), (random.random(), random.random()))
        return verts

    @staticmethod
    def wood_tint():
        k = random.uniform(0.72, 1.08)
        warm = random.uniform(-0.04, 0.04)
        return (min(1, k + warm), k, max(0, k - warm))

    def to_object(self, collection):
        me = bpy.data.meshes.new(self.name)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        for name in MAT:
            me.materials.append(MAT[name])
        obj = bpy.data.objects.new(self.name, me)
        collection.objects.link(obj)
        return obj

coll = bpy.context.scene.collection

def anchor(name, loc):
    e = bpy.data.objects.new(name, None)
    e.location = loc
    coll.objects.link(e)

def hanging_lantern(b, glass_b, top, size=0.24, chain=0.35):
    """Iron frame lantern hanging below `top`."""
    x, y, z = top
    b.cylinder((x, y, z), (x, y, z - chain), 0.008, 6, mat='Iron', tint=(1, 1, 1))
    zc = z - chain - size * 0.75
    h = size * 1.3
    # cap and base
    b.box((x, y, zc + h / 2 + 0.02), (size * 1.25, size * 1.25, 0.04), mat='Iron', bevel=0.01, tint=(1, 1, 1))
    b.box((x, y, zc + h / 2 + 0.07), (size * 0.6, size * 0.6, 0.06), mat='Iron', bevel=0.01, tint=(1, 1, 1))
    b.box((x, y, zc - h / 2 - 0.02), (size * 1.1, size * 1.1, 0.04), mat='Iron', bevel=0.01, tint=(1, 1, 1))
    # corner bars
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.box((x + sx * size / 2, y + sy * size / 2, zc), (0.018, 0.018, h), mat='Iron', bevel=0, tint=(1, 1, 1))
    # glowing glass panes
    glass_b.box((x, y, zc), (size * 0.92, size * 0.92, h * 0.95), mat='LanternGlass', bevel=0, tint=(1, 1, 1))
    return (x, y, zc)

# ===================================================================== PIER
pier = Builder('Pier')
glass = Builder('LanternGlass')
DECK_Z = 0.42
Y0, Y1 = -26.0, 3.6
PIER_W = 2.6

# deck planks across X, running from the shore to the end
y = Y0
while y < Y1:
    w = random.uniform(0.17, 0.22)
    cx = random.uniform(-0.03, 0.03)
    length = PIER_W + random.uniform(-0.06, 0.08)
    z = DECK_Z - 0.0225 + random.uniform(-0.006, 0.006)
    pier.box((cx, y + w / 2, z), (length, w, 0.045),
             rot=(random.uniform(-0.01, 0.01), random.uniform(-0.012, 0.012), random.uniform(-0.012, 0.012)),
             grain=0, bevel=0.008)
    y += w + random.uniform(0.012, 0.02)

# stringers
for sx in (-0.95, 0.0, 0.95):
    pier.box((sx, (Y0 + Y1) / 2, DECK_Z - 0.045 - 0.08), (0.1, Y1 - Y0, 0.16), grain=1, bevel=0.01)

# posts + caps + braces
py = Y0 + 1.0
posts = []
while py <= Y1 - 0.15:
    posts.append(py)
    py += 2.4
if posts[-1] < Y1 - 0.5:
    posts.append(Y1 - 0.2)
for i, py in enumerate(posts):
    for sx in (-1, 1):
        x = sx * (PIER_W / 2 + 0.05)
        top = DECK_Z + 0.05 if i < len(posts) - 1 else DECK_Z + 2.35
        pier.cylinder((x, py, -2.2), (x + random.uniform(-0.02, 0.02), py + random.uniform(-0.02, 0.02), top),
                      random.uniform(0.11, 0.135), 12)
    pier.box((0, py, DECK_Z - 0.045 - 0.16 - 0.07), (PIER_W + 0.4, 0.14, 0.14), grain=0, bevel=0.012)
    if i % 2 == 0 and i < len(posts) - 1:
        # X-bracing under the deck, above the water line
        a = math.atan2(0.55, PIER_W)
        pier.box((0, py, -0.05), (PIER_W * 1.08, 0.05, 0.12), rot=(0, a, 0), grain=0, bevel=0.006)
        pier.box((0, py, -0.05), (PIER_W * 1.08, 0.05, 0.12), rot=(0, -a, 0), grain=0, bevel=0.006)

# end lantern posts: arms + hanging lanterns
end_y = posts[-1]
for sx in (-1, 1):
    x = sx * (PIER_W / 2 + 0.05)
    arm_end = x + sx * 0.75
    pier.box(((x + arm_end) / 2, end_y, DECK_Z + 2.2), (abs(arm_end - x) + 0.15, 0.09, 0.11), grain=0, bevel=0.01)
    # diagonal support
    pier.box((x + sx * 0.3, end_y, DECK_Z + 1.95), (0.55, 0.06, 0.07), rot=(0, -sx * 0.75, 0), grain=0, bevel=0.006)
    c = hanging_lantern(pier, glass, (arm_end, end_y, DECK_Z + 2.15), size=0.26, chain=0.18)
    anchor('Light_Pier_' + ('L' if sx < 0 else 'R'), c)

# rope between the last few posts (gentle sag), each side
for sx in (-1, 1):
    x = sx * (PIER_W / 2 + 0.05)
    for a, b2 in zip(posts[-4:-1], posts[-3:]):
        n = 8
        pts = []
        for k in range(n + 1):
            t = k / n
            yy = a + (b2 - a) * t
            zz = DECK_Z + 0.85 - math.sin(math.pi * t) * 0.18
            pts.append((x, yy, zz))
        for p0, p1 in zip(pts[:-1], pts[1:]):
            pier.cylinder(p0, p1, 0.018, 6, mat='Rope', tint=(1, 1, 1), cap=False)
    for py in posts[-4:-1]:
        pier.cylinder((x, py, DECK_Z), (x, py, DECK_Z + 0.95), 0.07, 10)

pier_obj = pier.to_object(coll)

# =================================================================== BRIDGE
if BUILD_BRIDGE:
    bridge = Builder('Bridge')
    BY = 62.0
    BX0, BX1 = -92.0, 92.0
    BW = 2.3

    def deck_z(x):
        return 1.25 + 2.6 * math.exp(-(x / 26.0) ** 2)

    def deck_slope(x):
        return 2.6 * math.exp(-(x / 26.0) ** 2) * (-2 * x / 26.0 ** 2)

    # planks across Y
    x = BX0
    while x < BX1:
        w = random.uniform(0.24, 0.3)
        xc = x + w / 2
        ang = math.atan(deck_slope(xc))
        bridge.box((xc, BY + random.uniform(-0.03, 0.03), deck_z(xc) - 0.025 + random.uniform(-0.005, 0.005)),
                   (w, BW + random.uniform(-0.05, 0.06), 0.05),
                   rot=(random.uniform(-0.01, 0.01), -ang, random.uniform(-0.01, 0.01)), grain=1, bevel=0.008)
        x += w + random.uniform(0.012, 0.02)

    # stringers, in 2 m segments following the arch
    seg = 2.0
    x = BX0
    while x < BX1:
        x2 = min(x + seg, BX1)
        for sy in (-0.85, 0.85):
            p0 = Vector((x, BY + sy, deck_z(x) - 0.13))
            p1 = Vector((x2, BY + sy, deck_z(x2) - 0.13))
            mid = (p0 + p1) / 2
            ang = math.atan2(p1.z - p0.z, p1.x - p0.x)
            bridge.box(mid, ((p1 - p0).length + 0.02, 0.11, 0.17), rot=(0, -ang, 0), grain=0, bevel=0.01)
        x = x2

    # pile bents
    x = BX0 + 2.0
    while x < BX1 - 1.0:
        zt = deck_z(x) - 0.22
        for sy in (-1.15, 1.15):
            bridge.cylinder((x, BY + sy, -2.4), (x + random.uniform(-0.03, 0.03), BY + sy, zt), random.uniform(0.12, 0.15), 12)
        bridge.box((x, BY, zt + 0.02), (0.16, BW + 0.6, 0.16), grain=1, bevel=0.012)
        a = math.atan2(max(zt - 0.4, 0.3), 2.3)
        bridge.box((x, BY, (zt + 0.2) / 2), (0.05, math.hypot(2.3, zt - 0.2), 0.11), rot=(a, 0, 0), grain=1, bevel=0.006)
        x += 4.5

    # railings: posts every 2.25 m, top + mid rails, lanterns on taller posts
    x = BX0 + 0.3
    rail_posts = []
    while x <= BX1 - 0.2:
        rail_posts.append(x)
        x += 2.25
    lantern_every = 6
    for i, rx in enumerate(rail_posts):
        for sy in (-1, 1):
            yy = BY + sy * (BW / 2 - 0.05)
            z0 = deck_z(rx)
            tall = (i % lantern_every == 3) and ((i // lantern_every) % 2 == (0 if sy < 0 else 1))
            top = z0 + (1.85 if tall else 1.02)
            bridge.box((rx, yy, (z0 + top) / 2), (0.1, 0.1, top - z0), grain=2, bevel=0.012)
            if tall:
                ax = sy * 0.45
                bridge.box((rx, yy + ax / 2, top - 0.08), (0.07, abs(ax) + 0.1, 0.08), grain=1, bevel=0.006)
                c = hanging_lantern(bridge, glass, (rx, yy + ax, top - 0.12), size=0.2, chain=0.12)
                anchor('Light_Bridge_%02d' % len([o for o in coll.objects if o.name.startswith('Light_Bridge')]), c)
    for a, b2 in zip(rail_posts[:-1], rail_posts[1:]):
        for sy in (-1, 1):
            yy = BY + sy * (BW / 2 - 0.05)
            for h, thick in ((1.0, 0.09), (0.55, 0.06)):
                p0 = Vector((a, yy, deck_z(a) + h))
                p1 = Vector((b2, yy, deck_z(b2) + h))
                ang = math.atan2(p1.z - p0.z, p1.x - p0.x)
                bridge.box((p0 + p1) / 2, ((p1 - p0).length + 0.04, 0.07, thick), rot=(0, -ang, 0), grain=0, bevel=0.01)

    bridge_obj = bridge.to_object(coll)

# ================================================================= ROWBOAT
if BUILD_BOAT:
    boat = Builder('Rowboat')
    bm = boat.bm
    L, N, M = 3.6, 22, 12
    rows = []
    for i in range(N + 1):
        t = i / N
        half = 0.68 * math.sin(math.pi * max(min(t, 0.999), 0.001)) ** 0.55
        depth = 0.42 * math.sin(math.pi * t) ** 0.35 + 0.02
        lift = 0.2 * (2 * t - 1) ** 4 + 0.06 * (2 * t - 1) ** 2
        ring = []
        for j in range(M + 1):
            th = -math.pi / 2 + math.pi * j / M
            xx = half * math.sin(th)
            zz = -depth * math.cos(th) ** 1.6 + lift + 0.32
            ring.append(bm.verts.new((xx, (t - 0.5) * L, zz)))
        rows.append(ring)
    faces = []
    for i in range(N):
        for j in range(M):
            faces.append(bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j])))
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    ext = bmesh.ops.solidify(bm, geom=faces, thickness=0.035)
    hull_verts = list({v for f in faces for v in f.verts} | {v for g in ext['geom'] if isinstance(g, bmesh.types.BMVert) for v in [g]})
    boat._finish_part(hull_verts, 'BoatPaint', 1, (1, 1, 1), (0, 0))
    # gunwale rails and seats
    for sx in (-1, 1):
        pts = [(sx * 0.68 * math.sin(math.pi * max(min(i / N, .999), .001)) ** 0.55,
                (i / N - 0.5) * L,
                0.2 * (2 * i / N - 1) ** 4 + 0.06 * (2 * i / N - 1) ** 2 + 0.34) for i in range(N + 1)]
        for p0, p1 in zip(pts[2:-3], pts[3:-2]):
            boat.cylinder(p0, p1, 0.03, 6)
    for sy, w in ((-0.7, 1.05), (0.35, 1.2)):
        boat.box((0, sy, 0.22), (w, 0.26, 0.04), grain=0, bevel=0.006)
    boat_obj = boat.to_object(coll)
    # moored beside the pier, slightly turned, floating
    boat_obj.location = (PIER_W / 2 + 1.05, -5.5, -0.06)
    boat_obj.rotation_euler = (0.0, 0.02, 0.12)
    anchor('Boat_Origin', boat_obj.location)

glass_obj = glass.to_object(coll)

# ------------------------------------------------------------------ export
import os
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format='GLB',
    export_yup=True,
    export_apply=True,
    export_texcoords=True,
    export_normals=True,
    export_materials='EXPORT',
    export_vertex_color='ACTIVE',
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
    export_draco_position_quantization=14,
    export_draco_normal_quantization=10,
    export_draco_texcoord_quantization=12,
    export_draco_color_quantization=8,
    export_lights=False,
    export_extras=False,
)
stats = {o.name: len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'}
result = {'exported': OUT, 'faces': stats, 'anchors': sorted(o.name for o in bpy.data.objects if o.type == 'EMPTY'),
          'size_kb': round(os.path.getsize(OUT) / 1024)}
