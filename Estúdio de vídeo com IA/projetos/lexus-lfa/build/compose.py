# -*- coding: utf-8 -*-
import json, os, random, html as H

B = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HF = os.path.join(B, "hf")
Y = "#FFD400"
W = "#FFFFFF"
M = "#C9C9C9"

TOTAL = 41.0
anims = []
shots_html = []
kbs = []
flashes = []

def esc(s):
    return H.escape(s, quote=False)

def hero(eid, text, top, size, color=W, anim="slam", at=0.0, dur=0.28, delay=0.0, ls=0):
    inner = text.replace("[y]", '<span style="color:%s">' % Y).replace("[/y]", "</span>")
    style = "top:%dpx;font-size:%dpx;color:%s;letter-spacing:%dpx" % (top, size, color, ls)
    shots_html.append('<div class="hero-el" data-layout-ignore id="%s" style="%s">%s</div>' % (eid, style, inner))
    if anim == "slam":
        anims.append({"sel": "#" + eid, "from": {"opacity": 0, "scale": 1.5, "y": -12},
                      "to": {"opacity": 1, "scale": 1, "y": 0}, "dur": 0.26, "ease": "power4.out", "at": at + delay})
    elif anim == "rise":
        anims.append({"sel": "#" + eid, "from": {"opacity": 0, "y": 46},
                      "to": {"opacity": 1, "y": 0}, "dur": dur, "ease": "power3.out", "at": at + delay})
    elif anim == "pop":
        anims.append({"sel": "#" + eid, "from": {"opacity": 0, "scale": 0.8},
                      "to": {"opacity": 1, "scale": 1}, "dur": 0.3, "ease": "back.out(1.8)", "at": at + delay})
    elif anim == "drop":
        anims.append({"sel": "#" + eid, "from": {"opacity": 0, "y": -90, "scale": 1.2},
                      "to": {"opacity": 1, "y": 0, "scale": 1}, "dur": 0.3, "ease": "power4.out", "at": at + delay})

def label(eid, text, top, size=32, color=Y, at=0.0, delay=0.14, dur=0.3, mono=True, font=None, track=None, anim="rise"):
    fam = "JetBrains Mono" if mono else "Anton"
    ls = track if track is not None else (2 if mono else 0)
    style = "top:%dpx;font-size:%dpx;color:%s;font-family:'%s',monospace;letter-spacing:%dpx" % (top, size, color, fam, ls)
    shots_html.append('<div class="lbl" data-layout-ignore id="%s" style="%s">%s</div>' % (eid, style, text))
    if anim == "rise":
        anims.append({"sel": "#" + eid, "from": {"opacity": 0, "y": 30},
                      "to": {"opacity": 1, "y": 0}, "dur": dur, "ease": "power3.out", "at": at + delay})
    elif anim == "pop":
        anims.append({"sel": "#" + eid, "from": {"opacity": 0, "scale": 0.75},
                      "to": {"opacity": 1, "scale": 1}, "dur": 0.28, "ease": "back.out(2)", "at": at + delay})

def odometer(eid, text, top, size, at, dur=1.0, color=W, rot=2, delay=0.0, ease="power3.out"):
    parts = []
    ci = 0
    for ch in text:
        if ch.isdigit():
            d = int(ch)
            end = rot * 10 + d
            rows = (rot + 1) * 10
            strip = "".join('<span class="od-digit">%d</span>' % (i % 10) for i in range(rows))
            parts.append('<span class="od-col"><span class="od-strip" id="%s-c%d">%s</span></span>' % (eid, ci, strip))
            anims.append({"sel": "#%s-c%d" % (eid, ci), "from": {"yPercent": 0},
                          "to": {"yPercent": -(end * 100.0 / rows)}, "dur": dur, "ease": ease, "at": at + delay})
            ci += 1
        else:
            parts.append('<span class="od-ch">%s</span>' % esc(ch))
    shots_html.append('<div class="od" data-layout-ignore id="%s" style="top:%dpx;font-size:%dpx;color:%s">%s</div>' % (eid, top, size, color, "".join(parts)))
    anims.append({"sel": "#" + eid, "from": {"opacity": 0, "scale": 0.84},
                  "to": {"opacity": 1, "scale": 1}, "dur": 0.3, "ease": "back.out(1.7)", "at": at + delay})

