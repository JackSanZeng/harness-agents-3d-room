# -*- coding: utf-8 -*-
"""临时脚本：只建机器人，在它们面前摆一台相机渲一张近景，用来检查形象。
不碰户型，只用 build_house.py 里已有的机器人部分。

    blender -b --factory-startup --python blender/preview_bots.py -- --out xxx.png
"""
import os
import sys

import bpy
import math
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.join(os.path.dirname(HERE), "renders", "bots_preview.png")   # 默认落在项目的 renders/ 下
for i, a in enumerate(argv):
    if a == "--out":
        OUT = argv[i + 1]

# 复用 build_house.py 的建模逻辑，但它在 import 时会解析参数并建整个房子，
# 所以这里直接 import 它再清掉非机器人集合。
import build_house as BH

BH.build(2.8, anim="web")
BH.setup_render()
BH.setup_light(70, ambient=0.55, energy=1.1)

# 只留机器人，把户型和家具藏起来，避免挡住视线
for c in (BH.C_SHELL, BH.C_FURN, BH.C_ROOMS, BH.C_LABEL, BH.C_ENV):
    for o in list(c.all_objects):
        o.hide_render = True

bpy.context.scene.frame_set(1)

# 相机：正对书房那两排机器人（hp 的 8 个）
target = Vector((1.1, 2.7, 0.62))
cam_data = bpy.data.cameras.new("CamBots")
cam_data.lens = 55
cam = bpy.data.objects.new("CamBots", cam_data)
bpy.context.scene.collection.objects.link(cam)
cam.location = target + Vector((1.2, -4.2, 1.15))
cam.rotation_euler = (math.radians(84), 0, math.radians(16))
bpy.context.scene.camera = cam

s = bpy.context.scene
s.render.resolution_x, s.render.resolution_y = 1400, 900
s.eevee.taa_render_samples = 16
s.render.filepath = OUT
s.render.use_file_extension = True
bpy.ops.render.render(write_still=True)
print("PREVIEW WRITTEN:", OUT)
