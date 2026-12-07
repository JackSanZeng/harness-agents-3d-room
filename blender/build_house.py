# -*- coding: utf-8 -*-
"""
AI House —— 参数化户型生成器（Blender 无头运行）

    blender -b --factory-startup --python build_house.py -- [选项]

    --out DIR                渲染图输出目录，默认 ../renders
    --view top|cut|all|none  渲染哪个视角（默认 all）
    --save PATH              把完整墙高的模型另存为 .blend
    --save-cut PATH         另存一份墙体拦腰截断的“娃娃屋”版本（在 Blender 里直接看内部用）
    --samples N              Eevee 采样数，默认 24
    --glb-dir DIR            导出网页用的三份 glb 模型到该目录
    --video DIR              路线一：渲染 12 秒动画。默认输出帧序列到 DIR/frames
    --frames 1,144,288       配合 --video：只渲染这几帧当预览

户型尺寸都写在下面「户型」一段里，改数字后重跑即可重建。
坐标：+X 东（沿走廊方向）、+Y 北、+Z 向上，单位米。
"""
import argparse
import math
import os
import random
import sys
import warnings

import bpy
from mathutils import Euler, Vector

# ============================================================ 命令行参数


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="")
    ap.add_argument("--view", default="all", choices=["top", "cut", "all", "none"])
    ap.add_argument("--save", default="")
    ap.add_argument("--save-cut", default="")
    ap.add_argument("--glb-dir", default="")
    ap.add_argument("--video", default="")
    ap.add_argument("--frames", default="")
    ap.add_argument("--samples", type=int, default=24)
    return ap.parse_args(argv)


ARGS = parse_args()
HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.abspath(ARGS.out or os.path.join(HERE, "..", "renders"))
os.makedirs(OUT_DIR, exist_ok=True)

FONT_HEI = "C:/Windows/Fonts/simhei.ttf"
FONT_KAI = "C:/Windows/Fonts/simkai.ttf"
FULL = 99.0                      # 洞口高度填它 = 一直到墙顶

# ============================================================ 户型（单位：米）
# 走廊沿 +X 方向。
# 左侧（北，+Y）：小书房 → 厨房 → 餐厅 → 玩具房 → 次卧
# 右侧（南，-Y）：玄关 → 洗手间 → 客厅 → 主卧
T_EXT, T_INT = 0.20, 0.10          # 外墙 / 内墙厚度
DOOR_W, DOOR_H = 0.90, 2.10
WIN_SILL, WIN_HEAD = 0.90, 2.30

# 竖向墙线（x）：西外墙 | 书房/厨房 | 厨房/餐厅 | 餐厅/玩具房 | 玩具房/次卧 | 东外墙
X_W, X_SK, X_KD, X_DP, X_PB, X_E = 0.0, 2.4, 4.6, 7.0, 9.8, 12.8
# 玄关/洗手间 | 洗手间/客厅 | 客厅/主卧
X_EB, X_BL, X_LM = 1.2, 3.2, 8.4
# 横向墙线（y）：北外墙 | 走廊北墙 | 走廊南墙 | 南外墙
Y_N, Y_CN, Y_CS, Y_S = 4.7, 1.3, 0.0, -4.2
# 洗手间南墙 | 玄关南墙（入户门所在）
Y_B, Y_E = -2.5, -1.2

# 房间内表面范围：名称, x0, x1, y0, y1
R = {
    "study":    ("小书房", X_W + T_EXT / 2, X_SK - T_INT / 2, Y_CN + T_INT / 2, Y_N - T_EXT / 2),
    "kitchen":  ("厨房",   X_SK + T_INT / 2, X_KD - T_INT / 2, Y_CN + T_INT / 2, Y_N - T_EXT / 2),
    "dining":   ("餐厅",   X_KD + T_INT / 2, X_DP - T_INT / 2, Y_CN + T_INT / 2, Y_N - T_EXT / 2),
    "playroom": ("玩具房", X_DP + T_INT / 2, X_PB - T_INT / 2, Y_CN + T_INT / 2, Y_N - T_EXT / 2),
    "bedroom2": ("次卧",   X_PB + T_INT / 2, X_E - T_EXT / 2, Y_CN + T_INT / 2, Y_N - T_EXT / 2),
    "corridor": ("走廊",   X_W + T_EXT / 2, X_E - T_EXT / 2, Y_CS + T_INT / 2, Y_CN - T_INT / 2),
    "entry":    ("玄关",   X_W + T_EXT / 2, X_EB - T_INT / 2, Y_E + T_EXT / 2, Y_CS - T_INT / 2),
    "bath":     ("洗手间", X_EB + T_INT / 2, X_BL - T_INT / 2, Y_B + T_EXT / 2, Y_CS - T_INT / 2),
    "living":   ("客厅",   X_BL + T_INT / 2, X_LM - T_INT / 2, Y_S + T_EXT / 2, Y_CS - T_INT / 2),
    "master":   ("主卧",   X_LM + T_INT / 2, X_E - T_EXT / 2, Y_S + T_EXT / 2, Y_CS - T_INT / 2),
    "balcony1": ("小阳台", 5.20, 7.40, -5.50, Y_S - T_EXT / 2),     # 客厅南侧，挂“家和万事兴”
    "balcony2": ("阳台",   9.00, 12.80, -5.60, Y_S - T_EXT / 2),    # 主卧南侧，玻璃推拉门
}

# 房间标注：默认放房间中心；给元组 (文字, x, y, 字号) 时按指定位置
LABELS = {
    "study": 0.60, "kitchen": 0.60, "dining": 0.60, "playroom": 0.60, "bedroom2": 0.60,
    "corridor": ("走廊", 1.9, 0.65, 0.48),
    "entry": 0.34, "bath": 0.44, "living": 0.70, "master": 0.70,
    "balcony1": 0.46, "balcony2": 0.46,
}

FLOOR_MAT = {"kitchen": "floor_tile", "bath": "floor_tile", "entry": "floor_tile",
             "balcony1": "floor_balc", "balcony2": "floor_balc", "corridor": "floor_hall"}

TOY_COLORS = ["#E5533D", "#F2B233", "#4FA3D9", "#67B36B", "#9B6BC9", "#F07CA0"]
BOOK_COLORS = ["#B5495A", "#3F6E8C", "#C98B3A", "#5C8A5A", "#7B5EA7", "#8A6F55", "#2F4858"]

# ============================================================ 全局状态

WALL_H = 2.8
C_SHELL = C_FURN = C_LABEL = C_ENV = C_BOTS = C_ROOMS = None


class M:
    """材质集合，build() 时填充"""


# ============================================================ 小工具


def lin(h):
    """sRGB 十六进制 → 线性 RGB"""
    h = h.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def from_center(cx, cy, w, d):
    return (cx - w / 2, cy - d / 2, cx + w / 2, cy + d / 2)


def inset(r, d):
    return (r[0] + d, r[1] + d, r[2] - d, r[3] - d)


def strip(r, side, w):
    """矩形靠 side 一侧、宽 w 的条带"""
    x0, y0, x1, y1 = r
    return {"W": (x0, y0, x0 + w, y1), "E": (x1 - w, y0, x1, y1),
            "S": (x0, y0, x1, y0 + w), "N": (x0, y1 - w, x1, y1)}[side]


def cut(r, side, w):
    """矩形去掉靠 side 一侧宽 w 的条带后剩下的部分"""
    x0, y0, x1, y1 = r
    return {"W": (x0 + w, y0, x1, y1), "E": (x0, y0, x1 - w, y1),
            "S": (x0, y0 + w, x1, y1), "N": (x0, y0, x1, y1 - w)}[side]


def split(r, axis, n):
    """矩形沿某个轴等分成 n 份"""
    x0, y0, x1, y1 = r
    if axis == "x":
        w = (x1 - x0) / n
        return [(x0 + i * w, y0, x0 + (i + 1) * w, y1) for i in range(n)]
    h = (y1 - y0) / n
    return [(x0, y0 + i * h, x1, y0 + (i + 1) * h) for i in range(n)]


def corners(r):
    return ((r[0], r[1]), (r[2], r[1]), (r[0], r[3]), (r[2], r[3]))


OPP = {"W": "E", "E": "W", "N": "S", "S": "N"}

# ============================================================ 对象与材质

_CUBES, _CYLS, _ICOS = {}, {}, {}


def _mesh_for(m, kind="cube", n=16, top=None):
    """每种材质一个单位基本体网格，对象靠缩放变成各种尺寸（面数最省）。
    给 top 时，顶面单独用这个材质"""
    cache = {"cube": _CUBES, "cyl": _CYLS, "ico": _ICOS}[kind]
    key = (m.name, n, top.name if top else None)
    me = cache.get(key)
    if me is None:
        if kind == "cube":
            bpy.ops.mesh.primitive_cube_add(size=1.0)
        elif kind == "cyl":
            bpy.ops.mesh.primitive_cylinder_add(vertices=n, radius=0.5, depth=1.0)
        else:
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.5)
        me = bpy.context.active_object.data
        bpy.data.objects.remove(bpy.context.active_object, do_unlink=True)
        me.name = f"{kind}_{m.name}"
        me.materials.append(m)
        if top is not None:
            me.materials.append(top)
            for p in me.polygons:
                if p.normal.z > 0.5:
                    p.material_index = 1
        cache[key] = me
    return me