def letters(eid, text, top, size, color, at, step=0.045, rot=0):
    spans = []
    for i, ch in enumerate(text.replace(" ", "\u00a0")):
        spans.append('<span class="L" id="%s-l%d">%s</span>' % (eid, i, esc(ch)))
        anims.append({"sel": "#%s-l%d" % (eid, i), "from": {"opacity": 0, "y": int(size * 0.3), "rotation": -7},
                      "to": {"opacity": 1, "y": 0, "rotation": 0}, "dur": 0.32, "ease": "back.out(1.6)", "at": at + i * step})
    shots_html.append('<div class="hero-el" data-layout-ignore id="%s" style="top:%dpx;font-size:%dpx;color:%s">%s</div>' % (eid, top, size, color, "".join(spans)))

def shot(i, start, end, img, pos="50% 50%", kb=(1.06, 0, 0, 1.16, 0, 0), bright=0.72):
    shots_html.append('<div class="shot clip" id="sh%d" data-start="%s" data-duration="%s" data-track-index="0" data-layout-allow-overlap data-layout-allow-occlusion>' % (i, start, round(end - start, 3)))
    shots_html.append('<img class="photo" src="assets/img/%s" style="object-position:%s;filter:contrast(1.07) saturate(1.06) brightness(%s)">' % (img, pos, bright))
    shots_html.append('<div class="scrim-top"></div><div class="scrim-bot"></div>')
    shots_html.append('</div>')
    kbs.append({"start": start, "end": end, "kb": list(kb)})

# ---------- SHOTS ----------
# S1
shot(1, 0.0, 2.3, "01_Lexus_LFA_at_race_track_from_side.jpg", "50% 55%", (1.12, -30, 0, 1.2, 20, -10))
label("s1a", "DO ZERO AO CORTE DE GIRO", 340, 30, Y, at=0.0, delay=0.05)
odometer("s1n", "0,6", 410, 470, at=0.0, dur=0.55)
label("s1b", "SEGUNDOS", 960, 66, W, at=0.0, delay=0.35, track=14)

# S2
shot(2, 2.3, 5.3, "07_Lexus_LFA_speedometer_view_01.jpg", "50% 55%", (1.18, 25, -10, 1.06, -20, 10))
label("s2a", "MARCHA LENTA → CORTE", 320, 30, Y, at=2.3, delay=0.05)
odometer("s2n", "9.000", 390, 340, at=2.3, dur=1.45)
label("s2b", "RPM", 780, 110, Y, at=2.3, delay=0.25, mono=False, track=8)

# S3
shot(3, 5.3, 7.5, "06_Lexus_LFA_speedometer_151.jpg", "50% 45%", (1.05, 0, 15, 1.16, 0, -15))
hero("s3a", "O PONTEIRO", 440, 150, W, at=5.3, dur=0.26)
hero("s3b", "ANALÓGICO", 590, 150, W, at=5.3, delay=0.08, anim="slam")
hero("s3c", "NÃO ACOMPANHAVA", 800, 116, Y, at=5.3, delay=0.2, anim="rise")

# S4 (pattern interrupt)
shot(4, 7.5, 9.9, "08_Lexus_LFA_interior.jpg", "50% 50%", (1.2, 0, 20, 1.06, 0, -10))
label("s4a", "A LEXUS PRECISOU CRIAR", 360, 32, Y, at=7.5, delay=0.05)
hero("s4b", "DIGITAL", 450, 300, W, at=7.5, dur=0.26)
label("s4c", "CONTA-GIROS DE SÉRIE", 840, 40, W, at=7.5, delay=0.2)
flashes.append(7.5)

# S5
shot(5, 9.9, 12.0, "16_Lexus_LFA_2011_3.jpg", "50% 50%", (1.04, 0, 10, 1.16, 0, -10))
label("s5a", "LEXUS", 300, 74, W, at=9.9, delay=0.02, track=26)
letters("s5b", "LFA", 380, 560, W, 9.95)
label("s5c", "V10 4.8 · ASPIRADO", 990, 34, Y, at=10.4, delay=0.1)

