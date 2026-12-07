# -*- coding: utf-8 -*-
"""查看 .glb 文件里的内容概要（节点、材质、动画、自定义属性）。

    python glb_info.py 文件.glb [文件2.glb ...]
"""
import json
import struct
import sys


def load(path):
    with open(path, "rb") as f:
        data = f.read()
    magic, _version, _length = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67, "不是 glb 文件"
    chunk_len, _chunk_type = struct.unpack_from("<II", data, 12)
    return json.loads(data[20:20 + chunk_len])


def info(path):
    j = load(path)
    nodes = j.get("nodes", [])
    names = [n.get("name", "") for n in nodes]
    print(f"== {path}")
    print(f"   节点 {len(nodes)}  网格 {len(j.get('meshes', []))}  材质 {len(j.get('materials', []))}  "
          f"动画 {len(j.get('animations', []))}")
    for a in j.get("animations", []):
        times = [j["accessors"][s["input"]] for s in a["samplers"]]
        lo = min(t["min"][0] for t in times)
        hi = max(t["max"][0] for t in times)
        print(f"   动画 {a.get('name')!r}: {len(a['channels'])} 条轨道, 时间 {lo:.3f}s → {hi:.3f}s")
        targets = {}
        for ch in a["channels"]:
            key = names[ch["target"]["node"]]
            prefix = key[:key.index("_")] if "_" in key else key
            targets[prefix] = targets.get(prefix, 0) + 1
        print(f"      按前缀分组: {targets}")
    tagged = [(n.get("name"), n.get("extras")) for n in nodes if n.get("extras")]
    kinds = {}
    for _name, ex in tagged:
        k = tuple(sorted(ex.keys()))
        kinds[k] = kinds.get(k, 0) + 1
    for k, v in kinds.items():
        sample = next((n, ex) for n, ex in tagged if tuple(sorted(ex.keys())) == k)
        print(f"   自定义属性 {k}: {v} 个，例如 {sample}")
    bots = [n for n in names if n.startswith("Bot_")]
    if bots:
        print(f"   机器人根节点: {bots}")
        print(f"   第一个机器人的部件: {[n for n in names if n.startswith(bots[0][4:] + '_')][:20]}")


if __name__ == "__main__":
    for p in sys.argv[1:]:
        info(p)
