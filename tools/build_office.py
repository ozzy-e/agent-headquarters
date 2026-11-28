# Builds the HQ office in Blender from panel/assets/office/layout.json, then either renders a Cycles
# preview of the panel's camera or bakes the room's lighting into a lightmap and exports it.
#
#   Blender -b -P tools/build_office.py -- preview OUT.png [WIDTH HEIGHT SAMPLES]
#   Blender -b -P tools/build_office.py -- bake [SIZE SAMPLES]
#   Blender -b -P tools/build_office.py -- facade [SIZE SAMPLES]
#
# Bake writes panel/assets/office/room.gltf (static room, UV1 = lightmap UVs), props.gltf (plants,
# lit live) and lightmap.jpg (irradiance / LIGHTMAP_SCALE, sRGB-encoded). Sources: tools/src (from
# tools/fetch_sources.sh), tools/models (CC0 models, compressed) and the panel's task chair.
# Coordinates in the layout are three.js (+y up); P() converts them to Blender (+z up).

import json
import math
import os
import subprocess
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
SRC = os.path.join(HERE, "src")
MODELS = os.path.join(HERE, "models")
CHAIR = os.path.join(REPO, "panel", "assets", "models", "task_chair.gltf")
OUT = os.path.join(REPO, "panel", "assets", "office")
LAYOUT = json.load(open(os.path.join(OUT, "layout.json")))
LIGHTMAP_SCALE = 4.0  # irradiance stored as value / scale, so bright sun patches don't clip
EXPOSURE = 0.4  # stops; the panel matches it with toneMappingExposure = 2 ** EXPOSURE

ROOM = LAYOUT["room"]


def P(x, y, z):
    return Vector((x, -z, y))


# ---------------------------------------------------------------------------------------------
# Scene

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for name in ("static", "props", "cutaway", "surround"):
        bpy.context.scene.collection.children.link(bpy.data.collections.new(name))


def collection(name):
    return bpy.data.collections[name]


def link(obj, where="static"):
    for c in obj.users_collection:
        c.objects.unlink(obj)
    collection(where).objects.link(obj)
    return obj


# ---------------------------------------------------------------------------------------------
# Materials

_images = {}


def image(path, color=True):
    if path not in _images:
        img = bpy.data.images.load(path)
        img.colorspace_settings.name = "sRGB" if color else "Non-Color"
        _images[path] = img
    return _images[path]


def material(name, tex=None, color=(0.8, 0.8, 0.8), rough=0.5, metal=0.0, normal=1.0, emit=None, tint=None):
    """A principled material; `tex` names a texture set in tools/src/textures (Diffuse, nor_gl,
    Rough). Procedural meshes carry metric UVs scaled per material by TILE."""
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    if tex:
        base = os.path.join(SRC, "textures", tex)
        diff = nodes.new("ShaderNodeTexImage")
        diff.image = image(base + "_Diffuse.jpg")
        if tint:
            mix = nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            mix.inputs["B"].default_value = (*tint, 1)
            links.new(diff.outputs["Color"], mix.inputs["A"])
            links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
        else:
            links.new(diff.outputs["Color"], bsdf.inputs["Base Color"])
        rgh = nodes.new("ShaderNodeTexImage")
        rgh.image = image(base + "_Rough.jpg", False)
        links.new(rgh.outputs["Color"], bsdf.inputs["Roughness"])
        nor = nodes.new("ShaderNodeTexImage")
        nor.image = image(base + "_nor_gl.jpg", False)
        nmap = nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal
        links.new(nor.outputs["Color"], nmap.inputs["Color"])
        links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    if emit:
        bsdf.inputs["Emission Color"].default_value = (*emit[0], 1)
        bsdf.inputs["Emission Strength"].default_value = emit[1]
    return m


TILE = {}  # material name -> metres per texture tile


def mats():
    M = {}
    M["concrete"] = material("concrete", "brushed_concrete", rough=0.32, normal=0.4, tint=(0.82, 0.82, 0.81))
    TILE["concrete"] = 3.0
    M["brick"] = material("brick", "whitewashed_brick", rough=0.9)
    TILE["brick"] = 2.0
    M["oak"] = material("oak", "white_oak_veneer", rough=0.5, normal=0.4)
    TILE["oak"] = 1.2
    M["linen"] = material("linen", "rough_linen", rough=1.0, tint=(0.62, 0.6, 0.57))
    TILE["linen"] = 0.8
    M["charcoal"] = material("charcoal", "rough_linen", rough=1.0, normal=0.6, tint=(0.2, 0.2, 0.21))
    TILE["charcoal"] = 0.5
    for name, colour in (("mustard", (0.78, 0.55, 0.12)), ("teal", (0.1, 0.42, 0.45)), ("coral", (0.85, 0.38, 0.3))):
        M[name] = material(name, "rough_linen", rough=1.0, normal=0.8, tint=colour)
        TILE[name] = 0.4
    M["ceiling"] = material("ceiling", color=(0.06, 0.06, 0.065), rough=0.9)
    M["marble"] = material("marble", "marble_01", rough=0.3)
    TILE["marble"] = 1.5
    M["white_top"] = material("white_top", color=(0.88, 0.88, 0.87), rough=0.35)
    M["lacquer"] = material("lacquer", color=(0.86, 0.855, 0.84), rough=0.35)
    M["steel"] = material("steel", color=(0.03, 0.03, 0.032), rough=0.45, metal=0.8)
    M["alu"] = material("alu", color=(0.75, 0.76, 0.78), rough=0.3, metal=1.0)
    M["stainless"] = material("stainless", color=(0.7, 0.71, 0.72), rough=0.25, metal=1.0)
    M["chrome"] = material("chrome", color=(0.9, 0.9, 0.92), rough=0.08, metal=1.0)
    M["pp_blue"] = material("pp_blue", color=(0.03, 0.12, 0.3), rough=0.6)
    M["paint_white"] = material("paint_white", color=(0.9, 0.9, 0.9), rough=0.6)
    M["net"] = material("net", color=(0.05, 0.05, 0.05), rough=0.8)
    M["plastic"] = material("plastic", color=(0.025, 0.025, 0.028), rough=0.4)
    M["keys"] = material("keys", color=(0.82, 0.82, 0.8), rough=0.45)
    M["ceramic"] = material("ceramic", color=(0.88, 0.87, 0.84), rough=0.2)
    M["paper"] = material("paper", color=(0.85, 0.84, 0.8), rough=0.9)
    M["screen"] = material("screen", color=(0.01, 0.01, 0.012), rough=0.15)
    M["red_brick"] = material("red_brick", "brick_wall_001", rough=0.9)
    TILE["red_brick"] = 2.4
    M["stone"] = material("stone", color=(0.66, 0.62, 0.56), rough=0.8)
    M["window_glass"] = material("window_glass", color=(0.03, 0.035, 0.045), rough=0.12, metal=0.3)
    M["felt"] = material("felt", color=(0.035, 0.23, 0.13), rough=0.9)
    M["booth"] = material("booth", "rough_linen", rough=0.95, tint=(0.16, 0.41, 0.37))
    TILE["booth"] = 0.6
    M["neon"] = material("pink_neon", color=(0.5, 0.02, 0.15), emit=((1.0, 0.055, 0.32), 5.0))
    return M


