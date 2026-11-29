# Microsoft Rocketbox (MIT) FBX -> glTF for HQ's people and their motion.
#
#   blender -b --factory-startup --python tools/export_rocketbox.py -- <Rocketbox/Assets> <out>
#
# <Rocketbox/Assets> is the Assets folder of github.com/microsoft/Microsoft-Rocketbox: each avatar's
# Export/<name>.fbx with its Textures/*_color.tga and *_normal.tga, and the clips named below.
# Then compress into the plugin (avatars: 1024 px WebP, quantized; clips: meshopt):
#
#   npx @gltf-transform/cli optimize <out>/people/X.glb panel/assets/people/X.glb \
#     --compress quantize --texture-compress webp --texture-size 1024 --simplify false --join false --flatten false
#   npx @gltf-transform/cli optimize <out>/motion/X.glb panel/assets/motion/X.glb \
#     --compress meshopt --simplify false --join false --flatten false --instance false
#   node tools/glb-to-gltf.mjs panel/assets/people/*.glb panel/assets/motion/*.glb   # ship text, not binary
#   rm panel/assets/people/*.glb panel/assets/motion/*.glb
#
# Clips keep tracks for facial and nub bones the avatars lack; panel/people.js drops them on load.
import bpy, os, sys

SRC, OUT = sys.argv[sys.argv.index("--") + 1:]
AVATARS = ["Female_Adult_02", "Female_Adult_05", "Female_Adult_09", "Female_Adult_14",
           "Male_Adult_02", "Male_Adult_04", "Male_Adult_08", "Male_Adult_14"]
# clip id -> (Rocketbox folder, source clip without the m_/f_ prefix, frame step)
CLIPS = {
    "sit_work": ("static", "sit_table_idle_neutral_01", 2),
    "sit_think": ("static", "sit_table_gestic_thoughtful", 2),
    "sit_wait": ("static", "sit_table_idle_waiting_01", 2),
    "sit_look": ("static", "sit_table_idle_look_around", 2),
    "sit_yawn": ("static", "sit_table_idle_yawn", 2),
    "stand_idle": ("static", "idle_neutral_01", 2),
    "walk": ("xy", "walk_neutral_01", 1),
    "sit_down": ("xyz", "sit_down_table_right", 1),
    "stand_up": ("xyz", "sit_stand_up_table_right", 1),
}
FOLDERS = {"static": "all_animations_max_motextr_static", "xy": "all_animations_max_motextr_xy",
           "xyz": "all_animations_max_motextr_xyz"}


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=path)
    for ob in list(bpy.data.objects):
        if ob.type not in {"ARMATURE", "MESH"}:
            bpy.data.objects.remove(ob)  # footstep and motion-extraction helpers
    return next(o for o in bpy.data.objects if o.type == "ARMATURE")


def export(path, animations, frame_step=1):
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", export_yup=True, export_apply=False,
        export_skins=True, export_morph=False, export_lights=False, export_cameras=False,
        export_animations=animations, export_animation_mode="ACTIONS", export_force_sampling=True,
        export_frame_step=frame_step, export_optimize_animation_size=True,
        export_image_format="AUTO", export_materials="EXPORT")


def avatar(name, collection="Adults"):
    folder = os.path.join(SRC, "Avatars", collection, name)
    load(os.path.join(folder, "Export", name + ".fbx")).animation_data_clear()
    textures = os.path.join(folder, "Textures")
    for image in bpy.data.images:
        candidate = os.path.join(textures, os.path.basename(image.filepath.replace("\\", "/")))
        if os.path.exists(candidate):  # specular maps are not shipped
            image.filepath = candidate
            image.reload()
            if image.size[0] > 1024:
                image.scale(1024, 1024)
    export(os.path.join(OUT, "people", name + ".glb"), animations=False)


def clip(clip_id, folder, source, step):
    for prefix in ("m", "f"):
        arm = load(os.path.join(SRC, "Animations", FOLDERS[folder], f"{prefix}_{source}.max.fbx"))
        arm.animation_data.action.name = clip_id
        export(os.path.join(OUT, "motion", f"{prefix}_{clip_id}.glb"), animations=True, frame_step=step)


os.makedirs(os.path.join(OUT, "people"), exist_ok=True)
os.makedirs(os.path.join(OUT, "motion"), exist_ok=True)
for name in AVATARS:
    avatar(name)
avatar("Business_Male_01", "Professions")
avatar("Business_Female_02", "Professions")
for clip_id, (folder, source, step) in CLIPS.items():
    clip(clip_id, folder, source, step)