# S6
shot(6, 12.0, 14.0, "09_Lexus_LFA_engine_bay,_without_bodywork.jpg", "50% 50%", (1.14, 0, -10, 1.04, 0, 10))
label("s6a", "V10 4.8 L", 300, 104, W, at=12.0, delay=0.02, mono=False, track=6)
odometer("s6n", "552", 410, 370, at=12.0, dur=0.95)
label("s6b", "CAVALOS @ 8.700 RPM", 810, 40, Y, at=12.0, delay=0.3)

# S7
shot(7, 14.0, 16.0, "03_Lexus_LFA_drifting_at_race_track.jpg", "50% 50%", (1.15, -20, 10, 1.05, 20, -10))
label("s7a", "NATURALMENTE", 430, 40, W, at=14.0, delay=0.02)
hero("s7b", "SEM", 530, 150, W, at=14.0, anim="slam")
hero("s7c", "TURBO", 680, 300, Y, at=14.0, delay=0.1, anim="slam")

# S8
shot(8, 16.0, 18.0, "13_Lexus_LFA_2011_1.jpg", "50% 50%", (1.05, 15, 0, 1.15, -15, 0))
hero("s8a", "FIBRA DE CARBONO", 330, 92, W, at=16.0, anim="rise", dur=0.28)
odometer("s8n", "1.480", 470, 310, at=16.2, dur=1.0)
label("s8b", "KG", 810, 84, Y, at=16.4, delay=0.1, mono=False, track=4)

# S9
shot(9, 18.0, 20.1, "10_2012_Lexus_LFA_Nurburgring_Edition_in_Emerald_T_Green.jpg", "50% 50%", (1.16, 0, -10, 1.05, 0, 10))
odometer("s9n", "500", 400, 500, at=18.2, dur=0.95)
label("s9a", "UNIDADES NO MUNDO", 960, 42, Y, at=18.2, delay=0.2)
label("s9b", '<span style="background:rgba(0,0,0,.72);padding:6px 20px;border-radius:8px;display:inline-block">2010 – 2012</span>', 1025, 28, W, at=18.6, delay=0.1)

# S10
shot(10, 20.1, 21.7, "15_Tanahashi_Motomachi.jpg", "50% 50%", (1.05, 0, 10, 1.16, 0, -10))
hero("s10a", "MONTADO", 470, 175, W, at=20.1, anim="rise")
hero("s10b", "À MÃO", 640, 175, Y, at=20.1, delay=0.12, anim="slam")
label("s10c", "MOTOMACHI PLANT · TOYOTA CITY", 850, 28, W, at=20.1, delay=0.3)

# S11
shot(11, 21.7, 23.4, "09_Lexus_LFA_engine_bay,_without_bodywork.jpg", "52% 40%", (1.15, 10, 0, 1.06, -10, 0))
hero("s11a", "1 MOTOR =", 440, 165, W, at=21.7, anim="slam")
hero("s11b", "1 ASSINATURA", 610, 165, Y, at=21.7, delay=0.1, anim="slam")
label("s11c", "O ENGENHEIRO ASSINAVA EMBAIXO", 820, 27, W, at=21.7, delay=0.25)

# S12
shot(12, 23.4, 25.5, "05_Lexus_LFA_Exhaust.jpg", "50% 42%", (1.04, 0, 15, 1.16, 0, -15))
hero("s12a", "O DETALHE", 380, 135, W, at=23.4, anim="rise")
hero("s12b", "MAIS ABSURDO", 520, 135, W, at=23.4, delay=0.07, anim="rise")
hero("s12c", "É O SOM", 690, 240, Y, at=23.4, delay=0.16, anim="slam")
flashes.append(23.4)

# S13
shot(13, 25.5, 27.5, "11_Lexus_LFA_yellow.jpg", "50% 50%", (1.15, 20, 0, 1.04, -20, 0))
label("s13a", "A MESMA QUE FAZ PIANOS", 330, 40, Y, at=25.5, delay=0.04)
letters("s13b", "YAMAHA", 450, 265, W, 25.5)
label("s13c", "DESIGN ACÚSTICO DO V10 · SEM ELETRÔNICA", 800, 26, W, at=26.0, delay=0.1)