def B(name, x0, y0, z0, x1, y1, z1, m, c=None, top=None):
    """按包围盒建长方体"""
    o = bpy.data.objects.new(name, _mesh_for(m, top=top))
    o.scale = (x1 - x0, y1 - y0, z1 - z0)
    o.location = ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    (c or C_FURN).objects.link(o)
    return o


def C(name, cx, cy, z0, r, h, m, c=None, n=16):
    """圆柱：底面圆心 (cx, cy, z0)"""
    o = bpy.data.objects.new(name, _mesh_for(m, "cyl", n))
    o.scale = (2 * r, 2 * r, h)
    o.location = (cx, cy, z0 + h / 2)
    (c or C_FURN).objects.link(o)
    return o


def S(name, cx, cy, z, r, m, c=None):
    """低面数球：球心 (cx, cy, z)"""
    o = bpy.data.objects.new(name, _mesh_for(m, "ico"))
    o.scale = (2 * r, 2 * r, 2 * r)
    o.location = (cx, cy, z)
    (c or C_FURN).objects.link(o)
    return o


def bb(name, r, z0, z1, m):
    """家具用：按矩形 (x0, y0, x1, y1) 和高度范围建长方体"""
    return B(name, r[0], r[1], z0, r[2], r[3], z1, m, C_FURN)


def _seg(name, axis, c, s, e, depth, z0, z1, m, coll, top=None):
    """沿墙线的构件：axis='x' 时沿 X、位于 y=c；axis='y' 时沿 Y、位于 x=c"""
    if e - s < 1e-4 or z1 - z0 < 1e-4:
        return None
    if axis == "x":
        return B(name, s, c - depth / 2, z0, e, c + depth / 2, z1, m, coll, top)
    return B(name, c - depth / 2, s, z0, c + depth / 2, e, z1, m, coll, top)


def _use_nodes(block):
    """5.x 里设 use_nodes 会报弃用警告（6.0 起默认开启），先压掉免得刷日志"""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", DeprecationWarning)
        block.use_nodes = True


def _mat(name, c, rough=0.8, metallic=0.0, alpha=1.0, emit=None, strength=0.0, no_shadow=False):
    """no_shadow=True：材质不投影子（阴影光线直接透过），给悬空的文字标注用"""
    m = bpy.data.materials.new(name)
    _use_nodes(m)
    b = m.node_tree.nodes.get("Principled BSDF")

    def setin(key, value):
        if key in b.inputs:
            b.inputs[key].default_value = value

    setin("Base Color", (*lin(c), 1.0))
    m.diffuse_color = (*lin(c), alpha)         # 视口“实体”模式显示用的颜色
    setin("Roughness", rough)
    setin("Metallic", metallic)
    if alpha < 1.0:
        setin("Alpha", alpha)
        if hasattr(m, "surface_render_method"):
            m.surface_render_method = 'BLENDED'
        else:
            m.blend_method = 'BLEND'
    if emit:
        setin("Emission Color", (*lin(emit), 1.0))
        setin("Emission Strength", strength)
    if no_shadow:
        nodes, links = m.node_tree.nodes, m.node_tree.links
        out = nodes.get("Material Output")
        surface = out.inputs["Surface"].links[0].from_socket
        light_path = nodes.new("ShaderNodeLightPath")
        clear = nodes.new("ShaderNodeBsdfTransparent")
        mix = nodes.new("ShaderNodeMixShader")
        links.new(light_path.outputs["Is Shadow Ray"], mix.inputs["Fac"])
        links.new(surface, mix.inputs[1])
        links.new(clear.outputs["BSDF"], mix.inputs[2])
        links.new(mix.outputs["Shader"], out.inputs["Surface"])
        if hasattr(m, "use_transparent_shadow"):
            m.use_transparent_shadow = True
    return m


def make_materials():
    spec = {
        "wall":         dict(c="#F1EBDF", rough=0.9),
        "wall_top":     dict(c="#57524B", rough=0.9),      # 墙顶：俯视图和剖切图里当“截面”看
        "floor_wood":   dict(c="#CD9F6C", rough=0.7),
        "floor_hall":   dict(c="#C2925F", rough=0.7),
        "floor_tile":   dict(c="#E3E5E6", rough=0.5),
        "floor_balc":   dict(c="#C7CBCF", rough=0.8),
        "slab":         dict(c="#9A9893", rough=0.9),
        "ground":       dict(c="#CBDCBF", rough=1.0),
        "frame":        dict(c="#F8F8F6", rough=0.5),
        "door":         dict(c="#8B5A33", rough=0.6),
        "door_entry":   dict(c="#6D5350", rough=0.5, metallic=0.3),
        "glass":        dict(c="#A6D8EC", rough=0.1, alpha=0.32),
        "wood":         dict(c="#A9744B", rough=0.7),
        "wood_dark":    dict(c="#6B452B", rough=0.7),
        "white":        dict(c="#F6F6F4", rough=0.6),
        "dark":         dict(c="#2C2C2E", rough=0.5),
        "metal":        dict(c="#B8BCC0", rough=0.3, metallic=0.8),
        "screen":       dict(c="#8FD0FF", rough=0.3, emit="#8FD0FF", strength=1.0),
        "eye":          dict(c="#4FF3FF", rough=0.3, emit="#4FF3FF", strength=3.0),
        "dash":         dict(c="#BFE9FF", rough=0.3, emit="#9FD8FF", strength=1.6),
        "rug_zone":     dict(c="#B7C7DA", rough=1.0),
        "sofa":         dict(c="#DEA65C", rough=0.9),
        "sofa_light":   dict(c="#ECC488", rough=0.9),
        "sofa_dark":    dict(c="#B9853F", rough=0.9),
        "rug":          dict(c="#EADFCB", rough=1.0),
        "rug_pink":     dict(c="#F1C3CE", rough=1.0),
        "blanket_blue": dict(c="#6E90BF", rough=0.9),
        "blanket_green": dict(c="#86B77A", rough=0.9),
        "pillow":       dict(c="#FBFBF9", rough=0.9),
        "cabinet":      dict(c="#EDE8DF", rough=0.7),
        "counter":      dict(c="#F0EDE6", rough=0.7),
        "countertop":   dict(c="#565B60", rough=0.4),
        "fridge":       dict(c="#D9DCDE", rough=0.35, metallic=0.2),
        "parapet":      dict(c="#E6E1D6", rough=0.9),
        "pot":          dict(c="#B5654A", rough=0.9),
        "leaf":         dict(c="#5FA45C", rough=0.9),
        "leaf_dark":    dict(c="#3F7A40", rough=0.9),
        "label":        dict(c="#22304A", rough=0.8, no_shadow=True),
        "plaque_frame": dict(c="#5B2C1E", rough=0.6),
        "plaque_board": dict(c="#F8F2E4", rough=0.8),
        "plaque_text":  dict(c="#C01E28", rough=0.6),
    }
    for k, kw in spec.items():
        setattr(M, k, _mat("M_" + k, **kw))
    M.toys = [_mat(f"M_toy{i}", c=col, rough=0.6) for i, col in enumerate(TOY_COLORS)]
    M.books = [_mat(f"M_book{i}", c=col, rough=0.8) for i, col in enumerate(BOOK_COLORS)]


_FONTS = {}


def text_obj(name, s, x, y, z, size, m, rot=(0, 0, 0), font_path=FONT_HEI):
    """文字对象。默认平躺在 XY 平面、从上往下看是正的"""
    if font_path not in _FONTS:
        _FONTS[font_path] = bpy.data.fonts.load(font_path)
    cu = bpy.data.curves.new(name, type='FONT')
    cu.body = s
    cu.font = _FONTS[font_path]
    cu.size = size
    cu.align_x = 'CENTER'
    cu.align_y = 'CENTER'
    cu.materials.append(m)
    o = bpy.data.objects.new(name, cu)
    o.location = (x, y, z)
    o.rotation_euler = rot
    o.visible_shadow = False
    C_LABEL.objects.link(o)
    return o


# ============================================================ 主体：楼板、墙体、门窗


def slab_and_floors():
    # 底板按房子的实际轮廓拼：入户门和洗手间以外的那块西南角不属于这套房子
    for i, (x0, y0, x1, y1) in enumerate([
        (X_W - 0.1, Y_E - 0.2, X_BL - 0.05, Y_N + 0.1),   # 西段：书房、厨房、走廊、玄关
        (X_EB - 0.05, Y_B - 0.2, X_BL + 0.05, Y_E),       # 洗手间
        (X_BL - 0.05, Y_S - 0.2, X_E + 0.1, Y_N + 0.1),   # 东段：客厅、主卧和北侧各房间
        (5.1, -5.65, 7.5, Y_S),                            # 小阳台
        (8.9, -5.75, X_E + 0.1, Y_S),                      # 主卧阳台
    ]):
        B(f"Slab_{i}", x0, y0, -0.32, x1, y1, -0.05, M.slab, C_SHELL)
    for key, (_, x0, x1, y0, y1) in R.items():
        m = getattr(M, FLOOR_MAT.get(key, "floor_wood"))
        B(f"Floor_{key}", x0, y0, -0.05, x1, y1, 0.0, m, C_SHELL)


