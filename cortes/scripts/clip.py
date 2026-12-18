#!/usr/bin/env python3
"""clip.py - pipeline de cortes verticais (9:16) para Shorts/Reels/TikTok.

Etapas independentes, cada uma grava um artefato JSON reutilizavel:

  doctor      checa dependencias (ffmpeg, ffprobe, yt-dlp, faster-whisper, cv2)
  probe       metadados de um arquivo de video/audio
  fetch       baixa audio (ou trechos de video) de uma URL
  transcribe  transcreve com timestamp por palavra -> transcript.json
  candidates  monta janelas de corte por frase + score heuristico -> candidates.json
  cut         corta, reenquadra 9:16, queima legenda karaoke, normaliza audio
  qc          verifica duracao, resolucao, codec e loudness do resultado

Sem chave de API e sem nuvem: tudo roda local. A escolha dos melhores
trechos pode ser feita por um agente lendo candidates.json e reescrevendo
clips.json (formato documentado em `candidates --help`).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import unicodedata
from pathlib import Path

from editing import CAPTION_PRESETS, ass_escape_text, compile_overlays, normalize_edit

# ----------------------------------------------------------------------------
# utilidades
# ----------------------------------------------------------------------------

VIDEO_EXT = {".mp4", ".mkv", ".webm", ".mov", ".m4v", ".avi", ".flv", ".ts"}
AUDIO_EXT = {".m4a", ".mp3", ".wav", ".opus", ".ogg", ".flac", ".aac", ".webm"}


def log(msg: str) -> None:
    print(msg, flush=True)


def die(msg: str, code: int = 1) -> None:
    print(f"ERRO: {msg}", file=sys.stderr, flush=True)
    raise SystemExit(code)


def which(tool: str) -> str | None:
    found = shutil.which(tool)
    if found:
        return found
    # ferramentas instaladas dentro do venv (ex.: yt-dlp) nao estao no PATH
    exe = tool + (".exe" if os.name == "nt" else "")
    for base in (Path(sys.executable).parent, Path(sys.executable).parent / "Scripts"):
        candidate = base / exe
        if candidate.exists():
            return str(candidate)
    return None


def need(tool: str) -> str:
    path = which(tool)
    if not path:
        die(f"'{tool}' nao encontrado no PATH")
    return path


def run(cmd: list[str], cwd: str | Path | None = None, capture: bool = False) -> subprocess.CompletedProcess:
    log("  $ " + " ".join(str(c) for c in cmd[:6]) + (" ..." if len(cmd) > 6 else ""))
    proc = subprocess.run(
        [str(c) for c in cmd],
        cwd=str(cwd) if cwd else None,
        stdout=subprocess.PIPE if capture else None,
        stderr=subprocess.PIPE if capture else None,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if proc.returncode != 0:
        tail = ((proc.stderr or "") + (proc.stdout or ""))[-1200:]
        die(f"comando falhou ({proc.returncode}): {' '.join(str(c) for c in cmd[:4])}\n{tail}")
    return proc


def ffprobe_json(path: Path) -> dict:
    need("ffprobe")
    proc = run(["ffprobe", "-v", "error", "-print_format", "json",
                "-show_format", "-show_streams", str(path)], capture=True)
    return json.loads(proc.stdout)


def media_info(path: Path) -> dict:
    data = ffprobe_json(path)
    v = next((s for s in data.get("streams", []) if s.get("codec_type") == "video"), None)
    a = next((s for s in data.get("streams", []) if s.get("codec_type") == "audio"), None)
    duration = float(data.get("format", {}).get("duration") or 0.0)
    info = {
        "path": str(path),
        "duration": round(duration, 3),
        "size_mb": round(path.stat().st_size / 1_048_576, 1) if path.exists() else None,
        "video": None,
        "audio": None,
    }
    if v:
        info["video"] = {
            "codec": v.get("codec_name"),
            "width": int(v.get("width") or 0),
            "height": int(v.get("height") or 0),
            "fps": v.get("avg_frame_rate"),
        }
    if a:
        info["audio"] = {
            "codec": a.get("codec_name"),
            "channels": int(a.get("channels") or 0),
            "sample_rate": a.get("sample_rate"),
        }
    return info


def safe_name(text: str, limit: int = 48) -> str:
    text = unicodedata.normalize("NFKD", text or "")
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r"[^A-Za-z0-9 _-]+", "", text).strip()
    text = re.sub(r"\s+", "_", text)
    return (text[:limit] or "corte").strip("_")


# ----------------------------------------------------------------------------
# doctor
# ----------------------------------------------------------------------------

def cmd_doctor(args) -> None:
    ok = True
    log("== binarios")
    for tool in ("ffmpeg", "ffprobe"):
        path = which(tool)
        log(f"  {tool:10s} {'OK  ' + path if path else 'FALTANDO'}")
        ok &= bool(path)

    log("== ffmpeg capacidades")
    if which("ffmpeg"):
        proc = run(["ffmpeg", "-hide_banner", "-filters"], capture=True)
        for feature in ("ass", "subtitles", "crop", "loudnorm", "scale"):
            present = re.search(rf"^\s*\S+\s+{feature}\s", proc.stdout, re.M) is not None
            log(f"  filtro {feature:11s} {'OK' if present else 'AUSENTE'}")
            ok &= present

    log("== python")
    for mod in ("faster_whisper", "yt_dlp", "cv2", "numpy"):
        try:
            __import__(mod)
            log(f"  {mod:15s} OK")
        except Exception as exc:  # noqa: BLE001
            log(f"  {mod:15s} FALTANDO ({exc})")
            if mod in ("faster_whisper", "yt_dlp"):
                ok = False

    log("== modelos whisper em cache")
    cache = Path(os.environ.get("HF_HOME", Path.home() / ".cache" / "huggingface")) / "hub"
    if cache.exists():
        found = [p.name for p in cache.glob("*faster-whisper*")]
        log("  " + (", ".join(found) if found else "nenhum (baixa no 1o transcribe)"))
    else:
        log("  cache inexistente (baixa no 1o transcribe)")

    log("== GPU")
    if which("nvidia-smi"):
        proc = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"],
                              capture_output=True, text=True)
        log("  " + (proc.stdout.strip() or "sem resposta"))
    else:
        log("  sem nvidia-smi (usa CPU)")

    log("== disco")
    if os.name == "nt":
        free = shutil.disk_usage(Path.cwd().anchor).free / 1_073_741_824
        log(f"  livre no disco: {free:.1f} GB")

    log("\nresultado: " + ("PRONTO" if ok else "INCOMPLETO"))
    if not ok:
        raise SystemExit(2)


# ----------------------------------------------------------------------------
# probe
# ----------------------------------------------------------------------------

def cmd_probe(args) -> None:
    path = Path(args.input).resolve()
    if not path.exists():
        die(f"arquivo nao existe: {path}")
    info = media_info(path)
    print(json.dumps(info, indent=2, ensure_ascii=False))


# ----------------------------------------------------------------------------
# fetch
# ----------------------------------------------------------------------------

def is_url(text: str) -> bool:
    return bool(re.match(r"^https?://", text, re.I))


def cmd_fetch(args) -> None:
    work = Path(args.dir).resolve()
    work.mkdir(parents=True, exist_ok=True)

    if not is_url(args.source):
        src = Path(args.source).resolve()
        if not src.exists():
            die(f"entrada nao existe: {src}")
        if src.suffix.lower() in VIDEO_EXT | AUDIO_EXT:
            target = work / ("source" + src.suffix.lower())
            if not target.exists() or target.stat().st_size != src.stat().st_size:
                shutil.copy2(src, target)
                log(f"copiado: {target}")
            print(json.dumps(media_info(target), indent=2, ensure_ascii=False))
            return
        die(f"extensao nao suportada: {src.suffix}")

    ytdlp = need("yt-dlp")
    quality = ["-S", f"res:{args.max_res},ext:mp4:m4a", "--merge-output-format", "mp4"]
    if args.audio_only:
        pattern = str(work / "audio.%(ext)s")
        cmd = [ytdlp, "-f", "bestaudio/best", "-x", "--audio-format", "m4a",
               "-o", pattern, "--no-playlist", "--no-warnings"]
        if args.cookies_from_browser:
            cmd += ["--cookies-from-browser", args.cookies_from_browser]
        cmd.append(args.source)
        run(cmd)
        candidates = list(work.glob("audio.*"))
        if not candidates:
            die("yt-dlp nao gerou audio")
        print(json.dumps(media_info(candidates[0]), indent=2, ensure_ascii=False))
        return

    if args.sections:
        pattern = str(work / "trecho.%(ext)s")
        cmd = [ytdlp, *quality, "--download-sections", args.sections,
               "--force-keyframes-at-cuts", "-o", pattern, "--no-playlist", "--no-warnings"]
    else:
        pattern = str(work / "source.%(ext)s")
        cmd = [ytdlp, *quality, "-o", pattern, "--no-playlist", "--no-warnings"]

    if args.cookies_from_browser:
        cmd += ["--cookies-from-browser", args.cookies_from_browser]
    if args.cookies:
        cmd += ["--cookies", args.cookies]
    cmd.append(args.source)
    run(cmd)

    made = sorted(work.glob("source.*")) + sorted(work.glob("trecho.*"))
    if not made:
        die("yt-dlp nao gerou arquivo de video")
    for path in made:
        print(json.dumps(media_info(path), indent=2, ensure_ascii=False))


# ----------------------------------------------------------------------------
# transcribe
# ----------------------------------------------------------------------------

def decode_audio(path: Path, sample_rate: int = 16000):
    """Decodifica qualquer midia para float32 mono via ffmpeg (contorna o PyAV)."""
    import numpy as np

    need("ffmpeg")
    proc = subprocess.run(
        ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error",
         "-i", str(path), "-vn", "-f", "s16le", "-acodec", "pcm_s16le",
         "-ac", "1", "-ar", str(sample_rate), "-"],
        capture_output=True)
    if proc.returncode != 0:
        die(f"falha ao decodificar audio: {proc.stderr.decode('utf-8', 'replace')[-600:]}")
    if not proc.stdout:
        die("audio decodificado vazio")
    return np.frombuffer(proc.stdout, np.int16).astype(np.float32) / 32768.0


def cmd_transcribe(args) -> None:
    try:
        from faster_whisper import WhisperModel
    except Exception as exc:  # noqa: BLE001
        die(f"faster_whisper indisponivel: {exc}")

    source = Path(args.input).resolve()
    if not source.exists():
        die(f"arquivo nao existe: {source}")
    out = Path(args.out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)

    log(f"carregando modelo '{args.model}' ({args.device}/{args.compute}) ...")
    model = WhisperModel(args.model, device=args.device, compute_type=args.compute)
    log("decodificando audio ...")
    audio = decode_audio(source)
    log(f"transcrevendo {len(audio) / 16000.0:.1f}s de audio ...")
    segments, info = model.transcribe(
        audio,
        language=args.lang,
        word_timestamps=not args.no_words,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 400},
        beam_size=args.beam,
        condition_on_previous_text=False,
    )

    words: list[dict] = []
    segs: list[dict] = []
    for seg in segments:
        segs.append({"start": round(seg.start, 3), "end": round(seg.end, 3),
                     "text": (seg.text or "").strip()})
        for w in (seg.words or []):
            token = (w.word or "").strip()
            if not token:
                continue
            words.append({"start": round(w.start, 3), "end": round(w.end, 3),
                          "word": token, "prob": round(getattr(w, "probability", 0.0) or 0.0, 3)})
        if len(segs) % 50 == 0:
            log(f"  ... {len(segs)} segmentos, {len(words)} palavras")

    payload = {
        "source": str(source),
        "language": info.language,
        "language_probability": round(getattr(info, "language_probability", 0.0) or 0.0, 4),
        "duration": round(getattr(info, "duration", 0.0) or 0.0, 3),
        "segments": segs,
        "words": words,
    }
    out.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    log(f"ok: {len(words)} palavras, {len(segs)} segmentos -> {out}")


# ----------------------------------------------------------------------------
# candidates
# ----------------------------------------------------------------------------

PT_CUES = {
    "forte": ["porque", "entao", "nunca", "sempre", "erro", "segredo", "verdade",
              "incrivel", "absurdo", "problema", "dica", "truque", "simples",
              "diferente", "melhor", "pior", "caro", "dinheiro", "resultado",
              "aconteceu", "descobri", "aprendi", "maioria", "ninguem", "odeio",
              "amo", "medo", "falhei", "funcio", "funciona", "muda", "virou"],
    "hook": ["imagina", "olha", "escuta", "sabe", "voce", "nunca", "todo mundo",
             "ninguem", "presta atencao", "o problema e", "a verdade e"],
    "vazio": ["ai", "entao ne", "tipo assim", "beleza", "ta bom", "certo",
              "vamos la", "deixa eu ver", "um segundo"],
}
PT_STOP = {"a", "o", "as", "os", "de", "da", "do", "que", "e", "em", "um", "uma",
           "para", "com", "no", "na", "se", "por", "mais", "como", "mas", "eu",
           "voce", "ele", "ela", "isso", "aquilo", "aqui", "ali"}


def norm(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in text if not unicodedata.combining(c))


def sentenceize(words: list[dict], max_words: int = 26, max_gap: float = 0.85) -> list[dict]:
    """Agrupa palavras em frases. Fim de frase por pontuacao, pausa longa ou limite."""
    sentences: list[dict] = []
    current: list[dict] = []

    def flush() -> None:
        if not current:
            return
        sentences.append({
            "start": current[0]["start"],
            "end": current[-1]["end"],
            "text": " ".join(w["word"] for w in current),
            "words": list(current),
        })
        current.clear()

    for word in words:
        if current:
            gap = word["start"] - current[-1]["end"]
            if gap > max_gap:
                flush()
        current.append(word)
        ends_sentence = bool(re.search(r"[.!?;:]+$", word["word"]))
        if ends_sentence or len(current) >= max_words:
            flush()
    flush()
    return sentences


def dangling_start(text: str) -> bool:
    first = norm(text).split(" ")[0] if text else ""
    return first in {"isso", "disso", "isto", "aquilo", "ele", "ela", "eles", "elas",
                     "la", "ai", "entao"} or first in {"mas", "e", "porem"}


def score_window(win: list[dict]) -> tuple[int, dict]:
    text = " ".join(s["text"] for s in win)
    low = norm(text)
    dur = max(0.1, win[-1]["end"] - win[0]["start"])
    tokens = [t for t in re.split(r"\s+", low) if t]
    n_words = len(tokens)

    hook = sum(1 for cue in PT_CUES["hook"] if cue in low)
    strong = sum(1 for cue in PT_CUES["forte"] if cue in low)
    filler = sum(1 for cue in PT_CUES["vazio"] if cue in low)
    questions = text.count("?")
    numbers = len(re.findall(r"\b\d+([.,]\d+)?\b", text))
    exclaims = text.count("!")

    wps = n_words / dur if dur else 0.0
    pace = 100.0 - min(100.0, abs(wps - 2.9) * 30.0)

    parts = {
        "hook": min(100.0, 28.0 + hook * 26.0),
        "density": min(100.0, 30.0 + strong * 11.0 + numbers * 7.0),
        "emotion": min(100.0, 24.0 + exclaims * 16.0 + questions * 14.0 + strong * 5.0),
        "pace": max(0.0, pace),
        "arc": 100.0 if re.search(r"[.!?]$", text.strip()) else 45.0,
        "clean": max(0.0, 100.0 - filler * 22.0),
        "length": 100.0 if 22 <= dur <= 58 else max(0.0, 100.0 - abs(dur - 40.0) * 3.5),
    }
    if dangling_start(win[0]["text"]):
        parts["clean"] *= 0.45

    weights = {"hook": 0.26, "density": 0.18, "emotion": 0.14, "pace": 0.10,
               "arc": 0.12, "clean": 0.12, "length": 0.08}
    total = sum(parts[k] * weights[k] for k in weights)
    detail = {k: round(v, 1) for k, v in parts.items()}
    detail["wps"] = round(wps, 2)
    detail["duration"] = round(dur, 1)
    return int(round(max(0.0, min(100.0, total)))), detail


def build_windows(sentences: list[dict], min_len: float, max_len: float) -> list[list[dict]]:
    windows: list[list[dict]] = []
    n = len(sentences)
    for i in range(n):
        win: list[dict] = []
        for j in range(i, n):
            trial = win + [sentences[j]]
            dur = trial[-1]["end"] - trial[0]["start"]
            if dur > max_len and win:
                break
            win = trial
            if dur >= min_len:
                windows.append(list(win))
                # nao para: continua crescendo ate max_len para explorar variacoes
        if len(windows) > 4000:
            break
    return windows


def overlap(a: dict, b: dict) -> float:
    lo = max(a["start"], b["start"])
    hi = min(a["end"], b["end"])
    inter = max(0.0, hi - lo)
    shorter = min(a["end"] - a["start"], b["end"] - b["start"])
    return inter / shorter if shorter > 0 else 1.0


def cmd_candidates(args) -> None:
    data = json.loads(Path(args.transcript).read_text(encoding="utf-8"))
    words = data.get("words") or []
    if not words:
        die("transcript sem palavras")

    sentences = sentenceize(words, max_words=args.max_words, max_gap=args.max_gap)
    log(f"{len(sentences)} frases detectadas")

    windows = build_windows(sentences, args.min_len, args.max_len)
    log(f"{len(windows)} janelas candidatas geradas")

    scored = []
    for win in windows:
        score, detail = score_window(win)
        scored.append({
            "score": score,
            "start": round(win[0]["start"], 2),
            "end": round(win[-1]["end"], 2),
            "text": " ".join(s["text"] for s in win),
            "first_sentence": win[0]["text"],
            "detail": detail,
        })

    scored.sort(key=lambda c: (-c["score"], c["start"]))
    picked: list[dict] = []
    for cand in scored:
        if all(overlap(cand, p) <= args.max_overlap for p in picked):
            picked.append(cand)
        if len(picked) >= args.top:
            break

    for idx, cand in enumerate(picked, 1):
        cand["id"] = idx

    out = Path(args.out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "source": data.get("source"),
        "language": data.get("language"),
        "total_sentences": len(sentences),
        "candidates": picked,
    }
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    log(f"\n{len(picked)} candidatos -> {out}\n")
    for cand in picked:
        dur = cand["end"] - cand["start"]
        log(f"#{cand['id']:02d} score={cand['score']:3d} {cand['start']:7.1f}s -> {cand['end']:7.1f}s "
            f"({dur:4.1f}s)  {cand['text'][:88]}")


# ----------------------------------------------------------------------------
# legendas ASS (karaoke por palavra)
# ----------------------------------------------------------------------------

ASS_HEADER = """[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Base,{font},{size},{base},&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,{outline},{shadow},2,70,70,{margin},1
{callout_styles}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""


def ass_time(t: float) -> str:
    if t < 0:
        t = 0.0
    h = int(t // 3600)
    m = int((t % 3600) // 60)
    s = t % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def ass_escape(text: str) -> str:
    return ass_escape_text(text)


def build_ass(words: list[dict], start: float, end: float, out: Path,
              group: int = 3, size: int = 86, margin: int = 260,
              style: str = "classic", callouts: list[dict] | None = None) -> int:
    if style not in CAPTION_PRESETS:
        raise ValueError(f"caption_style: preset desconhecido: {style}")
    preset = CAPTION_PRESETS[style]
    callout_styles = ""
    if callouts:
        for name, font_size, border in (("Impact", preset["impact_size"], 1), ("Label", 54, 3)):
            callout_styles += (f"Style: {name},{preset['font']},{font_size},{preset['active']},"
                               "&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,"
                               f"{border},{preset['outline']},{preset['shadow']},5,40,40,0,1\n")
    header = ASS_HEADER.format(size=size, margin=margin, callout_styles=callout_styles, **preset)
    inside = [w for w in words if w["end"] > start + 0.01 and w["start"] < end - 0.01]
    if not inside and not callouts:
        out.write_text(header, encoding="utf-8")
        return 0

    inside = [{"start": max(0.0, w["start"] - start), "end": min(end - start, w["end"] - start),
               "word": w["word"]} for w in inside]

    lines: list[str] = []
    active = "{\\c" + preset["active"] + "&}"
    base = "{\\c" + preset["base"] + "&}"
    for gi in range(0, len(inside), group):
        chunk = inside[gi:gi + group]
        for wi, word in enumerate(chunk):
            ev_start = word["start"] if wi == 0 else word["start"]
            if wi + 1 < len(chunk):
                ev_end = chunk[wi + 1]["start"]
            elif gi + group < len(inside):
                ev_end = min(inside[gi + group]["start"], word["end"] + 0.35)
            else:
                ev_end = word["end"] + 0.30
            if ev_end - ev_start < 0.08:
                ev_end = ev_start + 0.08
            parts = []
            for wj, other in enumerate(chunk):
                token = ass_escape(other["word"])
                parts.append(f"{active}{token}{base}" if wj == wi else token)
            text = " ".join(parts)
            lines.append(f"Dialogue: 0,{ass_time(ev_start)},{ass_time(ev_end)},Base,,0,0,0,,{text}")

    for callout in callouts or []:
        position = (r"{\an5\pos(" + f"{round(callout['x'] * 1080)},"
                    + f"{round(callout['y'] * 1920)}" + ")}")
        lines.append(f"Dialogue: 1,{ass_time(callout['start'])},{ass_time(callout['end'])},"
                     f"{callout['style'].title()},,0,0,0,,{position}{ass_escape(callout['text'])}")

    out.write_text(header + "\n".join(lines) + "\n",
                   encoding="utf-8-sig")
    return len(lines)


# ----------------------------------------------------------------------------
# reframe
# ----------------------------------------------------------------------------

def face_center(video: Path, start: float, duration: float) -> float | None:
    """Detecta o rosto dominante e devolve o centro horizontal normalizado (0..1)."""
    try:
        import cv2
    except Exception:  # noqa: BLE001
        return None

    cascade_path = Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml"
    if not cascade_path.exists():
        return None
    cascade = cv2.CascadeClassifier(str(cascade_path))
    if cascade.empty():
        return None

    step = max(0.5, duration / 12.0)
    samples: list[tuple[float, float]] = []
    cap = cv2.VideoCapture(str(video))
    if not cap.isOpened():
        return None
    try:
        t = 0.0
        while t < duration:
            cap.set(cv2.CAP_PROP_POS_MSEC, (start + t) * 1000.0)
            ok, frame = cap.read()
            if not ok:
                break
            small = cv2.resize(frame, (0, 0), fx=0.4, fy=0.4)
            gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
            faces = cascade.detectMultiScale(gray, scaleFactor=1.12, minNeighbors=6,
                                             minSize=(40, 40))
            if len(faces) > 0:
                fx, fy, fw, fh = max(faces, key=lambda f: f[2] * f[3])
                cx = (fx + fw / 2.0) / small.shape[1]
                samples.append((t, cx))
            t += step
    finally:
        cap.release()

    if not samples:
        return None
    # mediana -> evita cÃ¢mera "pulando" entre rostos
    cxs = sorted(s[1] for s in samples)
    mid = cxs[len(cxs) // 2]
    n = len(cxs)
    if n >= 4:
        mid = sum(cxs[max(0, n // 2 - 2): min(n, n // 2 + 2)]) / len(cxs[max(0, n // 2 - 2): min(n, n // 2 + 2)])
    return max(0.08, min(0.92, mid))


# ----------------------------------------------------------------------------
# cut
# ----------------------------------------------------------------------------

def cmd_cut(args) -> None:
    source = Path(args.video).resolve()
    if not source.exists():
        die(f"video nao existe: {source}")
    recipe_path = Path(args.clips).resolve()
    data = json.loads(recipe_path.read_text(encoding="utf-8"))
    clips = data["clips"] if isinstance(data, dict) else data
    if not clips:
        die("clips.json vazio")
    # Valida o lote inteiro antes de iniciar ate mesmo ffprobe/face detection.
    edits = []
    for index, clip in enumerate(clips):
        try:
            duration = float(clip["end"]) - float(clip["start"])
            edits.append(normalize_edit(clip.get("edit"), duration, recipe_path.parent))
        except (KeyError, TypeError, ValueError) as exc:
            die(f"clips[{index}]: {exc}")
    words = []
    if args.transcript:
        tjson = json.loads(Path(args.transcript).read_text(encoding="utf-8"))
        words = tjson.get("words") or []

    out_dir = Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    tmp = Path(args.tmp or out_dir / "_tmp").resolve()
    tmp.mkdir(parents=True, exist_ok=True)

    info = media_info(source)
    width = (info.get("video") or {}).get("width") or 1920
    height = (info.get("video") or {}).get("height") or 1080
    log(f"fonte: {width}x{height}, {info['duration']:.1f}s")

    target_ratio = 9 / 16
    results = []
    for clip, edit in zip(clips, edits):
        cid = int(clip.get("id", len(results) + 1))
        start = float(clip["start"])
        end = float(clip["end"])
        dur = end - start if clip.get("edit") is not None else max(1.0, end - start)
        title = clip.get("titulo") or clip.get("title") or (clip.get("text") or "")[:40]
        name = f"corte_{cid:02d}_{safe_name(title)}.mp4"
        target = out_dir / name

        # --- geometria do enquadramento
        if width / height >= target_ratio:
            crop_h = height
            crop_w = int(round(height * target_ratio / 2) * 2)
            center = 0.5
            if args.reframe == "face":
                fx = face_center(source, start, dur)
                if fx is not None:
                    center = fx
                    log(f"  rosto em x={fx:.2f}")
                else:
                    log("  nenhum rosto detectado -> centro")
            max_x = width - crop_w
            x = int(max(0, min(max_x, center * width - crop_w / 2)))
            crop = f"crop={crop_w}:{crop_h}:{x}:0"
            scale = "scale=1080:1920:flags=lanczos"
        else:
            pad_w = int(round(height * target_ratio / 2) * 2)
            crop = f"crop={width}:{height}:0:0"
            scale = (f"scale=1080:-2:flags=lanczos,"
                     f"pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=black")

        filters = [crop, scale, "setsar=1"]
        ass_file = None
        has_captions = False
        caption_words = words if args.captions != "none" else []
        if caption_words or edit["callouts"]:
            ass_path = tmp / f"caps_{cid:02d}.ass"
            n_events = build_ass(caption_words, start, end, ass_path,
                                 group=args.caption_group,
                                 size=args.caption_size,
                                 margin=args.caption_margin,
                                 style=edit["caption_style"], callouts=edit["callouts"])
            has_captions = n_events > len(edit["callouts"])
            log(f"  legenda: {n_events} eventos")
            if n_events:
                ass_file = ass_path

        cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
               "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", str(source)]
        if edit["logo"] or edit["images"]:
            inputs, graph = compile_overlays(edit, dur)
            graph = (f"[0:v]{','.join(filters)}[editbase];"
                     + graph.replace("[0:v]", "[editbase]", 1))
            if ass_file:
                graph = graph.replace("[vout]", "[composed]")
                graph += f";[composed]ass={ass_file.name}[vout]"
            cmd += [*inputs, "-filter_complex", graph, "-map", "[vout]", "-map", "0:a?",
                    "-t", f"{dur:.3f}"]
        else:
            if ass_file:
                filters.append(f"ass={ass_file.name}")
            cmd += ["-vf", ",".join(filters)]
        if args.audio_norm:
            cmd += ["-af", "loudnorm=I=-14:TP=-1.5:LRA=11"]
        cmd += ["-c:v", "libx264", "-preset", args.preset, "-crf", str(args.crf),
                "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k",
                "-movflags", "+faststart", "-shortest", str(target)]

        run(cmd, cwd=tmp)
        meta = media_info(target)
        meta.update({"id": cid, "title": title, "clip_start": start, "clip_end": end,
                      "reframe": args.reframe, "captions": has_captions})
        if clip.get("edit") is not None:
            meta["edit"] = edit
        results.append(meta)
        log(f"  -> {target.name} ({meta['size_mb']} MB)")

    manifest = out_dir / "manifest.json"
    manifest.write_text(json.dumps({"source": str(source), "clips": results},
                                   ensure_ascii=False, indent=2), encoding="utf-8")
    log(f"\n{len(results)} cortes em {out_dir}")


# ----------------------------------------------------------------------------
# qc
# ----------------------------------------------------------------------------

def criado_loudness(path: Path) -> dict | None:
    proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", str(path),
         "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
        capture_output=True, text=True, encoding="utf-8", errors="replace")
    match = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", proc.stderr or "", re.S)
    if not match:
        return None
    try:
        return json.loads(match.group(0))
    except json.JSONDecodeError:
        return None


def cmd_qc(args) -> None:
    targets: list[Path] = []
    for pattern in args.input:
        p = Path(pattern)
        if p.is_dir():
            targets += sorted(p.glob("*.mp4"))
        elif p.exists():
            targets.append(p)
        else:
            die(f"nao existe: {pattern}")
    if not targets:
        die("nenhum video encontrado")

    report = []
    for path in targets:
        info = media_info(path)
        v = info.get("video") or {}
        problems = []
        if v.get("width") != 1080 or v.get("height") != 1920:
            problems.append(f"resolucao {v.get('width')}x{v.get('height')} (esperado 1080x1920)")
        if not (args.min_seconds <= info["duration"] <= args.max_seconds):
            problems.append(f"duracao {info['duration']:.1f}s fora de {args.min_seconds}-{args.max_seconds}s")
        if not info.get("audio"):
            problems.append("sem faixa de audio")
        loud = criado_loudness(path)
        lufs = None
        if loud and loud.get("input_i"):
            lufs = float(loud["input_i"])
            if abs(lufs - (-14)) > 3:
                problems.append(f"loudness {lufs:.1f} LUFS (alvo -14)")
        entry = {"file": path.name, "duration": info["duration"],
                 "resolution": f"{v.get('width')}x{v.get('height')}",
                 "lufs": lufs, "size_mb": info["size_mb"],
                 "status": "ok" if not problems else "atencao", "problems": problems}
        report.append(entry)
        flag = "OK   " if not problems else "ATEN."
        log(f"{flag} {path.name:44s} {entry['duration']:6.1f}s {entry['resolution']:10s} "
            f"{'' if lufs is None else f'{lufs:5.1f} LUFS'}")
        for problem in problems:
            log(f"      - {problem}")

    out = Path(args.out) if args.out else None
    if out:
        out.write_text(json.dumps({"clips": report}, ensure_ascii=False, indent=2), encoding="utf-8")
        log(f"\nrelatorio -> {out}")
    if any(r["status"] != "ok" for r in report):
        raise SystemExit(3)


# ----------------------------------------------------------------------------
# auto: pipeline completo
# ----------------------------------------------------------------------------

def cmd_auto(args) -> None:
    """Executa tudo: fetch -> transcribe -> candidates -> clips -> cut -> qc."""
    work = Path(args.work).resolve()
    out = Path(args.out).resolve()
    work.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)

    log("\n=== [1/6] obter midia")
    fetch_ns = argparse.Namespace(source=args.source, dir=str(work),
                                  audio_only=False, sections=None,
                                  cookies_from_browser=args.cookies_from_browser,
                                  cookies=args.cookies, max_res=args.max_res)
    try:
        cmd_fetch(fetch_ns)
    except SystemExit as exc:
        if exc.code:
            die("falha na etapa de download (veja a mensagem acima)")
    midias = [p for p in work.glob("source.*") if p.suffix.lower() in VIDEO_EXT]
    if not midias:
        midias = [p for p in work.glob("*") if p.suffix.lower() in VIDEO_EXT]
    if not midias:
        die("nenhum video encontrado em " + str(work))
    video = max(midias, key=lambda p: p.stat().st_size)
    log(f"video: {video.name}")

    transcript = work / "transcript.json"
    log("\n=== [2/6] transcrever")
    if transcript.exists() and not args.force:
        log(f"reutilizando {transcript}")
    else:
        cmd_transcribe(argparse.Namespace(input=str(video), out=str(transcript),
                                          model=args.model, lang=args.lang,
                                          device=args.device, compute=args.compute,
                                          beam=args.beam, no_words=False))

    candidates = work / "candidates.json"
    log("\n=== [3/6] candidatos")
    cmd_candidates(argparse.Namespace(transcript=str(transcript), out=str(candidates),
                                      top=max(args.num * 3, 10), min_len=args.min_len,
                                      max_len=args.max_len, max_words=26,
                                      max_gap=0.85, max_overlap=args.max_overlap))

    if args.clips:
        clips_path = Path(args.clips).resolve()
        log(f"\n=== [4/6] usando selecao informada: {clips_path}")
    else:
        log(f"\n=== [4/6] selecionando os {args.num} melhores por score")
        payload = json.loads(candidates.read_text(encoding="utf-8"))
        chosen = payload["candidates"][:args.num]
        clips = [{"id": c["id"], "start": c["start"], "end": c["end"],
                  "titulo": c["first_sentence"]} for c in chosen]
        clips_path = work / "clips.json"
        clips_path.write_text(json.dumps({"clips": clips}, ensure_ascii=False, indent=2),
                              encoding="utf-8")

    log("\n=== [5/6] cortar")
    cmd_cut(argparse.Namespace(video=str(video), clips=str(clips_path),
                               transcript=str(transcript), out=str(out),
                               tmp=str(work / "_tmp"), reframe=args.reframe,
                               captions=args.captions, caption_group=args.caption_group,
                               caption_size=args.caption_size,
                               caption_margin=args.caption_margin,
                               audio_norm=True, crf=args.crf, preset=args.preset))

    log("\n=== [6/6] controle de qualidade")
    try:
        cmd_qc(argparse.Namespace(input=[str(out)], out=str(out / "qc.json"),
                                  min_seconds=5.0, max_seconds=95.0))
    except SystemExit as exc:
        if exc.code:
            log("aviso: QC encontrou pontos de atencao (veja acima)")

    log("\n=== PRONTO")
    log(f"cortes: {out}")
    for item in sorted(out.glob("*.mp4")):
        log(f"  - {item.name}")


# ----------------------------------------------------------------------------
# cli
# ----------------------------------------------------------------------------

def main() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            pass

    parser = argparse.ArgumentParser(description="Pipeline de cortes verticais 9:16")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("doctor", help="checa dependencias")
    p.set_defaults(func=cmd_doctor)

    p = sub.add_parser("probe", help="metadados de um arquivo")
    p.add_argument("input")
    p.set_defaults(func=cmd_probe)

    p = sub.add_parser("fetch", help="baixa audio/video de uma URL ou importa arquivo local")
    p.add_argument("source")
    p.add_argument("--dir", default="trabalho")
    p.add_argument("--audio-only", action="store_true")
    p.add_argument("--sections", help="ex.: '*10:00-12:30'")
    p.add_argument("--cookies-from-browser")
    p.add_argument("--cookies")
    p.add_argument("--max-res", type=int, default=720, help="altura maxima do video baixado")
    p.set_defaults(func=cmd_fetch)

    p = sub.add_parser("transcribe", help="transcreve com timestamps por palavra")
    p.add_argument("input")
    p.add_argument("--out", default="trabalho/transcript.json")
    p.add_argument("--model", default="base")
    p.add_argument("--lang", default=None)
    p.add_argument("--device", default="cpu")
    p.add_argument("--compute", default="int8")
    p.add_argument("--beam", type=int, default=1)
    p.add_argument("--no-words", action="store_true", help="omite timestamps por palavra (mais rapido)")
    p.set_defaults(func=cmd_transcribe)

    p = sub.add_parser("candidates", help="gera janelas candidatas com score heuristico")
    p.add_argument("--transcript", default="trabalho/transcript.json")
    p.add_argument("--out", default="trabalho/candidates.json")
    p.add_argument("--top", type=int, default=10)
    p.add_argument("--min-len", type=float, default=22.0)
    p.add_argument("--max-len", type=float, default=62.0)
    p.add_argument("--max-words", type=int, default=26)
    p.add_argument("--max-gap", type=float, default=0.85)
    p.add_argument("--max-overlap", type=float, default=0.35)
    p.set_defaults(func=cmd_candidates)

    p = sub.add_parser("cut", help="corta, reenquadra 9:16 e queima legendas")
    p.add_argument("--video", required=True)
    p.add_argument("--clips", required=True,
                   help="JSON: {clips:[{id,start,end,titulo,edit?}]}; assets relativos a este JSON")
    p.add_argument("--transcript", default=None)
    p.add_argument("--out", default="saida")
    p.add_argument("--tmp", default=None)
    p.add_argument("--reframe", choices=["center", "face"], default="face")
    p.add_argument("--captions", choices=["karaoke", "none"], default="karaoke")
    p.add_argument("--caption-group", type=int, default=3)
    p.add_argument("--caption-size", type=int, default=86)
    p.add_argument("--caption-margin", type=int, default=260)
    p.add_argument("--audio-norm", action="store_true", default=True)
    p.add_argument("--crf", type=int, default=20)
    p.add_argument("--preset", default="veryfast")
    p.set_defaults(func=cmd_cut)

    p = sub.add_parser("qc", help="verifica os cortes finais")
    p.add_argument("input", nargs="+")
    p.add_argument("--out", default=None)
    p.add_argument("--min-seconds", type=float, default=8.0)
    p.add_argument("--max-seconds", type=float, default=90.0)
    p.set_defaults(func=cmd_qc)

    p = sub.add_parser("auto", help="pipeline completo: link -> N cortes prontos")
    p.add_argument("source", help="URL do YouTube/Twitch/Kick ou arquivo local")
    p.add_argument("--num", type=int, default=3)
    p.add_argument("--out", default="saida")
    p.add_argument("--work", default="trabalho")
    p.add_argument("--clips", default=None,
                   help="clips.json com selecao e edit visual opcional por clipe (pula escolha automatica)")
    p.add_argument("--model", default="base")
    p.add_argument("--lang", default="pt")
    p.add_argument("--device", default="cpu")
    p.add_argument("--compute", default="int8")
    p.add_argument("--beam", type=int, default=1)
    p.add_argument("--min-len", type=float, default=22.0)
    p.add_argument("--max-len", type=float, default=62.0)
    p.add_argument("--max-overlap", type=float, default=0.35)
    p.add_argument("--reframe", choices=["center", "face"], default="face")
    p.add_argument("--captions", choices=["karaoke", "none"], default="karaoke")
    p.add_argument("--caption-group", type=int, default=3)
    p.add_argument("--caption-size", type=int, default=86)
    p.add_argument("--caption-margin", type=int, default=260)
    p.add_argument("--crf", type=int, default=20)
    p.add_argument("--preset", default="veryfast")
    p.add_argument("--cookies-from-browser")
    p.add_argument("--cookies")
    p.add_argument("--max-res", type=int, default=720)
    p.add_argument("--force", action="store_true", help="refaz a transcricao mesmo se existir")
    p.set_defaults(func=cmd_auto)

    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