# S14
shot(14, 27.5, 29.1, "05_Lexus_LFA_Exhaust.jpg", "50% 60%", (1.28, 0, -20, 1.14, 0, 10))
hero("s14a", "AFINADO", 380, 205, W, at=27.5, anim="slam")
hero("s14b", "COMO", 590, 125, Y, at=27.5, delay=0.06, anim="rise")
hero("s14c", "INSTRUMENTO", 710, 165, Y, at=27.5, delay=0.12, anim="slam")

# S15
shot(15, 29.1, 30.5, "04_2011_Lexus_LFA_Low_Rear.jpg", "50% 50%", (1.04, 0, 0, 1.12, 0, 0))
label("s15a", "V10 1LR-GUE · 9.000 RPM", 360, 30, Y, at=29.1, delay=0.04)
hero("s15b", "O RUGIDO", 450, 205, W, at=29.1, anim="rise")
hero("s15c", "DE UM ANJO", 660, 205, Y, at=29.1, delay=0.1, anim="slam")

# S16
shot(16, 30.5, 31.2, "02_Lexus_LFA_at_race_track.jpg", "50% 50%", (1.22, 0, 0, 1.34, 0, 0))
hero("s16a", "O RUGIDO", 430, 215, W, at=30.5, anim="slam")
hero("s16b", "DE UM ANJO", 650, 215, Y, at=30.5, delay=0.06, anim="slam")

# S17 — pausa: só o V10
shot(17, 31.2, 32.2, "05_Lexus_LFA_Exhaust.jpg", "50% 30%", (1.1, 0, 0, 1.24, 0, 0))
hero("s17a", "V10", 300, 500, W, at=31.2, anim="slam")
label("s17b", "RONCO REAL · SEM TRILHA", 860, 36, Y, at=31.2, delay=0.05)
# waveform
bars = []
rnd = random.Random(11)
for i in range(30):
    bars.append('<span class="bar" id="w%d"></span>' % i)
shots_html.append('<div class="wave" id="wave">%s</div>' % "".join(bars))
for i in range(30):
    tcur = 31.2 + i * 0.012
    h0 = 0.12
    seq = [rnd.uniform(0.35, 1.0) for _ in range(5)]
    for k, h in enumerate(seq):
        anims.append({"sel": "#w%d" % i, "from": {"scaleY": h0}, "to": {"scaleY": round(h, 3)},
                      "dur": 0.025, "ease": "none", "at": round(tcur + k * 0.02, 3)})
        h0 = h

# S18
shot(18, 32.2, 34.0, "14_2011_Lexus_LFA_Front.jpg", "50% 50%", (1.04, 0, 10, 1.16, 0, -10), bright=0.86)
label("s18a", "US$ · LANÇAMENTO 2010", 330, 40, Y, at=32.2, delay=0.04)
odometer("s18n", "375.000", 420, 255, at=32.2, dur=1.15)
label("s18b", "DÓLARES", 700, 70, W, at=32.4, delay=0.1, mono=False, track=8)
flashes.append(32.2)

# S19
shot(19, 34.0, 36.3, "10_2012_Lexus_LFA_Nurburgring_Edition_in_Emerald_T_Green.jpg", "50% 35%", (1.16, 0, 0, 1.04, 0, 0))
label("s19a", "HOJE", 290, 66, Y, at=34.0, delay=0.04, track=14)
odometer("s19n", "800.000+", 400, 225, at=34.0, dur=1.2)
label("s19b", "US$ · MAIS QUE O DOBRO", 690, 46, W, at=34.2, delay=0.15)
label("s19c", "MEDIANA 2025 · RECORDE US$ 1,81 MI", 760, 24, M, at=34.6, delay=0.1)

# S20
shot(20, 36.3, 38.0, "01_Lexus_LFA_at_race_track_from_side.jpg", "50% 50%", (1.2, 15, 0, 1.07, -15, 0))
odometer("s20a", "9.000", 320, 265, at=36.3, dur=0.8)
label("s20b", "RPM", 610, 82, Y, at=36.3, delay=0.1, mono=False, track=6)
odometer("s20c", "0,6", 720, 265, at=36.8, dur=0.7)
label("s20d", "SEGUNDOS", 1010, 70, W, at=36.9, delay=0.1, track=12)