def wall(tag, axis, c, a0, a1, t, openings=()):
    """墙。axis='x'：沿 X、位于 y=c；axis='y'：沿 Y、位于 x=c；a0→a1 为走向，t 为墙厚。
    openings：(起始, 宽, 下沿高, 上沿高)，上沿填 FULL 表示通到墙顶"""
    def piece(suffix, s, e, z0, z1):
        _seg(f"Wall_{tag}_{suffix}", axis, c, s, e, t, max(z0, -0.05), min(z1, WALL_H),
             M.wall, C_SHELL, top=M.wall_top)

    cur = a0
    for i, (a, w, z0, z1) in enumerate(sorted(openings)):
        piece(f"{i}L", cur, a, -0.05, WALL_H)
        piece(f"{i}S", a, a + w, -0.05, z0)          # 窗台 / 门槛
        piece(f"{i}T", a, a + w, z1, WALL_H)         # 门楣 / 窗楣
        cur = a + w
    piece("E", cur, a1, -0.05, WALL_H)


def window(tag, axis, c, a, w, t, z0=WIN_SILL, z1=WIN_HEAD, mullions=1):
    z1 = min(z1, WALL_H)
    f = 0.06
    _seg(f"Win_{tag}_B", axis, c, a, a + w, t * 0.5, z0, z0 + f, M.frame, C_SHELL)
    _seg(f"Win_{tag}_T", axis, c, a, a + w, t * 0.5, z1 - f, z1, M.frame, C_SHELL)
    _seg(f"Win_{tag}_L", axis, c, a, a + f, t * 0.5, z0, z1, M.frame, C_SHELL)
    _seg(f"Win_{tag}_R", axis, c, a + w - f, a + w, t * 0.5, z0, z1, M.frame, C_SHELL)
    for k in range(1, mullions + 1):
        p = a + w * k / (mullions + 1)
        _seg(f"Win_{tag}_M{k}", axis, c, p - f / 2, p + f / 2, t * 0.5, z0, z1, M.frame, C_SHELL)
    _seg(f"Win_{tag}_G", axis, c, a + f, a + w - f, 0.02, z0 + f, z1 - f, M.glass, C_SHELL)


def door(tag, axis, c, a, w, t, hinge, swing, angle=80.0, m=None):
    """平开门。hinge='L'/'R' 铰链在洞口起始端/末端；swing=+1/-1 门扇开向墙法线的正向/负向
    （沿 X 的墙法线为 +Y，沿 Y 的墙法线为 -X）"""
    m = m or M.door
    z1 = min(DOOR_H, WALL_H)
    f = 0.05
    for suffix, s, e in (("L", a, a + f), ("R", a + w - f, a + w)):
        _seg(f"DoorFrame_{tag}_{suffix}", axis, c, s, e, t + 0.02, 0, z1, M.frame, C_SHELL)
    _seg(f"DoorFrame_{tag}_T", axis, c, a, a + w, t + 0.02, z1 - f, z1, M.frame, C_SHELL)
    # 门扇：局部坐标里铰链在原点、门扇沿 +X 展开，再整体旋转到开启角度
    u = Vector((1, 0)) if axis == "x" else Vector((0, 1))
    n = Vector((-u.y, u.x))
    lw, lt, lh = w - 2 * f - 0.01, 0.04, z1 - f - 0.02
    rad = math.radians(angle)
    d = (u if hinge == "L" else -u) * math.cos(rad) + n * swing * math.sin(rad)
    origin = Vector((a, c)) if axis == "x" else Vector((c, a))
    hinge_pt = origin + u * (f if hinge == "L" else w - f)
    ctr = hinge_pt + d * (lw / 2)
    o = bpy.data.objects.new(f"Door_{tag}", _mesh_for(m))
    o.scale = (lw, lt, lh)
    o.location = (ctr.x, ctr.y, lh / 2)
    o.rotation_euler = (0, 0, math.atan2(d.y, d.x))
    C_SHELL.objects.link(o)


def sliding(tag, axis, c, a, w, t, z1):
    """双扇推拉门（玻璃）"""
    z1 = min(z1, WALL_H)
    f = 0.05
    _seg(f"Slide_{tag}_L", axis, c, a, a + f, t * 0.6, 0, z1, M.frame, C_SHELL)
    _seg(f"Slide_{tag}_R", axis, c, a + w - f, a + w, t * 0.6, 0, z1, M.frame, C_SHELL)
    _seg(f"Slide_{tag}_T", axis, c, a, a + w, t * 0.6, z1 - f, z1, M.frame, C_SHELL)
    _seg(f"Slide_{tag}_B", axis, c, a, a + w, t * 0.6, 0, 0.02, M.frame, C_SHELL)
    pw = w / 2
    for i in range(2):
        s = a + i * pw - (0.025 if i else 0)
        e = s + pw + 0.05
        cc = c + (0.03 if i == 0 else -0.03)          # 内外两轨错开
        _seg(f"Slide_{tag}_P{i}L", axis, cc, s, s + f, 0.04, 0.02, z1 - f, M.frame, C_SHELL)
        _seg(f"Slide_{tag}_P{i}R", axis, cc, e - f, e, 0.04, 0.02, z1 - f, M.frame, C_SHELL)
        _seg(f"Slide_{tag}_P{i}T", axis, cc, s, e, 0.04, z1 - 2 * f, z1 - f, M.frame, C_SHELL)
        _seg(f"Slide_{tag}_P{i}B", axis, cc, s, e, 0.04, 0.02, 0.02 + f, M.frame, C_SHELL)
        _seg(f"Slide_{tag}_P{i}G", axis, cc, s + f, e - f, 0.015, 0.02 + f, z1 - 2 * f, M.glass, C_SHELL)


def walls():
    # ---- 外墙
    wall("N", "x", Y_N, X_W - 0.1, X_E + 0.1, T_EXT,
         [(0.7, 1.3, WIN_SILL, WIN_HEAD), (2.9, 1.2, WIN_SILL, WIN_HEAD), (5.1, 1.4, WIN_SILL, WIN_HEAD),
          (7.6, 1.6, WIN_SILL, WIN_HEAD), (10.5, 1.6, WIN_SILL, WIN_HEAD)])
    wall("W", "y", X_W, Y_E - 0.1, Y_N + 0.1, T_EXT, [(2.2, 1.4, WIN_SILL, WIN_HEAD)])
    wall("E", "y", X_E, Y_S - 0.1, Y_N + 0.1, T_EXT, [(2.2, 1.4, WIN_SILL, WIN_HEAD)])
    wall("S", "x", Y_S, X_BL - 0.05, X_E + 0.1, T_EXT, [(5.5, 1.6, 0, 2.3), (9.4, 2.4, 0, 2.3)])
    wall("S", "x", Y_B, X_EB - 0.05, X_BL + 0.05, T_EXT, [(1.7, 0.8, 1.5, 2.2)])
    wall("S", "x", Y_E, X_W - 0.1, X_EB + 0.05, T_EXT, [(0.2, DOOR_W, 0, DOOR_H)])
    # ---- 内墙
    wall("I", "y", X_EB, Y_E - 0.1, Y_CS + 0.05, T_INT)
    wall("I", "y", X_BL, Y_B - 0.1, Y_CS + 0.05, T_INT)
    wall("I", "x", Y_CS, X_EB - 0.05, X_E + 0.1, T_INT,
         [(1.5, DOOR_W, 0, DOOR_H), (3.6, 4.5, 0, FULL), (8.6, DOOR_W, 0, DOOR_H)])
    wall("I", "x", Y_CN, X_W - 0.1, X_E + 0.1, T_INT,
         [(0.2, DOOR_W, 0, DOOR_H), (5.0, 1.6, 0, FULL), (8.0, DOOR_W, 0, DOOR_H), (11.6, DOOR_W, 0, DOOR_H)])
    wall("I", "y", X_SK, Y_CN, Y_N, T_INT)
    wall("I", "y", X_KD, Y_CN, Y_N, T_INT, [(1.65, 1.5, 0, 2.1)])
    wall("I", "y", X_DP, Y_CN, Y_N, T_INT)
    wall("I", "y", X_PB, Y_CN, Y_N, T_INT)
    wall("I", "y", X_LM, Y_S, Y_CS, T_INT)
    # ---- 小阳台：三面实墙
    wall("B1", "y", 5.15, -5.6, Y_S, T_INT)
    wall("B1", "y", 7.45, -5.6, Y_S, T_INT)
    wall("B1", "x", -5.55, 5.1, 7.5, T_INT)
    # ---- 主卧阳台：矮墙 + 木扶手
    p = 1.10
    B("Parapet_S", 8.9, -5.7, -0.05, 12.95, -5.6, p, M.parapet, C_SHELL)
    B("Parapet_W", 8.9, -5.6, -0.05, 9.0, Y_S, p, M.parapet, C_SHELL)
    B("Parapet_E", 12.85, -5.6, -0.05, 12.95, Y_S, p, M.parapet, C_SHELL)
    B("Rail_S", 8.88, -5.72, p, 12.97, -5.58, p + 0.05, M.wood, C_SHELL)
    B("Rail_W", 8.88, -5.6, p, 9.02, Y_S, p + 0.05, M.wood, C_SHELL)
    B("Rail_E", 12.83, -5.6, p, 12.97, Y_S, p + 0.05, M.wood, C_SHELL)


