# -*- coding: utf-8 -*-
"""Gera a lista CAPTIONS (1-3 palavras) a partir de audio/vo.words.json."""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
w = json.load(open(os.path.join(HERE, "audio", "vo.words.json"), encoding="utf-8"))

groups = []
cur = []


def flush():
    global cur
    if cur:
        groups.append(cur)
        cur = []


for i, x in enumerate(w):
    cur.append(x)
    txt = x["w"]
    n = len(cur)
    gap_next = (w[i + 1]["t"] - (x["t"] + x["d"])) if i + 1 < len(w) else 99
    end_sentence = bool(re.search(r"[.?!]$", txt)) and not (len(txt) <= 3 and txt.endswith(".") and False)
    if end_sentence or n >= 3 or gap_next > 0.25:
        flush()
flush()

# merge single-word captions into the previous group (e.g. "B.")
merged = []
for g in groups:
    if len(g) == 1 and merged:
        prev = merged[-1]
        gap = g[0]["t"] - (prev[-1]["t"] + prev[-1]["d"])
        if gap < 0.12 and len(prev) < 4:
            merged[-1] = prev + g
            continue
    merged.append(g)
groups = merged

caps = []
for gi, g in enumerate(groups):
    start = g[0]["t"]
    text = " ".join(x["w"] for x in g)
    nxt = groups[gi + 1][0]["t"] if gi + 1 < len(groups) else None
    end = nxt if nxt is not None else round(g[-1]["t"] + g[-1]["d"] + 0.4, 2)
    caps.append((round(start, 2), text, round(end, 2)))

print("CAPTIONS = [")
line = "  "
for s, t, e in caps:
    item = " [%s, %s, %s]," % (s, json.dumps(t, ensure_ascii=False), e)
    if len(line) + len(item) > 118:
        print(line)
        line = "  "
    line += item
if line.strip():
    print(line)
print("];")
print("// total captions", len(caps), "words", len(w))