# S21
shot(21, 38.0, 41.0, "16_Lexus_LFA_2011_3.jpg", "50% 50%", (1.05, 0, 10, 1.14, 0, -10))
hero("s21a", "SEGUE PRA MAIS", 420, 145, W, at=38.0, anim="rise")
hero("s21b", "MÁQUINAS ASSIM", 585, 145, Y, at=38.0, delay=0.1, anim="slam")
label("s21c", "LEXUS LFA · 500 UNIDADES · V10 4.8", 800, 28, W, at=38.3, delay=0.1)
# seta piscando
shots_html.append('<div class="hero-el" data-layout-ignore id="s21ar" style="top:890px;font-size:110px;color:%s">↓</div>' % Y)
for k in range(3):
    t0 = 38.5 + k * 0.55
    anims.append({"sel": "#s21ar", "from": {"opacity": 0, "y": 0}, "to": {"opacity": 1, "y": 16},
                  "dur": 0.25, "ease": "power2.out", "at": t0})
    anims.append({"sel": "#s21ar", "from": {"opacity": 1, "y": 16}, "to": {"opacity": 0, "y": 0},
                  "dur": 0.25, "ease": "power2.in", "at": t0 + 0.27})

# ---------- CAPTIONS ----------
lines = json.load(open(os.path.join(B, "build", "lines.json"), encoding="utf-8"))
groups = []
for i, ln in enumerate(lines):
    if i == 6:
        k = 9
        groups.append({"start": ln["start"], "end": round(ln["words"][k]["s"] - 0.04, 2), "words": ln["words"][:k]})
        groups.append({"start": ln["words"][k]["s"], "end": ln["end"], "words": ln["words"][k:]})
    else:
        groups.append({"start": ln["start"], "end": ln["end"], "words": [dict(w) for w in ln["words"]]})

caps_html = []
caps_data = []
for gi, g in enumerate(groups):
    wid = "cap%d" % gi
    nxt = groups[gi + 1]["start"] if gi + 1 < len(groups) else 99
    end = min(g["end"], nxt - 0.04)
    if g["words"][-1]["t"] == "anjo.":
        end = 31.15
    if gi == len(groups) - 1:
        end = 40.96
    spans = []
    fills = []
    for wi, w in enumerate(g["words"]):
        fid = "%s-w%d" % (wid, wi)
        spans.append('<span class="w">%s<span class="wf" id="%s">%s</span></span>' % (esc(w["t"]), fid, esc(w["t"])))
        fills.append({"sel": "#" + fid, "at": round(w["s"], 2)})
    caps_html.append('<div class="cap" id="%s" data-layout-allow-overlap><div class="cap-in">%s</div></div>' % (wid, "".join(spans)))
    caps_data.append({"id": wid, "start": g["start"], "end": round(end, 2), "fills": fills})

# ---------- HUD ----------
counter_spans = "".join('<span class="cnt" id="cnt%d">%02d / 21</span>' % (i + 1, i + 1) for i in range(21))
clk_units = "".join('<span class="od-digit">%d</span>' % (i % 10) for i in range(50))
clk_tens = "".join('<span class="od-digit">%d</span>' % i for i in range(5))

hud_html = (
    '<div id="hud">'
    '<div class="hud-tl">LEXUS LFA</div>'
    '<div class="hud-tl2">FOTOS LICENCIADAS · CC BY-SA</div>'
    '<div class="hud-tr">TOYOTA CITY</div>'
    '<div class="clk"><span>00:</span><span class="od-col"><span class="od-strip" id="clk-t">%s</span></span>'
    '<span class="od-col"><span class="od-strip" id="clk-u">%s</span></span></div>'
    '<div class="prog-track"><div id="prog"></div></div>'
    '<div class="cnts">%s</div>'
    '</div>' % (clk_tens, clk_units, counter_spans)
)

flashes_html = "".join('<div class="flash" id="fl%d"></div>' % i for i in range(len(flashes)))