def doors_and_windows():
    # ---- 窗
    for tag, a, w in (("study", 0.7, 1.3), ("kitchen", 2.9, 1.2), ("dining", 5.1, 1.4),
                      ("playroom", 7.6, 1.6), ("bed2", 10.5, 1.6)):
        window(tag, "x", Y_N, a, w, T_EXT)
    window("study_W", "y", X_W, 2.2, 1.4, T_EXT)
    window("bed2_E", "y", X_E, 2.2, 1.4, T_EXT)
    window("bath", "x", Y_B, 1.7, 0.8, T_EXT, z0=1.5, z1=2.2, mullions=0)
    # ---- 平开门（都往房间里开）
    door("entry", "x", Y_E, 0.2, DOOR_W, T_EXT, "L", +1, m=M.door_entry)
    door("study", "x", Y_CN, 0.2, DOOR_W, T_INT, "R", +1)
    door("bath", "x", Y_CS, 1.5, DOOR_W, T_INT, "L", -1)
    door("playroom", "x", Y_CN, 8.0, DOOR_W, T_INT, "R", +1)
    door("bedroom2", "x", Y_CN, 11.6, DOOR_W, T_INT, "R", +1)
    door("master", "x", Y_CS, 8.6, DOOR_W, T_INT, "L", -1)
    # ---- 推拉门
    sliding("kitchen", "y", X_KD, 1.65, 1.5, T_INT, 2.1)
    sliding("living_balcony", "x", Y_S, 5.5, 1.6, T_EXT, 2.3)
    sliding("master_balcony", "x", Y_S, 9.4, 2.4, T_EXT, 2.3)


# ============================================================ 家具


def table(tag, r, h, m=None):
    """桌子。返回建出来的所有部件，调用方可以接着给它们打标记"""
    m = m or M.wood
    parts = [bb(tag + "_top", r, h - 0.04, h, m)]
    for i, (lx, ly) in enumerate(corners(inset(r, 0.05))):
        parts.append(B(f"{tag}_leg{i}", lx - 0.025, ly - 0.025, 0, lx + 0.025, ly + 0.025, h - 0.04, m))
    return parts


def mark_computer(objs, machine):
    """把一组家具标成某台电脑。网页端点击它们会打开这台电脑的面板"""
    for o in objs:
        o["computer"] = machine


def chair(tag, cx, cy, facing, m=None):
    """facing = 坐着的人朝向"""
    m = m or M.wood
    r = from_center(cx, cy, 0.42, 0.42)
    bb(tag + "_seat", r, 0.40, 0.45, m)
    bb(tag + "_back", strip(r, OPP[facing], 0.05), 0.45, 0.88, m)
    for i, (lx, ly) in enumerate(corners(inset(r, 0.03))):
        B(f"{tag}_leg{i}", lx - 0.02, ly - 0.02, 0, lx + 0.02, ly + 0.02, 0.40, m)


def sofa(tag, r, back="W"):
    bb(tag + "_base", r, 0.06, 0.40, M.sofa_dark)
    bb(tag + "_back", strip(r, back, 0.22), 0.06, 0.92, M.sofa)
    inner = cut(r, back, 0.22)
    long_axis = "y" if back in "WE" else "x"
    s0, s1 = ("S", "N") if long_axis == "y" else ("W", "E")
    bb(tag + "_arm0", strip(inner, s0, 0.17), 0.06, 0.62, M.sofa)
    bb(tag + "_arm1", strip(inner, s1, 0.17), 0.06, 0.62, M.sofa)
    seat = cut(cut(inner, s0, 0.17), s1, 0.17)
    bb(tag + "_seat", seat, 0.40, 0.50, M.sofa_light)
    for i, cr in enumerate(split(seat, long_axis, 3)):
        bb(tag + f"_cushion{i}", inset(cr, 0.015), 0.50, 0.58, M.sofa_light)
    for i, cr in enumerate(split(strip(inner, back, 0.12), long_axis, 3)):
        bb(tag + f"_backcushion{i}", inset(cr, 0.015), 0.50, 0.90, M.sofa_light)


def monitor(tag, cx, cy, facing, w=0.62, h=0.37, z=0.74):
    """显示器。facing = 屏幕朝向"""
    bb(tag + "_base", from_center(cx, cy, 0.26, 0.18), z, z + 0.02, M.dark)
    bb(tag + "_neck", from_center(cx, cy, 0.05, 0.04), z, z + 0.30, M.dark)
    scr = from_center(cx, cy, w, 0.035) if facing in "NS" else from_center(cx, cy, 0.035, w)
    bb(tag + "_screen", scr, z + 0.10, z + 0.10 + h, M.screen)


def bed(tag, r, head="N", blanket=None):
    blanket = blanket or M.blanket_blue
    bb(tag + "_frame", r, 0.22, 0.38, M.wood_dark)
    bb(tag + "_head", strip(r, head, 0.08), 0.0, 1.05, M.wood_dark)
    inner = cut(r, head, 0.08)
    bb(tag + "_mattress", inner, 0.38, 0.58, M.white)
    long_axis = "y" if head in "NS" else "x"
    body = cut(inner, head, 0.5)
    length = (body[3] - body[1]) if long_axis == "y" else (body[2] - body[0])
    bb(tag + "_blanket", strip(body, OPP[head], 0.62 * length), 0.58, 0.65, blanket)
    for i, pr in enumerate(split(strip(inner, head, 0.42), "x" if long_axis == "y" else "y", 2)):
        bb(tag + f"_pillow{i}", inset(pr, 0.07), 0.58, 0.70, M.pillow)


def counter(tag, r):
    bb(tag + "_cab", r, 0.08, 0.82, M.counter)
    bb(tag + "_top", inset(r, -0.015), 0.82, 0.86, M.countertop)


def bookshelf(tag, r, h, open_side, rng):
    """开放面朝 open_side 的书架"""
    t = 0.03
    bb(tag + "_back", strip(r, OPP[open_side], t), 0, h, M.wood_dark)
    long_axis = "x" if r[2] - r[0] >= r[3] - r[1] else "y"
    s0, s1 = ("W", "E") if long_axis == "x" else ("S", "N")
    bb(tag + "_side0", strip(r, s0, t), 0, h, M.wood_dark)
    bb(tag + "_side1", strip(r, s1, t), 0, h, M.wood_dark)
    inner = cut(cut(r, s0, t), s1, t)
    n = 4
    gap = h / n
    for k in range(n + 1):
        bb(f"{tag}_shelf{k}", inner, min(k * gap, h - t), min(k * gap, h - t) + t, M.wood_dark)
    start = (r[0] if long_axis == "x" else r[1]) + t
    avail = ((r[2] - r[0]) if long_axis == "x" else (r[3] - r[1])) - 2 * t
    for k in range(n):
        zs, zm = k * gap + t, (k + 1) * gap
        pos, limit, i = 0.0, avail * rng.uniform(0.5, 0.9), 0
        while pos < limit:
            bw = rng.uniform(0.025, 0.06)
            bh = rng.uniform(0.6, 0.92) * (zm - zs)
            a = start + pos
            if long_axis == "x":
                br = (a, r[1] + 0.03, a + bw - 0.004, r[3] - 0.03)
            else:
                br = (r[0] + 0.03, a, r[2] - 0.03, a + bw - 0.004)
            bb(f"{tag}_book{k}_{i}", br, zs, zs + bh, rng.choice(M.books))
            pos += bw
            i += 1


def toy_shelf(tag, r, rng):
    """矮玩具柜，上下两层，格子里放彩色收纳箱"""
    h, t = 1.0, 0.03
    bb(tag + "_back", strip(r, "N", t), 0, h, M.white)
    bb(tag + "_side0", strip(r, "W", t), 0, h, M.white)
    bb(tag + "_side1", strip(r, "E", t), 0, h, M.white)
    inner = cut(cut(r, "W", t), "E", t)
    for k, z in enumerate((0.0, 0.5)):
        bb(f"{tag}_shelf{k}", inner, z, z + t, M.white)
    bb(tag + "_top", r, h - t, h, M.white)
    for lvl, (z0, z1) in enumerate(((t, 0.5), (0.5 + t, h - t))):
        for i, cr in enumerate(split(cut(inner, "N", t), "x", 3)):
            bb(f"{tag}_bin{lvl}{i}", inset(cr, 0.035), z0 + 0.005, z1 - 0.02, rng.choice(M.toys))


def plant(tag, cx, cy, s=1.0):
    C(tag + "_pot", cx, cy, 0, 0.16 * s, 0.32 * s, M.pot)
    C(tag + "_stem", cx, cy, 0.3 * s, 0.025 * s, 0.5 * s, M.leaf_dark, n=8)
    S(tag + "_leaf0", cx, cy, 0.78 * s, 0.30 * s, M.leaf)
    S(tag + "_leaf1", cx + 0.14 * s, cy - 0.1 * s, 0.6 * s, 0.18 * s, M.leaf)


def plaque(text, cx, y, zc, w=1.8, h=0.64):
    """挂在朝北的墙面（墙面在 y）上的牌匾，画面朝 +Y"""
    bb("plaque_frame", (cx - w / 2, y, cx + w / 2, y + 0.05), zc - h / 2, zc + h / 2, M.plaque_frame)
    bb("plaque_board", (cx - w / 2 + 0.07, y + 0.05, cx + w / 2 - 0.07, y + 0.056),
       zc - h / 2 + 0.07, zc + h / 2 - 0.07, M.plaque_board)
    text_obj("plaque_text", text, cx, y + 0.065, zc, 0.36, M.plaque_text,
             rot=(math.radians(90), 0, math.radians(180)), font_path=FONT_KAI)