# ---------------------------------------------------------------------------------------------
# Geometry

def metric_uv(mesh, tile):
    """Box-project world-space UVs, `tile` metres per texture repeat."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        n = face.normal
        a = max(range(3), key=lambda i: abs(n[i]))
        u, v = [(1, 2), (0, 2), (0, 1)][a]
        for loop in face.loops:
            co = loop.vert.co
            loop[uv].uv = (co[u] / tile, co[v] / tile)
    bm.to_mesh(mesh)
    bm.free()


def finish(obj, mat, bevel, where):
    obj.data.materials.append(mat)
    metric_uv(obj.data, TILE.get(mat.name, 1.0))
    if bevel:
        mod = obj.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 3
        mod.limit_method = "ANGLE"
        mod.harden_normals = True
    for poly in obj.data.polygons:
        poly.use_smooth = bool(bevel)
    return link(obj, where)


def box(name, w, h, d, at, mat, bevel=0.004, yaw=0.0, where="static"):
    """A box `w` x `h` x `d` (three.js x, y, z) whose base centre sits at `at` (three.js)."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    m = Matrix.Translation(P(*at)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Diagonal((w, d, h, 1)) @ Matrix.Translation((0, 0, 0.5))
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return finish(obj, mat, bevel, where)


def cyl(name, r1, r2, h, at, mat, segments=32, bevel=0.002, where="static", rot=None):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=r1, radius2=r2, depth=h)
    m = Matrix.Translation(P(*at)) @ (rot or Matrix.Identity(4)) @ Matrix.Translation((0, 0, h / 2))
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return finish(obj, mat, bevel, where)


def bar(name, a, b, r, mat, where="static"):
    """A thin rod from `a` to `b` (three.js)."""
    pa, pb = P(*a), P(*b)
    d = pb - pa
    rot = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=r, radius2=r, depth=d.length)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(pa) @ rot @ Matrix.Translation((0, 0, d.length / 2)), verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return finish(obj, mat, 0, where)


def smooth(obj):
    for poly in obj.data.polygons:
        poly.use_smooth = True


_models = {}