# ---------- CSS ----------
css = """
@font-face{font-family:'Anton';src:url('fonts/anton-400.woff2') format('woff2');font-weight:400;font-display:block}
@font-face{font-family:'Inter';src:url('fonts/inter-700.woff2') format('woff2');font-weight:700;font-display:block}
@font-face{font-family:'Inter';src:url('fonts/inter-900.woff2') format('woff2');font-weight:900;font-display:block}
@font-face{font-family:'JetBrains Mono';src:url('fonts/mono-500.woff2') format('woff2');font-weight:500;font-display:block}
@font-face{font-family:'JetBrains Mono';src:url('fonts/mono-700.woff2') format('woff2');font-weight:700;font-display:block}
*{margin:0;padding:0;box-sizing:border-box}
html,body{margin:0;width:1080px;height:1920px;overflow:hidden;background:#070707}
#root{position:relative;width:1080px;height:1920px;overflow:hidden;background:#070707}
.shot{position:absolute;left:0;top:0;width:1080px;height:1920px;overflow:hidden;background:#000;visibility:hidden}
.shot .photo{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover}
.shot::after{content:"";position:absolute;left:0;top:0;width:1080px;height:1920px;background:rgba(0,0,0,.30);z-index:1;pointer-events:none}
.scrim-top{position:absolute;left:0;top:0;right:0;height:820px;background:linear-gradient(180deg,rgba(0,0,0,.92) 0%,rgba(0,0,0,.62) 45%,rgba(0,0,0,0) 100%);z-index:2}
.scrim-bot{position:absolute;left:0;bottom:0;right:0;height:1150px;background:linear-gradient(0deg,rgba(0,0,0,.97) 0%,rgba(0,0,0,.7) 40%,rgba(0,0,0,0) 100%);z-index:2}
.hero-el{position:absolute;left:0;width:1080px;text-align:center;font-family:'Anton',sans-serif;line-height:.95;letter-spacing:0;white-space:nowrap;z-index:5;opacity:0;text-shadow:0 8px 36px rgba(0,0,0,.95)}
.lbl{position:absolute;left:0;width:1080px;text-align:center;font-weight:700;text-transform:uppercase;white-space:nowrap;z-index:5;opacity:0;text-shadow:0 4px 20px rgba(0,0,0,.95)}
.od{position:absolute;left:0;width:1080px;display:flex;justify-content:center;font-family:'Anton',sans-serif;font-weight:400;line-height:1;height:1em;z-index:5;opacity:0;text-shadow:0 8px 36px rgba(0,0,0,.95)}
.od-col{display:inline-block;position:relative;height:1em;overflow:hidden;width:.54em;vertical-align:top}
.od-strip{display:block;position:absolute;left:0;top:0;width:100%;text-align:center}
.od-digit{display:block;height:1em;line-height:1em}
.od-ch{display:inline-block;height:1em;line-height:1em}
.wave{position:absolute;left:0;width:1080px;top:960px;height:170px;display:flex;align-items:center;justify-content:center;gap:8px;z-index:5}
.wave .bar{display:block;width:14px;height:160px;background:#FFD400;border-radius:4px;transform-origin:50% 50%;transform:scaleY(.12)}
#vignette{position:absolute;left:0;top:0;width:1080px;height:1920px;z-index:30;background:radial-gradient(ellipse at 50% 45%,rgba(0,0,0,0) 45%,rgba(0,0,0,.55) 100%);pointer-events:none}
#grain{position:absolute;left:0;top:0;width:1080px;height:1920px;z-index:31;background-image:url('assets/grain.png');background-size:540px 960px;opacity:.09;mix-blend-mode:overlay;pointer-events:none}
#hud{position:absolute;left:0;top:0;width:1080px;height:1920px;z-index:35;pointer-events:none}
.hud-tl{position:absolute;left:64px;top:92px;font-family:'Anton',sans-serif;font-size:36px;color:#fff;letter-spacing:3px;line-height:1}
.hud-tl2{position:absolute;left:64px;top:138px;font-family:'JetBrains Mono',monospace;font-weight:500;font-size:17px;color:#b5b5b5;letter-spacing:2px}
.hud-tr{position:absolute;right:64px;top:100px;font-family:'JetBrains Mono',monospace;font-weight:500;font-size:19px;color:#b5b5b5;letter-spacing:3px}
.clk{position:absolute;right:64px;top:128px;display:flex;align-items:flex-start;font-family:'JetBrains Mono',monospace;font-weight:700;font-size:26px;color:#FFD400;line-height:1.2;height:31px}
.clk .od-col{height:31px;width:20px;font-size:26px}
.clk .od-digit{height:31px;line-height:31px}
.prog-track{position:absolute;left:64px;top:184px;width:952px;height:4px;background:rgba(255,255,255,.18);overflow:hidden}
#prog{width:952px;height:4px;background:#FFD400;transform-origin:0 50%;transform:scaleX(0)}
.cnts{position:absolute;left:64px;top:1632px;font-family:'JetBrains Mono',monospace;font-weight:700;font-size:22px;color:#fff;letter-spacing:2px}
.cnt{position:absolute;left:0;top:0;opacity:0;white-space:nowrap}
.cap{position:absolute;left:64px;width:952px;top:1080px;height:348px;display:flex;align-items:flex-end;justify-content:center;z-index:50;opacity:0}
.cap-in{display:block;text-align:center;font-family:'Inter',sans-serif;font-weight:900;font-size:62px;line-height:1.1;letter-spacing:-1.5px;color:#fff;text-transform:uppercase;-webkit-text-stroke:5px rgba(0,0,0,.9);paint-order:stroke fill}
.w{display:inline-block;position:relative;margin:0 12px 0 0;white-space:nowrap}
.wf{position:absolute;left:0;top:0;color:#FFD400;opacity:0}
.flash{position:absolute;left:0;top:0;width:1080px;height:1920px;background:#fff;opacity:0;z-index:60;pointer-events:none}
"""