def furniture():
    rng = random.Random(11)
    tall = lambda h: min(h, WALL_H - 0.05)      # 剖切预览时，高家具跟着墙一起压低

    # ---- 小书房：HP 办公电脑，两排各 4 个机器人，都面朝南
    bb("study_zone", (0.12, 1.95, 2.33, 4.58), 0, 0.012, M.rug_zone)
    mark_computer(table("desk_hp1", (0.14, 3.6, 2.31, 4.2), 0.46), "hp")
    mark_computer(table("desk_hp2", (0.14, 2.2, 2.31, 2.8), 0.46), "hp")
    mark_computer(table("study_side", (1.72, 1.45, 2.31, 1.95), 0.6), "hp")
    for name, r, z0, z1, m in (("hp_base", (1.8, 1.55, 2.22, 1.82), 0.6, 0.615, M.dark),      # HP 笔记本
                               ("hp_lid", (1.8, 1.55, 2.22, 1.57), 0.615, 0.9, M.dark),
                               ("hp_screen", (1.81, 1.572, 2.21, 1.575), 0.63, 0.88, M.screen)):
        mark_computer([bb(name, r, z0, z1, m)], "hp")
    bb("hp_led", (1.82, 1.822, 2.0, 1.826), 0.6, 0.604, M.eye)

    # ---- 厨房
    kx0, kx1, ky0, ky1 = R["kitchen"][1:]
    counter("k_n", (kx0, ky1 - 0.65, kx1, ky1))
    counter("k_w", (kx0, 2.15, kx0 + 0.62, ky1 - 0.65))
    bb("k_sink", (3.45, 4.1, 4.1, 4.52), 0.80, 0.868, M.metal)
    C("k_faucet", 3.78, 4.57, 0.86, 0.018, 0.26, M.metal)
    bb("k_stove", (2.62, 4.02, 3.28, 4.56), 0.86, 0.875, M.dark)
    for i, (bx, by) in enumerate(((2.78, 4.18), (3.12, 4.18), (2.78, 4.42), (3.12, 4.42))):
        C(f"k_burner{i}", bx, by, 0.875, 0.085, 0.012, M.metal)
    bb("k_fridge", (kx0, ky0, kx0 + 0.7, ky0 + 0.7), 0, tall(1.85), M.fridge)

    # ---- 餐厅
    table("dine_table", (5.3, 2.3, 6.6, 3.3), 0.75)
    for i, (cx, cy, f) in enumerate(((5.65, 3.62, "S"), (6.25, 3.62, "S"), (5.65, 1.98, "N"),
                                     (6.25, 1.98, "N"), (4.98, 2.8, "E"), (6.92, 2.8, "W"))):
        chair(f"dine_chair{i}", cx, cy, f)

    # ---- 玩具房
    bb("play_rug", (7.45, 1.9, 9.35, 3.9), 0, 0.015, M.rug_pink)
    toy_shelf("play_shelf", (7.5, 4.18, 9.3, 4.58), rng)
    table("play_table", (7.35, 2.9, 8.0, 3.55), 0.5, M.white)
    for i, (sx, sy) in enumerate(((7.67, 2.55), (7.67, 3.9))):
        bb(f"play_stool{i}", from_center(sx, sy, 0.28, 0.28), 0, 0.3, rng.choice(M.toys))
    for i in range(10):
        s = rng.uniform(0.1, 0.16)
        cx, cy = rng.uniform(8.35, 9.2), rng.uniform(2.3, 3.7)
        B(f"play_block{i}", cx - s / 2, cy - s / 2, 0.015, cx + s / 2, cy + s / 2, 0.015 + s, rng.choice(M.toys))

    # ---- 次卧
    bed("bed2", (11.45, 2.5, 12.65, 4.55), "N", M.blanket_green)
    table("bed2_desk", (9.9, 1.9, 10.5, 3.1), 0.74)
    chair("bed2_chair", 10.85, 2.5, "W")
    monitor("bed2_mon", 10.22, 2.5, "E")
    bb("bed2_wardrobe", (9.9, 1.4, 11.2, 1.95), 0, tall(2.2), M.cabinet)

    # ---- 洗手间
    bb("bath_vanity", (2.65, -1.65, 3.13, -0.75), 0, 0.80, M.cabinet)
    bb("bath_basin", (2.72, -1.5, 3.06, -1.3), 0.80, 0.86, M.white)
    bb("bath_tank", (1.35, -2.38, 1.85, -2.2), 0.3, 0.76, M.white)
    C("bath_bowl", 1.6, -2.0, 0, 0.19, 0.40, M.white, n=12)
    bb("bath_seat", (1.42, -2.2, 1.78, -1.8), 0.40, 0.44, M.white)
    bb("bath_tray", (2.1, -2.38, 3.13, -1.75), 0, 0.05, M.white)
    B("bath_glass", 2.1, -1.77, 0, 3.13, -1.75, min(2.0, WALL_H), M.glass, C_FURN)

    # ---- 玄关
    bb("entry_cab", (0.85, -1.0, 1.13, -0.2), 0, 1.0, M.cabinet)

    # ---- 客厅：北边（走廊口南侧）是两台电脑的 AI 工位，南边沙发朝东看总览大屏
    bb("liv_rug", (4.3, -3.95, 7.6, -1.35), 0, 0.015, M.rug)
    sofa("liv_sofa", (4.45, -3.75, 5.3, -1.6), "W")
    table("liv_table", (5.9, -3.05, 6.9, -2.3), 0.42)
    plant("liv_plant", 7.95, -3.85)
    bb("liv_tvcab", (7.9, -3.4, 8.33, -1.3), 0.05, 0.48, M.wood_dark)
    bb("liv_screen_bezel", (8.26, -3.3, 8.32, -1.45), 0.52, 1.36, M.dark)
    dash = bb("liv_screen", (8.255, -3.25, 8.262, -1.5), 0.57, 1.31, M.dash)
    dash["role"] = "dashboard"
    for i in range(len(AGENTS)):                 # 大屏上的进度条，一根对应一个 AI
        length = 0.16 + 0.26 * ((i * 5) % 7) / 6
        z = 0.63 + i * 0.085
        bb(f"liv_bar{i}", (8.247, -3.2, 8.256, -3.2 + length), z, z + 0.035, theme_mat(AGENTS[i]))
    # ---- 客厅的 AI 工位：两张矮桌，位置先这样摆，等你确认后再调
    bb("liv_zone", (4.0, -1.32, 8.15, -0.08), 0, 0.012, M.rug_zone)
    mark_computer(table("desk_mac", (4.0, -1.03, 5.6, -0.43), 0.46), "mac")
    mark_computer(table("desk_think", (5.75, -1.03, 8.09, -0.43), 0.46), "think")
    for name, r, z0, z1, m in (("mac_box", (5.36, -0.96, 5.54, -0.78), 0.46, 0.51, M.metal),       # Mac mini
                               ("mac_led", (5.38, -0.962, 5.52, -0.958), 0.475, 0.495, M.eye),
                               ("think_base", (5.84, -0.99, 6.06, -0.80), 0.46, 0.472, M.dark),    # ThinkBook
                               ("think_lid", (5.84, -0.815, 6.06, -0.80), 0.472, 0.63, M.dark),
                               ("think_led", (5.87, -0.8175, 6.03, -0.8155), 0.50, 0.52, M.eye)):
        mark_computer([bb(name, r, z0, z1, m)], name.split("_")[0])

    # ---- 所有机器人生成到各自的工位上
    for i, agent in enumerate(AGENTS):
        key, x, y = agent[0], *bot_spot(i)
        make_bot(key, agent[1], agent[2], agent[3], x, y)
        C(f"stool_{key}", x, y + 0.03, 0, 0.12, 0.34, M.dark)
        bb(f"keyboard_{key}", (x - 0.13, y - 0.67, x + 0.13, y - 0.46), 0.46, 0.475, M.dark)
    for kind, text, x, y, z in (("mac", "Mac mini", 4.8, -0.73, 0.56), ("think", "ThinkBook", 6.92, -0.73, 0.56),
                                ("hp", "HP 办公电脑", 2.03, 1.5, 1.12)):
        o = empty(f"Tag_{kind}", (x, y, z), C_BOTS, size=0.05)
        o["label"], o["kind"] = text, "machine"

    # ---- 客厅小阳台
    plaque("家和万事兴", 6.3, -5.5, min(1.6, WALL_H - 0.45))
    plant("b1_plant0", 5.55, -5.15, 0.9)
    plant("b1_plant1", 7.05, -5.15, 0.9)
    table("b1_table", (6.1, -5.2, 6.5, -4.8), 0.45)
    bb("b1_stool0", (5.7, -5.1, 5.95, -4.85), 0, 0.42, M.wood)
    bb("b1_stool1", (6.65, -5.1, 6.9, -4.85), 0, 0.42, M.wood)

    # ---- 主卧
    bed("master_bed", (10.45, -2.95, 12.65, -1.15), "E", M.blanket_blue)
    bb("master_nightstand0", (12.22, -0.98, 12.66, -0.6), 0, 0.5, M.wood_dark)
    bb("master_nightstand1", (12.22, -3.5, 12.66, -3.12), 0, 0.5, M.wood_dark)
    bb("master_wardrobe", (8.5, -3.95, 9.05, -1.6), 0, tall(2.2), M.cabinet)
    bb("master_dresser", (9.7, -0.6, 11.5, -0.12), 0, 0.8, M.wood)

    # ---- 主卧阳台
    for i, (px, py) in enumerate(((9.6, -5.25), (11.8, -5.25), (9.6, -4.75), (11.8, -4.75))):
        B(f"b2_rack_post{i}", px - 0.02, py - 0.02, 0, px + 0.02, py + 0.02, 1.3, M.metal)
    B("b2_rack_rail0", 9.58, -5.27, 1.26, 11.82, -5.23, 1.30, M.metal)
    B("b2_rack_rail1", 9.58, -4.77, 1.26, 11.82, -4.73, 1.30, M.metal)
    bb("b2_washer", (12.15, -5.5, 12.75, -4.9), 0, 0.85, M.white)
    plant("b2_plant", 9.3, -4.65, 0.9)


