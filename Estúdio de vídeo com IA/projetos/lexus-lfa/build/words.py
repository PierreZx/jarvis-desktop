import numpy as np, json, sys
from faster_whisper import WhisperModel

raw = sys.argv[1]
outp = sys.argv[2]
a = np.fromfile(raw, dtype=np.float32)
m = WhisperModel("small", device="cpu", compute_type="int8")
segs, info = m.transcribe(a, language="pt", word_timestamps=True)
out = []
for s in segs:
    for w in s.words:
        out.append({"w": w.word.strip(), "s": round(w.start, 2), "e": round(w.end, 2)})
with open(outp, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, indent=0)
print(len(out))
print(" ".join(o["w"] + "@" + str(o["s"]) for o in out))