# ---------- JS DATA ----------
data = {
    "total": TOTAL,
    "shots": kbs,
    "anims": anims,
    "caps": caps_data,
    "flashes": flashes,
    "clkSets": [{"sel": "#clk-u", "y": round(-2.0 * k, 2), "at": k} for k in range(1, 42)]
                + [{"sel": "#clk-t", "y": round(-20.0 * k, 2), "at": 10 * k} for k in range(1, 5)],
    "cnt": [{"sel": "#cnt%d" % (i + 1), "at": kbs[i]["start"], "end": kbs[i]["end"]} for i in range(21)],
}

js = """
(function(){
  var D = %s;
  var tl = gsap.timeline({paused:true});
  D.shots.forEach(function(s,i){
    var id='#sh'+(i+1);
    tl.set(id,{visibility:'visible'},s.start);
    tl.set(id,{visibility:'hidden'},s.end);
    var img=document.querySelector(id+' img');
    var k=s.kb;
    tl.fromTo(img,{scale:k[0],x:k[1],y:k[2]},{scale:k[3],x:k[4],y:k[5],duration:(s.end-s.start),ease:'none'},s.start);
  });
  D.anims.forEach(function(a){
    var to=Object.assign({},a.to); to.duration=a.dur; to.ease=a.ease;
    tl.fromTo(a.sel,a.from,to,a.at);
  });
  D.caps.forEach(function(c){
    tl.set('#'+c.id,{opacity:1},c.start);
    tl.set('#'+c.id,{opacity:0},c.end);
    c.fills.forEach(function(f){ tl.set(f.sel,{opacity:1},f.at); });
  });
  D.cnt.forEach(function(c){
    tl.set(c.sel,{opacity:1},c.at);
    tl.set(c.sel,{opacity:0},c.end);
  });
  D.clkSets.forEach(function(c){ tl.set(c.sel,{yPercent:c.y},c.at); });
  tl.fromTo('#prog',{scaleX:0},{scaleX:1,duration:D.total,ease:'none'},0);
  D.flashes.forEach(function(t,i){
    var id='#fl'+i;
    tl.set(id,{opacity:0.7},t);
    tl.to(id,{opacity:0,duration:0.22,ease:'power2.out'},t);
  });
  window.__timelines = window.__timelines || {};
  window.__timelines['main'] = tl;
  tl.seek(0);
})();
""" % json.dumps(data, ensure_ascii=False)

html = """<!doctype html>
<html lang="pt-BR" data-resolution="portrait">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=1080, height=1920">
<script src="gsap.min.js"></script>
<style>%s</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="%.1f" data-width="1080" data-height="1920">
%s
<div id="vignette"></div>
<div id="grain"></div>
%s
%s
%s
</div>
<script>%s</script>
</body>
</html>
""" % (css, TOTAL, "\n".join(shots_html), hud_html, "\n".join(caps_html), flashes_html, js)

open(os.path.join(HF, "index.html"), "w", encoding="utf-8").write(html)
print("compose ok", len(html), "bytes, shots", len(kbs), "anims", len(anims), "caps", len(caps_data))