def labels():
    for key, spec in LABELS.items():
        name, x0, x1, y0, y1 = R[key]
        if isinstance(spec, tuple):
            _, x, y, size = spec
        else:
            x, y, size = (x0 + x1) / 2, (y0 + y1) / 2, spec
        text_obj(f"Label_{key}", name, x, y, WALL_H + 0.5, size, M.label)


def ground():
    B("Ground", -40, -40, -0.42, 40, 40, -0.36, M.ground, C_ENV)


# ============================================================ 给网页端用的标记


def tag_sides():
    """给外壳构件记下所在朝向（N/S/E/W；内墙和阳台留空），网页端据此把朝向镜头的外墙变透明"""
    for o in C_SHELL.objects:
        if o.type != 'MESH' or not o.name.startswith(("Wall", "Win_", "Door", "Slide")):
            continue
        x, y = o.location.x, o.location.y
        if abs(y - Y_N) < 0.2:
            side = "N"
        elif abs(x - X_W) < 0.2:
            side = "W"
        elif abs(x - X_E) < 0.2:
            side = "E"
        elif min(abs(y - Y_S), abs(y - Y_B), abs(y - Y_E)) < 0.2:
            side = "S"
        else:
            side = ""
        o["side"] = side


def room_anchors():
    """每个房间中心放一个空物体并带上房间名，网页端用它摆放房间标签"""
    for key, (name, x0, x1, y0, y1) in R.items():
        o = empty(f"Room_{key}", ((x0 + x1) / 2, (y0 + y1) / 2, 0.05), C_ROOMS)
        o["label"] = name


# ============================================================ AI 机器人

FPS = 24
VIDEO_FRAMES = 288                      # 短片长度：12 秒
TAKE = {"idle": (1, 72), "typing": (73, 108), "celebrate": (109, 144)}   # 网页导出用：三种状态依次各演一遍（帧范围）
BOT_S = 0.8                             # 机器人整体缩放，坐着约 0.8 米高
DASH_CENTER = (8.20, -2.375, 0.94)      # 总览大屏的中心
FONT_TAG = "C:/Windows/Fonts/arialbd.ttf"

# 工位：电脑 → 每一排 (机器人所在 y, 这一排各工位的 x)。机器人都面朝南（-Y），桌子在它南边
DESKS = {
    "mac": ((-0.25, (4.35, 4.81, 5.27)),),                                  # 客厅北侧，走廊口
    "think": ((-0.25, (6.10, 6.56, 7.02, 7.48, 7.94)),),
    "hp": ((4.38, (0.42, 0.87, 1.32, 1.77)), (2.98, (0.42, 0.87, 1.32, 1.77))),   # 书房里两排
}

# 标识, 显示名, 所在电脑, 主题色
AGENTS = [
    ("mac1", "Hermes", "mac", "#F28C28"),
    ("mac2", "OpenClaw", "mac", "#F4C430"),
    ("mac3", "Claude Code", "mac", "#D97757"),
    ("tb1", "Codex", "think", "#10A37F"),
    ("tb2", "Claude Code", "think", "#D97757"),
    ("tb3", "ZCode", "think", "#2F6BFF"),
    ("tb4", "OpenCode", "think", "#8B5CF6"),
    ("tb5", "Antigravity", "think", "#22B8CF"),
    ("hp1", "Codex", "hp", "#10A37F"),
    ("hp2", "Claude Code", "hp", "#D97757"),
    ("hp3", "ZCode", "hp", "#2F6BFF"),
    ("hp4", "Antigravity", "hp", "#22B8CF"),
    ("hp5", "Claude CLI", "hp", "#E07B54"),
    ("hp6", "OpenClaw", "hp", "#F4C430"),
    ("hp7", "Hermes", "hp", "#F28C28"),
    ("hp8", "Pi CLI", "hp", "#E85D9E"),
]

BOTS = []          # make_bot 的返回值，打关键帧时用
_THEME = {}        # 每个机器人一份主题色材质


def bot_spot(i):
    """第 i 个机器人（按 AGENTS 顺序）的工位坐标 (x, y)。同一台电脑上的机器人按顺序坐满一排再坐下一排"""
    machine = AGENTS[i][2]
    rows = DESKS[machine]
    k = sum(1 for a in AGENTS[:i] if a[2] == machine)
    for y, xs in rows:
        if k < len(xs):
            return xs[k], y
        k -= len(xs)
    raise IndexError(f"{machine} 的工位不够坐")


def theme_mat(agent):
    key = agent[0]
    if key not in _THEME:
        _THEME[key] = _mat(f"M_theme_{key}", c=agent[3], rough=0.5)
    return _THEME[key]


def empty(name, loc, coll, parent=None, size=0.06):
    """空物体：当关节、挂点或标记用"""
    o = bpy.data.objects.new(name, None)
    o.empty_display_type = 'PLAIN_AXES'
    o.empty_display_size = size
    o.parent = parent
    o.location = loc
    coll.objects.link(o)
    return o


def _part(name, me, parent, loc, scale):
    o = bpy.data.objects.new(name, me)
    o.parent = parent
    o.location = loc
    o.scale = scale
    C_BOTS.objects.link(o)
    return o


def LB(name, parent, cx, cy, cz, sx, sy, sz, m):
    """挂在 parent 下、按局部坐标摆放的长方体：中心点 + 尺寸"""
    return _part(name, _mesh_for(m), parent, (cx, cy, cz), (sx, sy, sz))


def LC(name, parent, cx, cy, cz, r, h, m):
    """局部坐标圆柱：中心点、半径、高"""
    return _part(name, _mesh_for(m, "cyl"), parent, (cx, cy, cz), (2 * r, 2 * r, h))


def LS(name, parent, cx, cy, cz, r, m):
    """局部坐标球：中心点、半径"""
    return _part(name, _mesh_for(m, "ico"), parent, (cx, cy, cz), (2 * r, 2 * r, 2 * r))


def make_bot(key, agent, machine, theme, x, y):
    """一个坐在工位上、面朝 -Y（南）的小机器人。
    头和两条手臂各挂在一个空物体（关节）下，动画就是转这些关节、上下移动根节点"""
    s = BOT_S
    m_theme = theme_mat((key, agent, machine, theme))
    m_tip = _mat(f"M_tip_{key}", c="#FFE066", rough=0.4, emit="#FFE066", strength=2.0)
    root = empty(f"Bot_{key}", (x, y, 0), C_BOTS, size=0.2)
    root["agent"], root["machine"], root["theme"] = agent, machine, theme
    LB(f"{key}_Body", root, 0, 0, 0.59 * s, 0.34 * s, 0.26 * s, 0.30 * s, m_theme)
    LB(f"{key}_Panel", root, 0, -0.132 * s, 0.57 * s, 0.20 * s, 0.012 * s, 0.13 * s, M.white)
    for side, sx in (("L", -1), ("R", 1)):
        LB(f"{key}_Thigh{side}", root, 0.08 * s * sx, -0.10 * s, 0.40 * s, 0.08 * s, 0.22 * s, 0.07 * s, m_theme)
        LB(f"{key}_Shin{side}", root, 0.08 * s * sx, -0.18 * s, 0.19 * s, 0.07 * s, 0.07 * s, 0.36 * s, m_theme)
    head = empty(f"{key}_HeadPivot", (0, 0, 0.78 * s), C_BOTS, parent=root, size=0.1)
    LB(f"{key}_Head", head, 0, 0, 0.11 * s, 0.30 * s, 0.24 * s, 0.22 * s, M.white)
    LB(f"{key}_Face", head, 0, -0.122 * s, 0.11 * s, 0.24 * s, 0.012 * s, 0.15 * s, M.dark)
    eyes = {}
    for side, sx in (("L", -1), ("R", 1)):
        eyes[side] = LB(f"{key}_Eye{side}", head, 0.06 * s * sx, -0.132 * s, 0.125 * s,
                        0.055 * s, 0.012 * s, 0.065 * s, M.eye)
    LC(f"{key}_Antenna", head, 0, 0.05 * s, 0.29 * s, 0.012 * s, 0.14 * s, M.dark)
    LS(f"{key}_Tip", head, 0, 0.05 * s, 0.39 * s, 0.04 * s, m_tip)
    arms = {}
    for side, sx in (("L", -1), ("R", 1)):
        arm = empty(f"{key}_Arm{side}", (0.215 * s * sx, 0, 0.70 * s), C_BOTS, parent=root, size=0.08)
        LB(f"{key}_Arm{side}Mesh", arm, 0, 0, -0.13 * s, 0.07 * s, 0.07 * s, 0.26 * s, m_theme)
        LS(f"{key}_Hand{side}", arm, 0, 0, -0.28 * s, 0.045 * s, M.dark)
        arms[side] = arm
    tag = empty(f"Tag_{key}", (0, 0, 1.2 * s), C_BOTS, parent=root, size=0.05)
    tag["label"], tag["theme"], tag["bot"] = agent, theme, key
    BOTS.append(dict(key=key, agent=agent, machine=machine, theme=theme, x=x, y=y,
                     root=root, head=head, arm_l=arms["L"], arm_r=arms["R"],
                     eye_l=eyes["L"], eye_r=eyes["R"],
                     tip_input=m_tip.node_tree.nodes.get("Principled BSDF").inputs["Emission Strength"]))


