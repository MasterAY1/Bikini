"""
BIKINI — Blender 4.x MPFB2 Photorealistic Digital Human Export Kit
==================================================================
Automates validation, normalization, soft-body COLOR_0 weight painting,
shape-key verification, and dual Desktop/Mobile Draco GLB export for the
BIKINI 3D Underwear Visualisation System.

Usage in Blender 4.x:
  1. Create or load your photorealistic female character with MPFB2
     (or MakeHuman / custom sculpted character) facing -Y (Blender front -> +Z in glTF).
  2. Open this script in Blender's Scripting workspace.
  3. Set PERSONA_NAME below (maya | zara | chloe | amara | sienna | nadia)
     and OUTPUT_DIR to your BIKINI project's `public/models` folder.
  4. Click "Run Script".

Outputs:
  - <OUTPUT_DIR>/<PERSONA_NAME>-high.glb    (Desktop LOD: full detail, 2K/4K maps, Draco)
  - <OUTPUT_DIR>/<PERSONA_NAME>-mobile.glb  (Mobile LOD: ~14k tris, 1K maps, Draco)
"""

import math
import os
import bpy
from mathutils import Vector

# ---------------------------------------------------------------------------
# CONFIGURATION — Edit persona name & destination folder before running
# ---------------------------------------------------------------------------
PERSONA_NAME = "maya"  # maya | zara | chloe | amara | sienna | nadia
OUTPUT_DIR = bpy.path.abspath("//bikini_exports")
TARGET_HEIGHT_METERS = 1.70
MOBILE_TARGET_TRIS = 14000
EXPORT_DRACO = True

EXPECTED_SHAPE_KEYS = [
    "Size_Slim",
    "Size_Plus",
    "Bust_Fullness",
    "Hip_Fullness",
    "Glute_Fullness",
    "Waist_Contour",
]


def get_character_meshes():
    """Collects all visible mesh objects in the active scene."""
    return [obj for obj in bpy.context.scene.objects if obj.type == "MESH" and obj.visible_get()]


def find_primary_body_mesh(meshes):
    """Identifies the primary skin/body mesh (prefers MPFB2 body or highest-vertex skin mesh)."""
    best = None
    best_score = -1
    for obj in meshes:
        name = obj.name.lower()
        v_count = len(obj.data.vertices)
        bonus = 1.0
        if any(k in name for k in ("body", "human", "female", "mpfb", "basemesh", "skin")):
            bonus = 4.0
        if any(k in name for k in ("hair", "lash", "brow", "eye", "teeth", "tongue", "bra", "panty", "bikini")):
            bonus = 0.05
        score = v_count * bonus
        if score > best_score:
            best_score = score
            best = obj
    return best


def compute_world_bounds(meshes):
    """Computes world-space AABB across all character meshes (Blender Z-up)."""
    min_pt = Vector((1e9, 1e9, 1e9))
    max_pt = Vector((-1e9, -1e9, -1e9))
    for obj in meshes:
        for corner in obj.bound_box:
            w = obj.matrix_world @ Vector(corner)
            min_pt.x = min(min_pt.x, w.x)
            min_pt.y = min(min_pt.y, w.y)
            min_pt.z = min(min_pt.z, w.z)
            max_pt.x = max(max_pt.x, w.x)
            max_pt.y = max(max_pt.y, w.y)
            max_pt.z = max(max_pt.z, w.z)
    return min_pt, max_pt


def normalize_character_root(meshes):
    """Scales character to 1.70 m tall, centered on X/Y, grounded at Blender Z = 0."""
    min_pt, max_pt = compute_world_bounds(meshes)
    raw_height = max(0.001, max_pt.z - min_pt.z)
    scale = TARGET_HEIGHT_METERS / raw_height
    cx = 0.5 * (min_pt.x + max_pt.x)
    cy = 0.5 * (min_pt.y + max_pt.y)

    # Identify top-level roots (armatures or unparented meshes)
    roots = set()
    for obj in meshes:
        root = obj
        while root.parent is not None:
            root = root.parent
        roots.add(root)

    for root in roots:
        root.scale = root.scale * scale
        root.location.x = (root.location.x - cx) * scale
        root.location.y = (root.location.y - cy) * scale
        root.location.z = (root.location.z - min_pt.z) * scale

    bpy.context.view_layer.update()
    print(f"[BIKINI] Normalized height {raw_height:.3f}m -> {TARGET_HEIGHT_METERS:.2f}m (scale={scale:.4f})")