def model(path, at, yaw=0.0, scale=1.0, where="static", pick=None, recolour=None):
    """Imports a glTF once, then places a linked duplicate of its meshes."""
    if path not in _models:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=path)
        objs = [o for o in bpy.data.objects if o not in before]
        root = bpy.data.objects.new(os.path.basename(path), None)
        bpy.context.scene.collection.objects.link(root)
        for o in objs:
            if o.parent is None:
                o.parent = root
        for o in objs:
            for c in list(o.users_collection):
                c.objects.unlink(o)
        _models[path] = (root, objs)
    root, objs = _models[path]
    placed = []
    world = Matrix.Translation(P(*at)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Diagonal((scale, scale, scale, 1))
    chosen = [o for o in objs if o.type == "MESH" and (not pick or o.name.endswith(pick))]
    if pick:
        # Variant sets lay their variants out side by side; bring the chosen one to the origin.
        offset = chosen[0].matrix_world.translation.copy()
        offset.z = 0
        world = world @ Matrix.Translation(-offset)
    for o in chosen:
        copy = o.copy()
        copy.data = o.data.copy()
        copy.parent = None
        copy.matrix_world = world @ o.matrix_world
        if recolour:
            for slot in copy.material_slots:
                if slot.material and any(k in slot.material.name for k in recolour):
                    slot.material = recolour[next(k for k in recolour if k in slot.material.name)]
        bpy.context.scene.collection.objects.link(copy)
        placed.append(link(copy, where))
    return placed


# ---------------------------------------------------------------------------------------------
# The office: a Flatiron tech startup on the fourth floor of an old loft building.

def build(M):
    L, R, F, B, H = ROOM["left"], ROOM["right"], ROOM["front"], ROOM["back"], ROOM["height"]
    W, D = R - L, F - B
    cx, cz = (L + R) / 2, (F + B) / 2
    T = 0.2  # wall thickness

    # The ceiling, near walls and door enclose the room for lighting but are never exported.
    # Cut all the way to the floor to keep furniture along the near edges visible.
    box("floor", W + 2 * T, 0.05, D + 2 * T, (cx, -0.05, cz), M["concrete"], 0)
    box("ceiling", W + 2 * T, 0.12, D + 2 * T, (cx, H, cz), M["ceiling"], 0, where="cutaway")
    box("wall_left", T, H, D + 2 * T, (L - T / 2, 0, cz), M["brick"], 0, where="cutaway")
    door = LAYOUT["door"]
    dx0, dx1 = door["x"] - door["width"] / 2 - 0.06, door["x"] + door["width"] / 2 + 0.06
    for name, a, b in (("wall_front_a", L, dx0), ("wall_front_b", dx1, R + T)):
        box(name, b - a, H, T, ((a + b) / 2, 0, F + T / 2), M["brick"], 0, where="cutaway")
    box("wall_front_c", dx1 - dx0, H - door["height"] - 0.06, T, (door["x"], door["height"] + 0.06, F + T / 2), M["brick"], 0, where="cutaway")
    box("door", door["width"], door["height"], 0.045, (door["x"], 0, F + 0.06), M["steel"], 0.003, where="cutaway")

    # White-painted brick and tall street-facing steel windows. The panel adds the glass.
    box("wall_back", W + 2 * T, H, T, (cx, 0, B - T / 2), M["brick"], 0)
    win = LAYOUT["windows"]
    wx = R + T / 2
    box("wall_right_low", T, win["sill"], D, (wx, 0, cz), M["brick"], 0)
    box("wall_right_high", T, H - win["head"], D, (wx, win["head"], cz), M["brick"], 0)
    edges = [B] + [e for c in win["centres"] for e in (c - win["width"] / 2, c + win["width"] / 2)] + [F]
    for z0, z1 in zip(edges[::2], edges[1::2]):
        box("pier", T, win["head"] - win["sill"], z1 - z0, (wx, win["sill"], (z0 + z1) / 2), M["brick"], 0)
    tall = win["head"] - win["sill"]
    for c in win["centres"]:
        box("window_sill", 0.3, 0.04, win["width"] + 0.1, (R - 0.05, win["sill"] - 0.04, c), M["concrete"], 0.004)
        for y in (win["sill"], win["sill"] + tall / 3, win["sill"] + 2 * tall / 3, win["head"] - 0.05):
            box("window_bar", 0.06, 0.05, win["width"], (wx, y, c), M["steel"], 0.003)
        for dz in (-win["width"] / 2 + 0.025, 0, win["width"] / 2 - 0.025):
            box("window_bar", 0.06, tall, 0.05, (wx, win["sill"], c + dz), M["steel"], 0.003)

    # Kitchen at the back left: white cabinets, a marble top, open shelves with ceramics and books.
    k = LAYOUT["kitchen"]
    kz = B + 0.3
    box("pantry", 0.62, 2.3, 0.6, (k["x0"] + 0.31, 0, kz), M["lacquer"], 0.003)
    for gy in (0.75, 1.55):
        box("pantry_gap", 0.6, 0.006, 0.004, (k["x0"] + 0.31, gy, kz + 0.3), M["plastic"], 0)
    run0 = k["x0"] + 0.64
    box("plinth", k["x1"] - run0, 0.1, 0.52, ((run0 + k["x1"]) / 2, 0, kz - 0.03), M["plastic"], 0)
    x = run0
    while x < k["x1"] - 0.05:
        wdt = min(0.6, k["x1"] - x)
        box("cabinet", wdt - 0.004, 0.76, 0.58, (x + wdt / 2, 0.1, kz), M["lacquer"], 0.003)
        x += wdt
    box("worktop", k["x1"] - run0 + 0.01, 0.03, 0.63, ((run0 + k["x1"]) / 2, 0.86, kz + 0.015), M["marble"], 0.003)
    for sy in (1.55, 1.95):
        box("shelf", k["x1"] - run0 - 0.3, 0.035, 0.26, ((run0 + k["x1"] - 0.3) / 2, sy, B + 0.13), M["oak"], 0.003)
    for dx, r, h in [(0.35, 0.055, 0.18), (0.55, 0.045, 0.12), (0.82, 0.06, 0.10), (2.8, 0.05, 0.2), (3.0, 0.04, 0.14)]:
        cyl("ceramic", r, r * 0.85, h, (run0 + dx, 1.585, B + 0.13), M["ceramic"])
    books(M, (run0 + 1.1, 1.985, B + 0.13), 0.7, "x")
    box("espresso", 0.33, 0.38, 0.36, (k["x1"] - 0.35, 0.89, kz), M["steel"], 0.012)
    cyl("mug", 0.04, 0.036, 0.095, (k["x1"] - 0.65, 0.89, kz + 0.08), M["ceramic"])
    kitchen_island(M, k["island"])
    neon_sign(M, LAYOUT["neon"], B)

    # Snack wall and kegerator next to the kitchen.
    sn = LAYOUT["snacks"]
    snacks(M, sn["x0"], sn["x1"] - 0.65, B)
    kegerator(M, (sn["x1"] - 0.32, B + 0.33))

    library(M, L, LAYOUT["library"])

    # Long white desks, four places each, the screen side toward -x.
    bn = LAYOUT["benches"]
    length = bn["z1"] - bn["z0"]
    mid = (bn["z0"] + bn["z1"]) / 2
    for bx in bn["xs"]:
        box("bench_top", bn["depth"], 0.03, length, (bx, 0.72, mid), M["white_top"], 0.004)
        for z in (bn["z0"] + 0.15, mid, bn["z1"] - 0.15):
            box("trestle_top", bn["depth"] - 0.12, 0.04, 0.05, (bx, 0.68, z), M["lacquer"], 0.003)
            box("trestle_foot", bn["depth"] - 0.12, 0.03, 0.06, (bx, 0, z), M["lacquer"], 0.003)
            for s in (-1, 1):
                box("trestle_leg", 0.04, 0.68, 0.05, (bx + s * (bn["depth"] / 2 - 0.1), 0, z), M["lacquer"], 0.003)
        box("cable_tray", 0.12, 0.06, length - 0.4, (bx + 0.25, 0.6, mid), M["steel"], 0.002)
    dk = LAYOUT["desk"]
    i = 0
    for z in bn["rows"]:
        for bx in bn["xs"]:
            desk(M, bx, z, dk, i)
            i += 1

    fishbowl(M, LAYOUT["fishbowl"], B)
    for pod in LAYOUT["booths"]:
        phone_booth(M, pod["x"], pod["z"])
    games(M, LAYOUT["game"], B)

    # Ping-pong in the open front of the floor.
    pp = LAYOUT["pingpong"]
    pingpong(M, (pp["x"], pp["z"]))

    # Low media console, wool rug and individual seats by the street windows.
    lg = LAYOUT["lounge"]
    box("rug", 3.65, 0.014, 2.65, (lg["x"], 0, lg["z"]), M["linen"], 0.004)
    sofa(M, (R - 0.5, 0, lg["z"]), -math.pi / 2)
    for dx, dz, colour in ((0.18, -0.98, "mustard"), (-0.55, 1.01, "teal")):
        beanbag(M, (lg["x"] + dx, lg["z"] + dz), M[colour])
    box("media_console", 0.46, 0.42, 1.85, (lg["x"] - 1.5, 0, lg["z"]), M["oak"], 0.02)
    screen(M, lg["x"] - 1.52, 0.54, lg["z"], 1.6, 0.88, math.pi / 2)
    model(os.path.join(MODELS, "modern_coffee_table_01.gltf"), (lg["x"] + 0.05, 0.012, lg["z"]), 0, 0.9)

    # Money trees along the cutaway and street walls.
    for (px, pz) in ((L + 0.5, F - 0.5), (R - 0.45, -4.25)):
        planter(M, (px, pz))
    planter(M, (L + 0.55, -4.4))


def stool(M, x, z, h):
    cyl("stool_foot", 0.19, 0.17, 0.035, (x, 0, z), M["steel"])
    cyl("stool_post", 0.023, 0.023, h - 0.07, (x, 0.035, z), M["steel"])
    cyl("stool_seat", 0.19, 0.19, 0.055, (x, h - 0.055, z), M["oak"], bevel=0.012)


def kitchen_island(M, k):
    x, z, w, d = k["x"], k["z"], k["w"], k["d"]
    box("island_base", w - 0.24, 0.10, d - 0.29, (x, 0, z), M["plastic"], 0.005)
    box("island_cabinet", w - 0.16, 0.85, d - 0.2, (x, 0.10, z + 0.04), M["oak"], 0.008)
    box("island_top", w, 0.05, d, (x, 0.95, z), M["marble"], 0.01)
    for dx in (-1.03, 0, 1.03):
        stool(M, x + dx, z - d / 2 - 0.23, 0.69)
    box("island_tray", 0.43, 0.025, 0.32, (x + 0.77, 1, z), M["oak"], 0.005)
    for dx in (0.68, 0.86):
        cyl("tumbler", 0.039, 0.044, 0.12, (x + dx, 1.025, z), M["ceramic"])


def neon_sign(M, sign, back):
    font = bpy.data.curves.new("neon_lettering", "FONT")
    font.body, font.align_x = sign["text"], "CENTER"
    font.size, font.extrude, font.bevel_depth = 0.54, 0.006, 0.005
    obj = bpy.data.objects.new("neon_lettering", font)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = P(sign["x"], sign["y"], back + 0.055)
    obj.rotation_euler.x = math.pi / 2
    obj.data.materials.append(M["neon"])
    link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")


def screen(M, x, y, z, w, h, yaw=0):
    box("display_case", w, h, 0.058, (x, y, z), M["plastic"], 0.008, yaw)
    box("display_panel", w - 0.036, h - 0.036, 0.003,
        (x + math.sin(yaw) * 0.03, y + 0.018, z + math.cos(yaw) * 0.03), M["screen"], 0.001, yaw)


def fishbowl(M, room, back):
    x0, x1, z, h = room["x0"], room["x1"], room["z1"], room["height"]
    door0, door1 = room["door"]
    for x in (x0, x1):
        for y in (0, h - 0.045):
            box("glass_track", 0.05, 0.045, z - back, (x, y, (z + back) / 2), M["steel"])
        for cz in (back + 0.025, back + (z - back) / 3, back + 2 * (z - back) / 3, z):
            box("glass_post", 0.05, h, 0.05, (x, 0, cz), M["steel"])
    for a, b in ((x0, door0), (door1, x1)):
        box("glass_track", b - a, 0.045, 0.05, ((a + b) / 2, 0, z), M["steel"])
        for cx in ((a + b) / 2, door0 if b == door0 else door1):
            box("glass_post", 0.05, h, 0.05, (cx, 0, z), M["steel"])
    box("glass_header", x1 - x0, 0.045, 0.05, ((x0 + x1) / 2, h - 0.045, z), M["steel"])
    mt = room["table"]
    x, mz, d, w = mt["x"], mt["z"], mt["d"], mt["w"]
    box("meeting_top", w, 0.045, d, (x, 0.72, mz), M["oak"], 0.015)
    for dx in (-w / 2 + 0.32, w / 2 - 0.32):
        box("meeting_foot", 0.06, 0.05, 0.78, (x + dx, 0, mz), M["steel"])
        box("meeting_leg", 0.06, 0.72, 0.06, (x + dx, 0, mz), M["steel"])
    for cx in room["seats"]:
        model(CHAIR, (cx, 0, mz + d / 2 + 0.45), math.pi)
        model(CHAIR, (cx, 0, mz - d / 2 - 0.45), 0)
    for i, wb in enumerate(LAYOUT["whiteboards"]):
        whiteboard(M, wb["x"], wb["w"], back, i)
    screen(M, x, 1.28, back + 0.06, 1.61, 0.90)


def library(M, left, lib):
    for z in lib["z"]:
        sx = left + 0.71
        box("bookcase_back", 1.36, 1.30, 0.036, (sx, 0, z - 0.15), M["oak"])
        for dx in (-0.66, 0.66):
            box("bookcase_side", 0.037, 1.30, 0.33, (sx + dx, 0, z), M["oak"])
        for y in (0.10, 0.48, 0.86, 1.26):
            box("bookcase_shelf", 1.36, 0.035, 0.33, (sx, y, z), M["oak"])
            if y < 1.26:
                books(M, (sx - 0.12, y + 0.035, z), 0.86, "x")
                box("bookend", 0.025, 0.18, 0.16, (sx + 0.32, y + 0.035, z), M["stone"])
    x = left + 0.65
    box("reading_rug", 1.28, 0.012, 3.65, (x, 0, 0.1), M["booth"])
    for z in lib["chairs"]:
        model(os.path.join(MODELS, "modern_arm_chair_01.gltf"), (x, 0.012, z), math.pi / 2)
    cyl("reading_table_base", 0.17, 0.15, 0.04, (x, 0.012, 0.1), M["steel"])
    cyl("reading_table_post", 0.027, 0.027, 0.46, (x, 0.052, 0.1), M["steel"])
    cyl("reading_table_top", 0.29, 0.29, 0.04, (x, 0.49, 0.1), M["oak"])
    box("reading_magazine", 0.17, 0.014, 0.24, (x + 0.035, 0.53, 0.05), M["paper"], yaw=0.25)


def phone_booth(M, x, z):
    # Compact acoustic pod open on the aisle side.
    w, d, h = 0.91, 1.05, 2.18
    box("pod_floor", w, 0.04, d, (x, 0, z), M["oak"])
    box("pod_roof", w, 0.07, d, (x, h - 0.07, z), M["booth"], 0.018)
    box("pod_back", 0.075, h - 0.11, d, (x + w / 2 - 0.0375, 0.04, z), M["booth"], 0.01)
    for dz in (-d / 2 + 0.03, d / 2 - 0.03):
        box("pod_side", w - 0.05, h - 0.11, 0.06, (x - 0.025, 0.04, z + dz), M["booth"], 0.01)
    box("pod_shelf", 0.28, 0.04, d - 0.12, (x + 0.24, 1.06, z), M["oak"])
    stool(M, x - 0.13, z, 0.66)


def arcade(M, x, z, colour):
    # Upright cabinet: toekick, coin door, sloped console, recessed display and lit marquee.
    box("arcade_body", 0.68, 1.14, 0.71, (x, 0, z), M["plastic"], 0.035)
    box("arcade_back", 0.68, 0.74, 0.48, (x, 1.14, z - 0.115), M["plastic"], 0.027)
    box("arcade_console", 0.64, 0.068, 0.32, (x, 1.08, z + 0.23), M[colour], 0.016)
    box("arcade_coin", 0.095, 0.18, 0.018, (x, 0.56, z + 0.357), M["steel"])
    screen(M, x, 1.19, z + 0.13, 0.55, 0.46)
    glow = material("arcade_glow_" + colour, emit=(
        (0.12, 0.59, 1.0) if colour == "teal" else (1.0, 0.24, 0.07), 1.8))
    box("arcade_marquee", 0.6, 0.145, 0.032, (x, 1.70, z + 0.14), glow, 0.006)
    cyl("joystick", 0.018, 0.018, 0.085, (x - 0.16, 1.148, z + 0.26), M["steel"])
    cyl("joystick_top", 0.028, 0.028, 0.033, (x - 0.16, 1.228, z + 0.26), glow)
    for dx in (0.06, 0.13, 0.20):
        cyl("arcade_button", 0.024, 0.024, 0.014, (x + dx, 1.148, z + 0.28), glow)


def games(M, game, back):
    x, z = game["pool"]["x"], game["pool"]["z"]
    box("pool_body", 1.46, 0.24, 2.75, (x, 0.55, z), M["oak"], 0.035)
    box("pool_felt", 1.24, 0.022, 2.53, (x, 0.79, z), M["felt"], 0.005)
    for dx in (-0.53, 0.53):
        for dz in (-1.07, 1.07):
            box("pool_leg", 0.19, 0.55, 0.2, (x + dx, 0, z + dz), M["steel"], 0.018)
        for dz in (-0.64, 0.64):
            box("pool_rail", 0.12, 0.06, 1.17, (x + dx * 1.26, 0.79, z + dz), M["oak"], 0.01)
        for dz in (-1.29, 0, 1.29):
            cyl("pool_pocket", 0.071, 0.071, 0.012, (x + dx * 1.18, 0.811, z + dz), M["plastic"])
    for dz in (-1.32, 1.32):
        box("pool_rail", 1.11, 0.06, 0.12, (x, 0.79, z + dz), M["oak"], 0.01)
    for dx, dz, colour in ((-0.17, -0.62, "ceramic"), (0.16, 0.55, "coral"), (0.19, 0.61, "mustard"), (0.13, 0.61, "pp_blue")):
        ball = cyl("pool_ball", 0.028, 0.028, 0.054, (x + dx, 0.811, z + dz), M[colour], bevel=0.015)
        smooth(ball)
    bar("pool_cue", (x - 0.42, 0.82, z + 0.81), (x - 0.29, 0.82, z - 0.63), 0.009, M["oak"])
    for ax, colour in zip(game["arcade"], ("teal", "coral")):
        arcade(M, ax, back + 0.39, colour)

    x, z = game["foosball"]["x"], game["foosball"]["z"]
    box("football_pitch", 0.74, 0.12, 1.44, (x, 0.76, z), M["felt"], 0.01)
    for dx in (-0.38, 0.38):
        box("football_side", 0.085, 0.24, 1.52, (x + dx, 0.72, z), M["oak"], 0.014)
        for dz in (-0.63, 0.63):
            box("football_leg", 0.065, 0.72, 0.065, (x + dx, 0, z + dz), M["steel"])
    for dz in (-0.72, 0.72):
        box("football_end", 0.67, 0.18, 0.08, (x, 0.72, z + dz), M["oak"], 0.01)
    for i, dz in enumerate((-0.55, -0.36, -0.17, 0.17, 0.36, 0.55)):
        side = -1 if i % 2 else 1
        bar("football_rod", (x - 0.62, 0.95, z + dz), (x + 0.62, 0.95, z + dz), 0.012, M["chrome"])
        bar("football_grip", (x + side * 0.55, 0.95, z + dz), (x + side * 0.69, 0.95, z + dz), 0.021, M["plastic"])
        for dx in (-0.23, 0, 0.23):
            box("football_player", 0.045, 0.105, 0.03, (x + dx, 0.90, z + dz), M["pp_blue" if i % 2 else "coral"], 0.008)
    x, z = game["highTable"]["x"], game["highTable"]["z"]
    cyl("pub_table_base", 0.32, 0.26, 0.045, (x, 0, z), M["steel"])
    cyl("pub_table_post", 0.05, 0.05, 1.03, (x, 0.045, z), M["steel"])
    cyl("pub_table_top", 0.48, 0.48, 0.05, (x, 1.075, z), M["oak"], bevel=0.008)
    for dx in (-0.75, 0.75):
        stool(M, x + dx, z, 0.74)

# ---------------------------------------------------------------------------------------------
# One visible storey below the office. Baked into its own lightmap.

def surround(M):
    L, R, F, B = ROOM["left"], ROOM["right"], ROOM["front"], ROOM["back"]
    T = 0.2
    ground = ROOM["facadeBottom"]
    fx0, fz1 = L - T - 0.3, F + T + 0.3
    box("facade", R + T - fx0, -ground, 0.3, ((R + T + fx0) / 2, ground, F + T + 0.15), M["red_brick"], 0, where="surround")
    box("facade", 0.3, -ground, F - B + 2 * T, (L - T - 0.15, ground, (B + F) / 2), M["red_brick"], 0, where="surround")
    face_windows(M, "x", fx0, R + T, fz1, 1, ground, -0.3)
    face_windows(M, "z", B - T, fz1, fx0, -1, ground, -0.3)


def put(M, mat, axis, run, h, depth, p, y, c):
    """A box `run` long along a face running on `axis`, at run position `p`, plane position `c`."""
    if axis == "x":
        box("detail", run, h, depth, (p, y, c), mat, 0, where="surround")
    else:
        box("detail", depth, h, run, (c, y, p), mat, 0, where="surround")


def face_windows(M, axis, a0, a1, at, outward, y0, band_top):
    """One row of warehouse windows with stone sills, lintels and a band above."""
    length = a1 - a0
    n = max(1, int(length // 2.4))
    ww, wh, sill = 1.2, 2.0, y0 + 0.85
    for i in range(n):
        p = a0 + (i + 0.5) * length / n
        put(M, M["window_glass"], axis, ww, wh, 0.04, p, sill, at + outward * 0.02)
        put(M, M["stone"], axis, ww + 0.16, 0.08, 0.12, p, sill - 0.08, at + outward * 0.06)
        put(M, M["stone"], axis, ww + 0.1, 0.14, 0.06, p, sill + wh, at + outward * 0.03)
    put(M, M["stone"], axis, length, 0.22, 0.14, (a0 + a1) / 2, band_top - 0.22, at + outward * 0.07)


def books(M, at, length, axis):
    """A row of upright books along `axis`, centred on `at`, in muted cloth colours."""
    x, y, z = at
    colours = [(0.32, 0.36, 0.33), (0.62, 0.55, 0.45), (0.2, 0.22, 0.27), (0.75, 0.73, 0.68), (0.45, 0.28, 0.22), (0.55, 0.58, 0.6)]
    pos = -length / 2
    n = 0
    while pos < length / 2 - 0.03:
        t = 0.022 + 0.018 * ((n * 7) % 5) / 4
        h = 0.19 + 0.05 * ((n * 3) % 4) / 3
        d = 0.15 + 0.03 * ((n * 5) % 3) / 2
        mat = material(f"book_{n % len(colours)}", color=colours[(n * 5) % len(colours)], rough=0.7)
        if axis == "x":
            box("book", t, h, d, (x + pos + t / 2, y, z), mat, 0.002)
        else:
            box("book", d, h, t, (x, y, z + pos + t / 2), mat, 0.002)
        pos += t + 0.002
        n += 1


def snacks(M, x0, x1, back):
    """Black steel open shelving against the wall, stocked with bright boxes, jars and cans."""
    depth, tall = 0.38, 1.9
    z = back + depth / 2
    for sy in (0.05, 0.5, 0.95, 1.4, 1.85):
        box("snack_shelf", x1 - x0, 0.025, depth, ((x0 + x1) / 2, sy, z), M["steel"], 0.002)
    for sx in (x0 + 0.015, x1 - 0.015):
        box("snack_post", 0.03, tall, depth, (sx, 0, z), M["steel"], 0.002)
    colours = [(0.85, 0.2, 0.15), (0.95, 0.7, 0.1), (0.1, 0.45, 0.8), (0.15, 0.6, 0.3), (0.9, 0.45, 0.6), (0.95, 0.95, 0.9), (0.4, 0.2, 0.55)]
    n = 0
    for sy in (0.075, 0.525, 0.975, 1.425):
        x = x0 + 0.05
        while x < x1 - 0.12:
            kind = (n * 7 + int(sy * 10)) % 4
            mat = material(f"snack_{n % len(colours)}", color=colours[(n * 3) % len(colours)], rough=0.5)
            if kind == 3:
                for j in range(3):
                    cyl("can", 0.033, 0.033, 0.12, (x + 0.035 + j * 0.07, sy, z + 0.05), mat, 16, 0.002)
                x += 0.23
            elif kind == 2:
                cyl("jar", 0.06, 0.06, 0.2, (x + 0.06, sy, z), M["ceramic"], 24, 0.003)
                x += 0.14
            else:
                w, h = 0.1 + 0.04 * kind, 0.2 + 0.06 * ((n * 5) % 3)
                box("snack_box", w, h, 0.22, (x + w / 2, sy, z), mat, 0.003)
                x += w + 0.015
            n += 1


def kegerator(M, at):
    """A stainless under-counter fridge with a glass door and a chrome two-tap tower."""
    x, z = at
    box("keg_body", 0.6, 0.85, 0.62, (x, 0, z), M["stainless"], 0.006)
    box("keg_door", 0.5, 0.6, 0.01, (x, 0.18, z + 0.312), M["screen"], 0.002)
    box("keg_handle", 0.02, 0.5, 0.03, (x + 0.22, 0.22, z + 0.33), M["stainless"], 0.004)
    cyl("keg_tower", 0.04, 0.04, 0.32, (x, 0.85, z), M["chrome"], 24, 0.003)
    for dx in (-0.06, 0.06):
        bar("keg_tap", (x + dx, 1.12, z), (x + dx, 1.12, z + 0.11), 0.012, M["chrome"])
        cyl("keg_handle_top", 0.012, 0.016, 0.12, (x + dx, 1.12, z + 0.1), M["plastic"], 12, 0.002)


def whiteboard(M, x, width, back, seed):
    """A wall-mounted whiteboard in an aluminium frame, with a marker sketch on it."""
    height = 1.15
    y0 = 0.95
    z = back + 0.025
    box("wb_frame", width + 0.04, height + 0.04, 0.02, (x, y0 - 0.02, back + 0.01), M["alu"], 0.003)
    box("wb_tray", width * 0.6, 0.03, 0.06, (x, y0 - 0.05, back + 0.04), M["alu"], 0.003)
    face(f"whiteboard_{seed}", width, height, (x, y0 + height / 2, z), sketch_material(f"sketch_{seed}", width, height, seed))


def face(name, w, h, centre, mat):
    """A flat rectangle facing +z (three.js) with 0..1 UVs, for pictures and boards."""
    x, y, z = centre
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    vs = [bm.verts.new(P(x + dx * w / 2, y + dy * h / 2, z)) for dx, dy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    f = bm.faces.new(vs)
    uv = bm.loops.layers.uv.new("UVMap")
    for loop, co in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uv].uv = co
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return link(obj)


def sketch_material(name, w, h, seed):
    """A whiteboard sketch drawn in marker: boxes joined by arrows, scribbled labels, a list."""
    import numpy as np

    px = 900
    W, H = px, int(px * h / w)
    img = np.full((H, W, 4), 1.0, np.float32)
    img[..., :3] = (0.93, 0.94, 0.95)
    rng = np.random.default_rng(seed + 7)
    inks = [(0.08, 0.09, 0.12), (0.1, 0.25, 0.65), (0.7, 0.12, 0.1), (0.1, 0.45, 0.25)]

    def line(x0, y0, x1, y1, ink, th=3):
        n = int(max(abs(x1 - x0), abs(y1 - y0))) + 1
        xs = np.clip(np.linspace(x0, x1, n).astype(int), 0, W - th)
        ys = np.clip(np.linspace(y0, y1, n).astype(int), 0, H - th)
        for a in range(th):
            for b in range(th):
                img[ys + a, xs + b, :3] = ink

    def scribble(x, y, length, ink):
        pts = x + np.arange(0, length, 6)
        for p0, p1 in zip(pts[:-1], pts[1:]):
            line(p0, y + rng.integers(-5, 6), p1, y + rng.integers(-5, 6), ink, 2)

    boxes = []
    for i in range(3 + seed % 2):
        bw, bh = rng.integers(140, 220), rng.integers(80, 120)
        bx = 40 + i * (W - 80) // (3 + seed % 2)
        by = rng.integers(H // 2 - 40, H - bh - 40)
        ink = inks[i % 3]
        for (a, b, c, d) in ((bx, by, bx + bw, by), (bx + bw, by, bx + bw, by + bh), (bx + bw, by + bh, bx, by + bh), (bx, by + bh, bx, by)):
            line(a, b, c, d, ink)
        scribble(bx + 15, by + bh // 2, bw - 30, inks[0])
        boxes.append((bx, by, bw, bh))
    for (ax, ay, aw, ah), (bx, by, bw, bh) in zip(boxes, boxes[1:]):
        x0, y0, x1, y1 = ax + aw, ay + ah // 2, bx, by + bh // 2
        line(x0 + 5, y0, x1 - 5, y1, inks[1])
        line(x1 - 5, y1, x1 - 20, y1 - 10, inks[1])
        line(x1 - 5, y1, x1 - 20, y1 + 10, inks[1])
    for j in range(4):
        y = 50 + j * 34
        line(40, y, 50, y, inks[2], 5)
        scribble(64, y, rng.integers(120, 260), inks[0])
    image = bpy.data.images.new(name, W, H, alpha=False)
    image.pixels[:] = img[::-1].ravel()
    image.pack()
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    tex = m.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = image
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.2
    m.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return m


def pingpong(M, at):
    """A ping-pong table: blue top with white lines, black net, folding steel legs."""
    x, z = at
    length, width, top = 2.74, 1.525, 0.76
    box("pp_top", length, 0.025, width, (x, top - 0.025, z), M["pp_blue"], 0.003)
    for dz in (-width / 2 + 0.01, width / 2 - 0.01):
        box("pp_line", length, 0.002, 0.02, (x, top, z + dz), M["paint_white"], 0)
    for dx in (-length / 2 + 0.01, length / 2 - 0.01):
        box("pp_line", 0.02, 0.002, width, (x + dx, top, z), M["paint_white"], 0)
    box("pp_line", length, 0.002, 0.006, (x, top, z), M["paint_white"], 0)
    box("pp_net", 0.006, 0.152, width + 0.3, (x, top, z), M["net"], 0)
    for s in (-1, 1):
        cyl("pp_post", 0.012, 0.012, 0.16, (x, top, z + s * (width / 2 + 0.15)), M["steel"], 12, 0)
    for dx in (-length / 2 + 0.25, length / 2 - 0.25):
        for dz in (-width / 2 + 0.15, width / 2 - 0.15):
            box("pp_leg", 0.04, top - 0.03, 0.04, (x + dx, 0, z + dz), M["steel"], 0.003)
        box("pp_brace", 0.04, 0.04, width - 0.3, (x + dx, 0.12, z), M["steel"], 0.003)


def beanbag(M, at, mat):
    """A slumped beanbag: a squashed sphere, a little taller at the back."""
    x, z = at
    mesh = bpy.data.meshes.new("beanbag")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=1.0)
    for v in bm.verts:
        lift = 0.18 if v.co.y > 0 else 0.0  # blender +y is three -z: the back
        v.co = Vector((v.co.x * 0.45, v.co.y * 0.42, max(-0.1, v.co.z) * (0.26 + lift * max(0, v.co.z))))
    bmesh.ops.translate(bm, vec=P(x, 0.026, z), verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("beanbag", mesh)
    bpy.context.scene.collection.objects.link(obj)
    finish(obj, mat, 0, "static")
    smooth(obj)


def planter(M, at):
    """A white planter with a money tree; the planter is baked, the tree is lit live."""
    x, z = at
    cyl("planter", 0.24, 0.2, 0.5, (x, 0, z), M["ceramic"], 40, 0.006)
    cyl("soil", 0.22, 0.22, 0.02, (x, 0.47, z), M["plastic"], 32, 0)
    model(os.path.join(SRC, "models", "pachira_aquatica_01", "pachira_aquatica_01.gltf"), (x, 0.45, z), x * 0.7, 1.0, where="props", pick="_a")


def sofa(M, at, yaw):
    """A low charcoal three-seater: plinth, seat cushions, back and arms, black steel legs."""
    x, y, z = at
    c, s = math.cos(yaw), math.sin(yaw)

    def local(lx, lz):  # sofa-local x (along) and z (forward) to three.js world
        return (x + lx * c + lz * s, z - lx * s + lz * c)

    def part(name, w, h, d, lx, ly, lz, mat, bev):
        wx, wz = local(lx, lz)
        box(name, w, h, d, (wx, y + ly, wz), mat, bev, yaw)

    part("sofa_base", 2.2, 0.22, 0.9, 0, 0.12, 0, M["charcoal"], 0.04)
    for lx in (-0.52, 0.52):
        part("sofa_seat", 1.02, 0.16, 0.66, lx, 0.34, 0.09, M["charcoal"], 0.06)
    part("sofa_back", 2.2, 0.42, 0.2, 0, 0.34, -0.35, M["charcoal"], 0.07)
    for lx in (-1.0, 1.0):
        part("sofa_arm", 0.2, 0.3, 0.9, lx, 0.34, 0, M["charcoal"], 0.07)
    for lx in (-0.95, 0.95):
        for lz in (-0.35, 0.35):
            wx, wz = local(lx, lz)
            box("sofa_leg", 0.04, 0.12, 0.04, (wx, y, wz), M["steel"], 0.004, yaw)


def desk(M, bx, bz, dk, i):
    """One place: two monitors on black stands facing the seat (+x), keyboard, mouse, a black task
    lamp on the far corner, and a few personal things. Desk-local x points toward -x in the world
    (the desk is turned half a turn), as in the panel."""

    def w(lx, ly, lz):
        return (bx - lx, ly, bz - lz)

    top = 0.75
    for sc in dk["screens"]:
        box("monitor_foot", 0.2, 0.012, 0.22, w(0.24, top, sc["z"]), M["plastic"], 0.004)
        box("monitor_neck", 0.03, 0.3, 0.05, w(0.26, top, sc["z"]), M["plastic"], 0.004)
        box("monitor", 0.022, sc["h"] + 0.02, sc["w"] + 0.016, w(sc["x"] + 0.012, sc["y"] - sc["h"] / 2 - 0.01, sc["z"]), M["plastic"], 0.003)
        box("monitor_glass", 0.002, sc["h"], sc["w"], w(sc["x"], sc["y"] - sc["h"] / 2, sc["z"]), M["screen"], 0)
    box("keyboard", 0.13, 0.012, 0.42, w(-0.15, top, 0), M["keys"], 0.003)
    box("mouse", 0.1, 0.03, 0.06, w(-0.15, top, -0.33), M["keys"], 0.012)
    lp = dk["lamp"]
    base = w(lp["x"] + 0.1, top, lp["z"])
    cyl("lamp_base", 0.055, 0.055, 0.018, base, M["plastic"], 32, 0.003)
    bar("lamp_arm", (base[0], top + 0.01, base[2]), (base[0], lp["y"] + 0.1, base[2]), 0.007, M["plastic"])
    bar("lamp_arm2", (base[0], lp["y"] + 0.1, base[2]), w(lp["x"], lp["y"] + 0.07, lp["z"]), 0.007, M["plastic"])
    cyl("lamp_head", 0.06, 0.025, 0.08, w(lp["x"], lp["y"], lp["z"]), M["plastic"], 32, 0.002)
    if i % 3 != 1:
        cyl("mug", 0.04, 0.036, 0.095, w(-0.05, top, -0.58), M["ceramic"])
    if i % 2 == 0:
        box("notebook", 0.22, 0.012, 0.16, w(-0.25, top, 0.5), M["paper"], 0.002, 0.2)
    else:
        model(os.path.join(MODELS, "potted_plant_04.gltf"), w(0.05, top, -0.62), 0, where="props")


# ---------------------------------------------------------------------------------------------
# Light

def light():
    scene = bpy.context.scene
    world = bpy.data.worlds.new("sky")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.55, 0.68, 0.9, 1)
    bg.inputs["Strength"].default_value = 2.6
    scene.world = world
    sun_data = bpy.data.lights.new("sun", "SUN")
    sun_data.energy = 5.0
    sun_data.angle = math.radians(1.5)
    sun_data.color = (1.0, 0.95, 0.88)
    sun = bpy.data.objects.new("sun", sun_data)
    direction = -P(15, 12, -11).normalized()
    sun.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun)
    # Window portals help Cycles sample the sky through the street windows.
    R, H = ROOM["right"], ROOM["height"]
    win = LAYOUT["windows"]
    for c in win["centres"]:
        data = bpy.data.lights.new("portal", "AREA")
        data.shape = "RECTANGLE"
        data.size, data.size_y = win["width"], win["head"] - win["sill"]
        data.cycles.is_portal = True
        portal = bpy.data.objects.new("portal", data)
        portal.location = P(R + 0.25, (win["sill"] + win["head"]) / 2, c)
        # Area lights face -Z; turn to face into the room.
        portal.rotation_euler = (math.pi / 2, 0, math.pi / 2)
        scene.collection.objects.link(portal)
    # Office lighting: large soft panels under the dark ceiling over the desks, the table, the
    # lounge, the kitchen and the ping-pong table, invisible to the camera.
    for (x, z, w, d, watts) in (
        (-6.9, 0, 2.4, 5.5, 580), (-2.85, 0, 3.6, 5.5, 840),
        (-7.0, -5.9, 4.0, 2.0, 390), (0.25, -6.1, 3.8, 2.25, 420),
        (6.4, -5.7, 3.7, 2.7, 450), (5.4, -0.7, 3.5, 3.3, 380),
        (-5.5, 4.5, 3.2, 1.7, 310), (8.3, 4.1, 2.9, 2.0, 345),
    ):
        data = bpy.data.lights.new("ceiling", "AREA")
        data.shape = "RECTANGLE"
        data.size, data.size_y = w, d
        data.energy = watts
        data.color = (1.0, 0.94, 0.86)
        panel = bpy.data.objects.new("ceiling", data)
        panel.location = P(x, H - 0.02, z)
        panel.visible_camera = False
        scene.collection.objects.link(panel)


def cycles(samples):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = True
    scene.cycles.device = "GPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = EXPOSURE


# ---------------------------------------------------------------------------------------------
# Modes

def preview(out, width, height, samples):
    """A Cycles render from the panel's isometric direction, looking through the cutaway pieces
    (which still shape the light)."""
    for o in collection("cutaway").objects:
        o.visible_camera = False
    L, R, F, B = ROOM["left"], ROOM["right"], ROOM["front"], ROOM["back"]
    centre = P(0, 0.8, (F + B) / 2)
    direction = P(-1, 1, 1).normalized()
    data = bpy.data.cameras.new("camera")
    data.type = "ORTHO"
    data.ortho_scale = (R - L + F - B) * 0.78
    obj = bpy.data.objects.new("camera", data)
    obj.location = centre + direction * 60
    obj.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
    data.clip_end = 200
    bpy.context.scene.collection.objects.link(obj)
    scene = bpy.context.scene
    scene.camera = obj
    scene.render.resolution_x, scene.render.resolution_y = width, height
    scene.render.film_transparent = True
    scene.render.filepath = out
    cycles(samples)
    bpy.ops.render.render(write_still=True)


def bake(size, samples, facade_only=False):
    """Bake separate lightmaps for the room and facade, or rebuild just the facade."""
    cycles(samples)
    if not facade_only:
        room = bake_group("static", "room", size)
        export("room.gltf", [room])
        export("props.gltf", [o for o in collection("props").objects if o.type == "MESH"])
    around = bake_group("surround", "surround", size)
    export("surround.gltf", [around])


def bake_group(where, name, size):
    """Joins a collection into one mesh, unwraps a second UV set for its lightmap, bakes direct and
    bounced diffuse light into it (the whole scene still casts and bounces), and writes the
    lightmap as irradiance / LIGHTMAP_SCALE, sRGB-encoded into 8 bits for precision in the
    shadows."""
    import numpy as np

    view = bpy.context.view_layer
    objects = [o for o in collection(where).objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    view.objects.active = objects[0]
    bpy.ops.object.convert(target="MESH")  # applies the bevels
    for o in objects:
        uvs = o.data.uv_layers
        if not uvs:
            uvs.new(name="UVMap")
        uvs[0].name = "UVMap"
        while len(uvs) > 1:
            uvs.remove(uvs[1])
    bpy.ops.object.join()
    joined = view.objects.active
    joined.name = name
    lightmap_uv = joined.data.uv_layers.new(name="Lightmap")
    joined.data.uv_layers.active = lightmap_uv
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0015, area_weight=1.0, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=0.0015, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    joined.data.uv_layers["UVMap"].active = True

    target = bpy.data.images.new(name + "_lightmap", size, size, float_buffer=True, alpha=False)
    added = []
    for mat in joined.data.materials:
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = target
        mat.node_tree.nodes.active = node
        added.append((mat, node))
    bpy.ops.object.select_all(action="DESELECT")
    joined.select_set(True)
    view.objects.active = joined
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, uv_layer="Lightmap", use_clear=True, margin=6)
    for mat, node in added:
        mat.node_tree.nodes.remove(node)

    px = np.array(target.pixels[:], dtype=np.float32).reshape(-1, 4)
    rgb = np.clip(px[:, :3] / LIGHTMAP_SCALE, 0, 1)
    px[:, :3] = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.power(rgb, 1 / 2.4) - 0.055)
    px[:, 3] = 1
    out = bpy.data.images.new(name + "_lightmap_8bit", size, size, alpha=False)
    out.colorspace_settings.name = "Non-Color"  # store the encoded values as they are
    out.pixels[:] = px.ravel()
    out.filepath_raw = os.path.join(OUT, "lightmap.jpg" if name == "room" else f"{name}_lightmap.jpg")
    out.file_format = "JPEG"
    out.save(quality=92)
    return joined


def export(name, objects):
    """Exports to a scratch GLB, then compresses it into the panel as embedded glTF: 1024px WebP textures, quantized
    geometry, and every vertex attribute kept (the lightmap UVs are used only by the panel, so a
    pruning pass would drop them)."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    stem = name[: -len(".gltf")]
    scratch = os.path.join(bpy.app.tempdir or "/tmp", stem + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=scratch,
        export_format="GLB",
        use_selection=True,
        export_texcoords=True,
        export_normals=True,
        export_apply=True,
        export_image_format="JPEG",
        export_lights=False,
        export_cameras=False,
    )
    subprocess.run(
        ["npx", "-y", "@gltf-transform/cli", "optimize", scratch, os.path.join(OUT, stem + ".glb"),
         "--compress", "quantize", "--texture-compress", "webp", "--texture-size", "1024",
         "--prune-attributes", "false"],
        check=True,
    )
    # The plugin ships text, not binary files (see tools/glb-to-gltf.mjs).
    subprocess.run(["node", os.path.join(HERE, "glb-to-gltf.mjs"), os.path.join(OUT, stem + ".glb")], check=True)
    os.remove(os.path.join(OUT, stem + ".glb"))


def main():
    """preview OUT [WIDTH HEIGHT SAMPLES] | bake [SIZE SAMPLES] | facade [SIZE SAMPLES]"""
    argv = sys.argv[sys.argv.index("--") + 1:]
    mode = argv[0]
    reset()
    M = mats()
    build(M)
    surround(M)
    light()
    for o in bpy.data.objects:
        if o.name.endswith(".glb") or o.name.endswith(".gltf"):
            o.hide_render = True
    if mode == "preview":
        preview(argv[1], int(argv[2]) if len(argv) > 2 else 960, int(argv[3]) if len(argv) > 3 else 600, int(argv[4]) if len(argv) > 4 else 96)
    elif mode in ("bake", "facade"):
        bake(int(argv[1]) if len(argv) > 1 else 2048, int(argv[2]) if len(argv) > 2 else 256,
             facade_only=mode == "facade")
    else:
        raise SystemExit(f"unknown mode {mode}")


main()