def bot_pose(state, t, dur, ph):
    """某个状态在时长 dur 秒里的第 t 秒时的姿态。周期都取 dur 的整数分之一，片段首尾能无缝衔接。
    返回值：根节点高度 z、头部转角 hrx/hry、左右手臂转角 al/ar、眼睛开合 eye、天线灯亮度 tip"""
    w = 2 * math.pi * t / dur
    if state == "typing":
        return dict(z=0.006 * (1 - math.cos(6 * w)) / 2, hrx=0.05 * math.sin(2 * w + ph), hry=0.03 * math.sin(w),
                    al=-1.25 + 0.16 * math.sin(3 * w + ph), ar=-1.25 - 0.16 * math.sin(3 * w + ph),
                    eye=1.0, tip=2.5 + 1.5 * math.sin(4 * w))
    if state == "celebrate":
        return dict(z=0.15 * max(0.0, math.sin(2 * w)), hrx=-0.12, hry=0.18 * math.sin(2 * w),
                    al=-2.85 + 0.25 * math.sin(4 * w), ar=-2.85 - 0.25 * math.sin(4 * w),
                    eye=1.0, tip=7.0 + 3.0 * math.sin(8 * w))
    blink, b = 0.0, (t - dur * 0.45) / 0.14          # 待机时在段落中段眨一次眼
    if 0 < b < 1:
        blink = math.sin(math.pi * b)
    return dict(z=0.012 * math.sin(2 * w + ph), hrx=0.04 * math.sin(w + ph), hry=0.05 * math.sin(w + ph + 1),
                al=-0.55 + 0.03 * math.sin(2 * w + ph), ar=-0.55 + 0.03 * math.sin(2 * w + ph + 0.6),
                eye=1.0 - 0.9 * blink, tip=0.6 + 0.3 * math.sin(2 * w))


def _lerp_pose(a, b, k):
    return {key: a[key] + (b[key] - a[key]) * k for key in a}


def _smooth(k):
    return k * k * (3 - 2 * k)


def _apply_pose(bot, p, frame, with_tip):
    s = BOT_S
    bot["root"].location.z = p["z"]
    bot["root"].keyframe_insert("location", index=2, frame=frame)
    bot["head"].rotation_euler = (p["hrx"], p["hry"], 0)
    bot["head"].keyframe_insert("rotation_euler", index=0, frame=frame)
    bot["head"].keyframe_insert("rotation_euler", index=1, frame=frame)
    for k in ("l", "r"):
        arm = bot["arm_" + k]
        arm.rotation_euler = (p["a" + k], 0, 0)
        arm.keyframe_insert("rotation_euler", index=0, frame=frame)
        eye = bot["eye_" + k]
        eye.scale.z = 0.065 * s * p["eye"]
        eye.keyframe_insert("scale", index=2, frame=frame)
    if with_tip:
        inp = bot["tip_input"]
        inp.default_value = p["tip"]
        inp.keyframe_insert("default_value", frame=frame)


def bake_take(kind):
    """给所有机器人逐帧打关键帧。
    kind='web'：三种状态依次各演一遍，导出后由网页切成小段循环播放；
    kind='video'：12 秒短片——机器人轮流完成任务、举手庆祝，一枚“成果”飞到总览大屏"""
    bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'
    s = bpy.context.scene
    if kind == "web":
        for i, bot in enumerate(BOTS):
            for state, (f0, f1) in TAKE.items():
                dur = (f1 - f0 + 1) / FPS
                for f in range(f0, f1 + 1):
                    _apply_pose(bot, bot_pose(state, (f - f0) / FPS, dur, i * 0.9), f, False)
        s.frame_start, s.frame_end = 1, max(f1 for _, f1 in TAKE.values())
        return

    s.frame_start, s.frame_end = 1, VIDEO_FRAMES
    for i, bot in enumerate(BOTS):
        c0, hold, blend = 40 + 14 * i, 32, 6          # 完成时刻、庆祝时长、状态切换的过渡帧数

        def pose(state, f):
            if state == "celebrate":
                return bot_pose(state, (f - c0) / FPS, hold / FPS, i * 0.9)
            return bot_pose(state, (f - 1) / FPS, 36 / FPS, i * 0.9)

        for f in range(1, VIDEO_FRAMES + 1):
            p = pose("celebrate" if c0 <= f < c0 + hold else "typing", f)
            for edge, (src, dst) in ((c0, ("typing", "celebrate")), (c0 + hold, ("celebrate", "typing"))):
                d = f - edge
                if 0 <= d < blend:
                    p = _lerp_pose(pose(src, f), pose(dst, f), _smooth((d + 1) / blend))
            _apply_pose(bot, p, f, True)
    _bake_gifts()


def _bake_gifts():
    """每个机器人完成任务的瞬间，一枚发光小方块从它头顶沿弧线飞到大屏，大屏闪一下"""
    m_gift = _mat("M_gift", c="#FFD84D", rough=0.4, emit="#FFD84D", strength=4.0)
    dash_in = M.dash.node_tree.nodes.get("Principled BSDF").inputs["Emission Strength"]
    dash_in.default_value = 1.6
    dash_in.keyframe_insert("default_value", frame=1)
    for i, bot in enumerate(BOTS):
        g = B(f"Gift_{bot['key']}", -0.07, -0.07, -0.07, 0.07, 0.07, 0.07, m_gift, C_BOTS)
        start = Vector((bot["x"], bot["y"], 0.95 * BOT_S + 0.15))
        end = Vector(DASH_CENTER)
        ctrl = (start + end) / 2 + Vector((0, 0, 1.0))
        f0, fly = 40 + 14 * i + 6, 30
        g.location, g.scale = start, (0, 0, 0)          # 出发前和到达后都缩成 0，看不见
        g.keyframe_insert("location", frame=1)
        g.keyframe_insert("scale", frame=1)
        for f in range(f0, f0 + fly + 1):
            t = (f - f0) / fly
            size = 0.13 * max(0.0, min(1.0, (f - f0) / 4.0, (f0 + fly - f) / 4.0))
            g.location = (1 - t) ** 2 * start + 2 * (1 - t) * t * ctrl + t ** 2 * end
            g.rotation_euler = (t * 5.0, t * 3.0, 0)
            g.scale = (size, size, size)
            g.keyframe_insert("location", frame=f)
            g.keyframe_insert("rotation_euler", frame=f)
            g.keyframe_insert("scale", frame=f)
        for df, v in ((0, 1.6), (2, 5.5), (16, 1.6)):
            dash_in.default_value = v
            dash_in.keyframe_insert("default_value", frame=f0 + fly + df)


# ============================================================ 构建与渲染


def wipe():
    """清空场景和上一次构建留下的数据块"""
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for blocks in (bpy.data.collections, bpy.data.meshes, bpy.data.curves, bpy.data.materials,
                   bpy.data.lights, bpy.data.cameras, bpy.data.worlds):
        for d in list(blocks):
            blocks.remove(d)
    for cache in (_CUBES, _CYLS, _ICOS):
        cache.clear()


def build(wall_h, anim="web"):
    """anim：'web' 打一段三种状态依次各演一遍的动画，'video' 打短片时间线，'none' 不做动画"""
    global WALL_H, C_SHELL, C_FURN, C_LABEL, C_ENV, C_BOTS, C_ROOMS
    WALL_H = wall_h
    wipe()
    del BOTS[:]
    _THEME.clear()
    root = bpy.context.scene.collection
    C_SHELL = bpy.data.collections.new("Shell")
    C_FURN = bpy.data.collections.new("Furniture")
    C_BOTS = bpy.data.collections.new("AI")
    C_ROOMS = bpy.data.collections.new("Rooms")
    C_LABEL = bpy.data.collections.new("Labels")
    C_ENV = bpy.data.collections.new("Environment")
    for c in (C_SHELL, C_FURN, C_BOTS, C_ROOMS, C_LABEL, C_ENV):
        root.children.link(c)
    make_materials()
    slab_and_floors()
    walls()
    doors_and_windows()
    tag_sides()
    furniture()
    room_anchors()
    labels()
    ground()
    if anim != "none":
        bake_take(anim)
    bpy.context.scene.frame_set(1)


