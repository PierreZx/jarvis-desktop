# -*- coding: utf-8 -*-
"""Gera a narracao do curta com edge-tts (pt-BR) e grava os tempos por palavra.

Uso:  python nar.py [voice] [rate]
Saidas: audio/vo.mp3, audio/vo.wav, audio/vo.words.json, audio/sentences.json
"""
import asyncio
import json
import os
import subprocess
import sys

import edge_tts

HERE = os.path.dirname(os.path.abspath(__file__))
AUD = os.path.join(HERE, "audio")
FF = r"C:\ffmpeg\bin\ffmpeg.exe"

VOICE = sys.argv[1] if len(sys.argv) > 1 else "pt-BR-AntonioNeural"
RATE = sys.argv[2] if len(sys.argv) > 2 else "+8%"


async def run():
    os.makedirs(AUD, exist_ok=True)
    lines = json.load(open(os.path.join(HERE, "script.json"), encoding="utf-8"))
    text = " ".join(lines)
    com = edge_tts.Communicate(text, VOICE, rate=RATE, boundary="WordBoundary")
    words = []
    mp3 = os.path.join(AUD, "vo.mp3")
    with open(mp3, "wb") as f:
        async for ch in com.stream():
            if ch["type"] == "audio":
                f.write(ch["data"])
            elif ch["type"] == "WordBoundary":
                words.append({"t": round(ch["offset"] / 1e7, 3),
                              "d": round(ch["duration"] / 1e7, 3),
                              "w": ch["text"]})
    json.dump(words, open(os.path.join(AUD, "vo.words.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    wav = os.path.join(AUD, "vo.wav")
    subprocess.run([FF, "-y", "-v", "error", "-i", mp3, "-ac", "1", "-ar", "44100", wav], check=True)
    dur = float(subprocess.run([r"C:\ffmpeg\bin\ffprobe.exe", "-v", "error", "-show_entries", "format=duration",
                                "-of", "csv=p=0", wav], capture_output=True, text=True).stdout.strip())
    print("voice", VOICE, "rate", RATE, "words", len(words), "dur", round(dur, 2))
    # mapa de frases -> inicio/fim (usando contagem de palavras de cada frase)
    sentences = []
    i = 0
    for s in lines:
        n = len(s.split())
        w0 = words[i] if i < len(words) else None
        w1 = words[min(i + n, len(words)) - 1] if words else {"t": 0, "d": 0}
        sentences.append({"text": s, "start": w0["t"] if w0 else 0, "end": round(w1["t"] + w1["d"], 3)})
        i += n
    json.dump(sentences, open(os.path.join(AUD, "sentences.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    for s in sentences:
        print("%6.2f - %6.2f  %s" % (s["start"], s["end"], s["text"]))
    print("last word", words[-1])


asyncio.run(run())