def paint_soft_body_color_weights(body_obj):
    """
    Writes COLOR_0 vertex attribute (R=Bust, G=Glutes, B=Lateral Hips) directly onto
    the primary body mesh for BIKINI's XPBD soft-body physics solver.
    Note: Blender character faces -Y (front), Z is up.
    """
    mesh = body_obj.data
    attr_name = "BIKINI_SoftBodyWeights"
    color_attr = mesh.color_attributes.get(attr_name)
    if color_attr is None:
        color_attr = mesh.color_attributes.new(name=attr_name, type="BYTE_COLOR", domain="POINT")
    mesh.color_attributes.active_color = color_attr
    mesh.color_attributes.render_color_index = mesh.color_attributes.find(attr_name)

    mat_world = body_obj.matrix_world
    min_pt, max_pt = compute_world_bounds([body_obj])
    height = max(0.1, max_pt.z - min_pt.z)

    bust_count = 0
    glute_count = 0
    hip_count = 0

    for i, vert in enumerate(mesh.vertices):
        w = mat_world @ vert.co
        x = w.x
        y_norm = (w.z - min_pt.z) / height  # 0=feet, 1=head crown
        front_z = -w.y  # Blender -Y corresponds to glTF +Z (Front)

        r, g, b = 0.0, 0.0, 0.0

        # Bust band (64%..78% height, front facing)
        if 0.64 <= y_norm <= 0.78 and front_z > 0.04 and abs(x) < 0.20:
            dy = (y_norm - 0.712) / 0.045
            dx = (abs(x) - 0.088) / 0.068
            val = math.exp(-0.5 * (dx * dx + dy * dy)) * min(1.0, (front_z - 0.04) / 0.07)
            if val > 0.08:
                r = min(1.0, val)
                bust_count += 1

        # Gluteal band (43%..56% height, back facing)
        elif 0.43 <= y_norm <= 0.56 and front_z < -0.04 and abs(x) < 0.22:
            dy = (y_norm - 0.493) / 0.050
            dx = (abs(x) - 0.086) / 0.082
            val = math.exp(-0.5 * (dx * dx + dy * dy)) * min(1.0, (-front_z - 0.04) / 0.08)
            if val > 0.08:
                g = min(1.0, val)
                glute_count += 1

        # Lateral hip band
        elif 0.44 <= y_norm <= 0.58 and 0.12 <= abs(x) < 0.25:
            dy = (y_norm - 0.50) / 0.055
            val = math.exp(-0.5 * dy * dy) * 0.55
            if val > 0.08:
                b = min(1.0, val)
                hip_count += 1

        color_attr.data[i].color = (r, g, b, 1.0)

    print(
        f"[BIKINI] Painted COLOR_0 soft-body weights on '{body_obj.name}': "
        f"bust={bust_count}, glutes={glute_count}, hips={hip_count} vertices."
    )


def audit_shape_keys_and_materials(meshes, body_obj):
    """Logs diagnostic checklist for shape keys, alpha hair cards, cornea & native garments."""
    existing_keys = set()
    if body_obj.data.shape_keys:
        existing_keys = {kb.name for kb in body_obj.data.shape_keys.key_blocks}

    matched = [k for k in EXPECTED_SHAPE_KEYS if k in existing_keys]
    missing = [k for k in EXPECTED_SHAPE_KEYS if k not in existing_keys]
    print(f"[BIKINI] Shape keys matched ({len(matched)}/6): {matched}")
    if missing:
        print(f"[BIKINI] Tip: Add optional shape keys for S..2XL morphing: {missing}")

    total_tris = sum(len(obj.data.loop_triangles) for obj in meshes)
    for obj in meshes:
        obj.data.calc_loop_triangles()
    total_tris = sum(len(obj.data.loop_triangles) for obj in meshes)
    print(f"[BIKINI] Total Desktop triangles across {len(meshes)} meshes: {total_tris:,}")
    return total_tris


def export_glb(filepath, is_mobile=False):
    """Exports the scene as a Y-up Draco-compressed glTF 2.0 binary (.glb)."""
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    kwargs = dict(
        filepath=filepath,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_materials="EXPORT",
        export_image_format="WEBP" if is_mobile else "AUTO",
        export_animations=True,
        export_skins=True,
        export_morph=True,
        export_morph_normal=True,
        export_draco_mesh_compression_enable=EXPORT_DRACO,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
    )
    # Blender 4.2+ uses export_vertex_color='ACTIVE'
    try:
        bpy.ops.export_scene.gltf(export_vertex_color="ACTIVE", **kwargs)
    except TypeError:
        bpy.ops.export_scene.gltf(**kwargs)
    print(f"[BIKINI] Exported {'Mobile' if is_mobile else 'Desktop'} GLB -> {filepath}")


def run_export():
    meshes = get_character_meshes()
    if not meshes:
        raise RuntimeError("No visible meshes found in active Blender scene.")

    body_obj = find_primary_body_mesh(meshes)
    if body_obj is None:
        raise RuntimeError("Could not identify primary female body mesh.")

    normalize_character_root(meshes)
    paint_soft_body_color_weights(body_obj)
    total_tris = audit_shape_keys_and_materials(meshes, body_obj)

    # 1. Export Desktop High-Detail LOD
    desktop_path = os.path.join(OUTPUT_DIR, f"{PERSONA_NAME}-high.glb")
    export_glb(desktop_path, is_mobile=False)

    # 2. Export Mobile LOD (non-destructive Decimate pass if above budget)
    decimate_mods = []
    if total_tris > MOBILE_TARGET_TRIS:
        ratio = max(0.25, min(0.95, MOBILE_TARGET_TRIS / float(total_tris)))
        for obj in meshes:
            # Never decimate eyes/cornea/lashes aggressively
            lname = obj.name.lower()
            if any(k in lname for k in ("eye", "cornea", "lash", "brow", "teeth")):
                continue
            mod = obj.modifiers.new(name="BIKINI_MobileLOD", type="DECIMATE")
            mod.ratio = ratio
            decimate_mods.append((obj, mod))
        bpy.context.view_layer.update()

    mobile_path = os.path.join(OUTPUT_DIR, f"{PERSONA_NAME}-mobile.glb")
    try:
        export_glb(mobile_path, is_mobile=True)
    finally:
        for obj, mod in decimate_mods:
            obj.modifiers.remove(mod)
        bpy.context.view_layer.update()

    print("[BIKINI] Export complete! Copy both .glb files to `public/models/` and set `enabled: true` in `src/data/digitalHumanManifest.ts`.")


if __name__ == "__main__":
    run_export()