def setup_render():
    s = bpy.context.scene
    s.render.engine = 'BLENDER_EEVEE'
    s.render.resolution_percentage = 100
    s.render.image_settings.file_format = 'PNG'
    s.view_settings.view_transform = 'Standard'
    s.view_settings.look = 'None'
    if hasattr(s, "eevee") and hasattr(s.eevee, "taa_render_samples"):
        s.eevee.taa_render_samples = ARGS.samples


def setup_light(elev, travel=55.0, ambient=0.42, energy=1.0):
    """一盏太阳光 + 浅色环境光。elev=高度角，travel=光线行进的方位角（度，从 +X 向 +Y）"""
    w = bpy.data.worlds.new("World")
    _use_nodes(w)
    bg = w.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (*lin("#E6EDF3"), 1.0)
    bg.inputs["Strength"].default_value = ambient
    bpy.context.scene.world = w
    sun = bpy.data.lights.new("Sun", 'SUN')
    sun.energy = energy
    sun.angle = math.radians(1.5)
    o = bpy.data.objects.new("Sun", sun)
    bpy.context.scene.collection.objects.link(o)
    o.rotation_euler = (math.radians(90 - elev), 0, math.radians(travel - 90))


def camera(name, loc, target, lens=50.0, ortho=None):
    cam = bpy.data.cameras.new(name)
    if ortho:
        cam.type = 'ORTHO'
        cam.ortho_scale = ortho
    cam.lens = lens
    cam.clip_start = 0.5
    cam.clip_end = 500
    o = bpy.data.objects.new(name, cam)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    return o


def shoot(cam, filename, rx, ry):
    s = bpy.context.scene
    s.camera = cam
    s.render.resolution_x, s.render.resolution_y = rx, ry
    s.render.filepath = os.path.join(OUT_DIR, filename)
    bpy.ops.render.render(write_still=True)


def set_viewport(pivot, distance, rotation, shading='MATERIAL'):
    """把视角写进文件：以后用 Blender 打开，3D 视口就是这个角度和着色方式。
    rotation=(绕 X, 绕 Y, 绕 Z) 度；绕 X 为 90° 是平视，越小越俯视"""
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type != 'VIEW_3D' or not len(area.spaces):
                continue
            space = area.spaces[0]
            space.shading.type = shading
            view = space.region_3d
            if view is None:
                continue
            view.view_perspective = 'PERSP'
            view.view_location = pivot
            view.view_distance = distance
            view.view_rotation = Euler([math.radians(a) for a in rotation], 'XYZ').to_quaternion()


def full_model():
    """完整墙高的模型：俯视图渲染和以后的网页导出都用它"""
    build(2.8)
    setup_render()
    setup_light(84)
    set_viewport((6.4, -0.5, 0.6), 26.0, (40.0, 0.0, -40.0))      # 从西南方俯视约 50°
    if ARGS.save:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(ARGS.save))
    if ARGS.glb_dir:
        export_glb(os.path.join(ARGS.glb_dir, "house-full.glb"), [C_SHELL, C_FURN, C_ROOMS])
    cx, cy = 6.35, -0.45
    return camera("CamTop", (cx, cy, 40), (cx, cy, 0), ortho=14.8)


def cut_model():
    """墙体拦腰截断的“娃娃屋”模型：在 Blender 里直接打开就能看清每个房间"""
    build(1.4)
    setup_render()
    setup_light(66, ambient=0.6, energy=1.15)
    set_viewport((6.4, -0.5, 0.4), 25.0, (55.0, 0.0, -40.0))      # 从西南方俯视约 35°
    if ARGS.save_cut:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(ARGS.save_cut))
    if ARGS.glb_dir:
        export_glb(os.path.join(ARGS.glb_dir, "house-cut.glb"), [C_SHELL, C_FURN, C_ROOMS])
        export_glb(os.path.join(ARGS.glb_dir, "bots.glb"), [C_BOTS], animated=True)
    cx, cy, cz = 6.4, -0.8, 0.6
    return camera("CamCut", orbit_pos((cx, cy, cz), 54, 225, 30), (cx, cy, cz))


def orbit_pos(target, elev, azim, dist):
    """以 target 为中心，按高度角、方位角、距离算出相机位置（角度制）"""
    e, a = math.radians(elev), math.radians(azim)
    return (target[0] + dist * math.cos(e) * math.cos(a),
            target[1] + dist * math.cos(e) * math.sin(a),
            target[2] + dist * math.sin(e))


def export_glb(path, colls, animated=False):
    """把几个集合里的对象导出成 glTF 二进制（.glb），网页端用 Three.js 加载"""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for c in colls:
        for o in c.all_objects:
            o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True,
        export_yup=True, export_apply=False, export_extras=True,
        export_cameras=False, export_lights=False, export_skins=False, export_morph=False,
        export_animations=animated, export_animation_mode='SCENE', export_frame_range=True,
        export_force_sampling=True, export_pointer_animation=False, export_anim_slide_to_zero=True)


def add_name_tags():
    """竖立的名牌：机器人头顶是 AI 名字，桌沿是电脑名，都朝西南（镜头来的方向）"""
    rot = (math.radians(90), 0, math.radians(-40))
    for i, agent in enumerate(AGENTS):
        x, y = bot_spot(i)
        text_obj(f"NameTag_{agent[0]}", agent[1], x, y - 0.04, 1.0 + 0.13 * (i % 2), 0.085, M.label, rot=rot, font_path=FONT_TAG)
    for text, x, y, z in (("Mac mini", 4.8, -1.07, 0.6), ("ThinkBook", 6.92, -1.07, 0.6), ("HP", 2.03, 1.43, 1.05)):
        text_obj(f"NameTag_{text}", text, x, y, z, 0.1, M.label, rot=rot, font_path=FONT_TAG)


def animate_labels():
    """短片里，悬空的房间名在镜头推近之前缩小消失，免得挡住近处的画面"""
    for o in C_LABEL.objects:
        if not o.name.startswith("Label_"):
            continue
        for f, s in ((1, 1.0), (96, 1.0), (136, 0.001)):
            o.scale = (s, s, s)
            o.keyframe_insert("scale", frame=f)
        for f, hidden in ((1, False), (136, False), (137, True)):
            o.hide_render = hidden
            o.keyframe_insert("hide_render", frame=f)


def animate_camera():
    """一个长镜头：从西南全景缓缓推近到客厅的 AI 工位，最后 2 秒停住"""
    wide_t, near_t = (6.4, -0.8, 0.6), (6.05, -0.75, 0.55)
    wide_l, near_l = orbit_pos(wide_t, 54, 225, 30), orbit_pos(near_t, 38, 235, 9.5)
    tgt = empty("CamTarget", wide_t, C_ENV, size=0.3)
    cam = camera("CamVideo", wide_l, wide_t)
    con = cam.constraints.new('TRACK_TO')
    con.target, con.track_axis, con.up_axis = tgt, 'TRACK_NEGATIVE_Z', 'UP_Y'
    hold_from = VIDEO_FRAMES - 48
    for f in range(1, VIDEO_FRAMES + 1):
        k = _smooth(min(1.0, (f - 1) / (hold_from - 1)))
        cam.location = Vector(wide_l).lerp(Vector(near_l), k)
        tgt.location = Vector(wide_t).lerp(Vector(near_t), k)
        cam.keyframe_insert("location", frame=f)
        tgt.keyframe_insert("location", frame=f)
    bpy.context.scene.camera = cam


def render_video(out_dir):
    """路线一：在 Blender 里直接渲染动画。用墙体截断的娃娃屋模型，输出 PNG 帧序列，再用 ffmpeg 合成 MP4"""
    out_dir = os.path.abspath(out_dir)      # Blender 解析相对路径的方式不一样，这里必须转成绝对路径
    build(1.4, anim="video")
    setup_render()
    setup_light(66, ambient=0.6, energy=1.15)
    add_name_tags()
    animate_labels()
    animate_camera()
    s = bpy.context.scene
    s.render.fps = FPS
    s.render.resolution_x, s.render.resolution_y = 1920, 1080
    s.eevee.taa_render_samples = 12
    s.eevee.use_raytracing = True          # 开光线追踪：角落有环境光遮蔽，画面更立体
    s.eevee.use_fast_gi = True
    os.makedirs(out_dir, exist_ok=True)
    if ARGS.save_cut:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(ARGS.save_cut))
    if ARGS.frames:                        # 只渲染几帧预览，用来先检查镜头和画面
        for f in (int(x) for x in ARGS.frames.split(",")):
            s.frame_set(f)
            s.render.filepath = os.path.join(out_dir, f"preview_{f:04d}.png")
            bpy.ops.render.render(write_still=True)
    else:
        os.makedirs(os.path.join(out_dir, "frames"), exist_ok=True)
        s.render.filepath = os.path.join(out_dir, "frames", "")
        bpy.ops.render.render(animation=True)


if __name__ == "__main__":
    if ARGS.video:
        render_video(ARGS.video)
    else:
        # 两个版本都会重建并保存（如果给了路径）；渲染要先画完上一个再建下一个，否则相机会被清掉
        if ARGS.view in ("top", "all"):
            shoot(full_model(), "01_plan_top.png", 1600, 1280)
        else:
            full_model()
        if ARGS.view in ("cut", "all"):
            shoot(cut_model(), "02_cutaway_sw.png", 1600, 1100)
        else:
            cut_model()
