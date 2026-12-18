import json, re, difflib, sys

WF = r"C:\Users\Hugo Pierre\Jarvis\Estúdio de vídeo com IA\projetos\lexus-lfa\build\words.json"
OUT = r"C:\Users\Hugo Pierre\Jarvis\Estúdio de vídeo com IA\projetos\lexus-lfa\build\lines.json"
SHIFT = 1.0  # pausa de 1 s inserida em 31.20
PAUSE_AT = 31.20
TOTAL_NARR = 39.84

raw = json.load(open(WF, encoding="utf-8"))

# junta tokens numéricos quebrados: "0" + ",6"  /  "1" + ".480"
merged = []
for t in raw:
    if merged and re.match(r"^[.,]\d", t["w"]) and re.match(r"^\d+$", merged[-1]["w"]):
        merged[-1]["w"] += t["w"]
        merged[-1]["e"] = t["e"]
    else:
        merged.append(dict(t))

def norm(s):
    s = s.lower()
    s = s.replace("vírgula", ",")
    s = re.sub(r"[.,:;!?\"]", "", s)
    s = s.replace("-", "")
    return s

def sim(a, b):
    return difflib.SequenceMatcher(None, a, b).ratio()

lines = [
    (0.00, "0,6 segundos."),
    (1.60, "É o tempo que esse V10 leva da marcha lenta às 9.000 rotações."),
    (5.40, "O ponteiro analógico não conseguia acompanhar: a Lexus criou um conta-giros digital."),
    (9.95, "Esse é o LFA. V10 de 4,8 litros, 552 cavalos, sem turbo."),
    (16.00, "Fibra de carbono. 1.480 quilos. Só quinhentos no mundo."),
    (20.15, "Cada motor montado à mão por um engenheiro, que assinava embaixo."),
    (23.50, "Mas o detalhe mais absurdo é o som: a Yamaha, a mesma que faz pianos, afinou esse V10 como instrumento."),
    (29.00, "O resultado? O rugido de um anjo."),
    (31.25, "No lançamento, 375 mil dólares. Hoje, mais que o dobro."),
    (35.40, "9.000 rotações em 0,6 segundos. Segue pra mais máquinas assim."),
]

# tokens whisper por linha (janela de tempo)
wt = merged
line_tokens = []
for i, (st, text) in enumerate(lines):
    en = lines[i + 1][0] if i + 1 < len(lines) else 99
    line_tokens.append([t for t in wt if st - 0.35 <= t["s"] < en - 0.35])

out_lines = []
for (st, text), toks in zip(lines, line_tokens):
    words = text.split()
    mine = [norm(w) for w in words]
    theirs = [norm(t["w"]) for t in toks]
    times = [None] * len(words)
    sm = difflib.SequenceMatcher(None, mine, theirs, autojunk=False)
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                times[i1 + k] = toks[j1 + k]["s"]
        elif tag == "replace":
            n_mine, n_th = i2 - i1, j2 - j1
            if n_th == 0:
                continue
            t0, t1 = toks[j1]["s"], toks[j2 - 1]["e"]
            # tenta casar por similaridade; senão interpola
            for k in range(n_mine):
                if k < n_th and sim(mine[i1 + k], theirs[j1 + k]) > 0.72:
                    times[i1 + k] = toks[j1 + k]["s"]
                else:
                    frac = (k + 0.5) / n_mine
                    times[i1 + k] = round(t0 + frac * (t1 - t0), 2)
    # preenche buracos por interpolação
    known = [(i, t) for i, t in enumerate(times) if t is not None]
    if not known:
        for i in range(len(words)):
            times[i] = round(st + (i / max(1, len(words))) * 10, 2)
    else:
        for i in range(len(words)):
            if times[i] is None:
                prev = max([k for k in known if k[0] < i], default=None)
                nxt = min([k for k in known if k[0] > i], default=None)
                if prev and nxt:
                    times[i] = round(prev[1] + (nxt[1] - prev[1]) * (i - prev[0]) / (nxt[0] - prev[0]), 2)
                elif prev:
                    times[i] = round(prev[1] + 0.4, 2)
                else:
                    times[i] = round(nxt[1] - 0.4, 2)
    # monotônico
    for i in range(1, len(words)):
        if times[i] < times[i - 1]:
            times[i] = times[i - 1]

    def shift(t):
        return t + SHIFT if t >= PAUSE_AT else t

    start = shift(min(times))
    end_line = shift(times[-1] + 0.55)
    out_lines.append({
        "start": round(start, 2),
        "end": round(end_line, 2),
        "words": [{"t": w, "s": round(shift(t), 2)} for w, t in zip(words, times)],
    })

json.dump(out_lines, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
for ln in out_lines:
    print(round(ln["start"], 2), "-", round(ln["end"], 2), "|", " ".join(f"{w['t']}@{w['s']}" for w in ln["words"]))
