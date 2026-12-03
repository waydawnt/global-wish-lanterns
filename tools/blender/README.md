# Blender asset scripts

These scripts generate the 3D assets used by the lake scene. They run inside
Blender 5.2 through the official Blender MCP add-on (port 9876).

| Script | Output |
|---|---|
| `wood_textures.py` | `frontend/public/textures/wood_{albedo,normal,rough}.jpg` (tileable, procedural) |
| `structures.py` | `frontend/public/models/lake_structures.glb` (pier, bridge, lanterns, rowboat; Draco) |

Run with the add-on connected in Blender:

```bash
python tools/blender/blender_client.py exec tools/blender/wood_textures.py
python tools/blender/blender_client.py exec tools/blender/structures.py
```

`structures.py` clears the open Blender scene first, so run it in an empty file.
Materials are named placeholders (`Wood`, `Iron`, `LanternGlass`, `BoatPaint`, `Rope`);
the web app replaces them by name. Empties named `Light_*` mark lantern positions.
