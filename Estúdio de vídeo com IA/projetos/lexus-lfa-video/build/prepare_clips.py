# -*- coding: utf-8 -*-
"""Corta os 21 planos do vídeo bruto e exporta clipes verticais 1080x1920 30fps.

Config em build/shots.json (id, start, end, src [in, out], cx = centro horizontal
em % da largura da fonte 3840, ch = altura do crop em px (2160 = plano cheio,
menos = mais fechado)). Duracao de saida = end - start (setpts ajusta a velocidade).
"""
import os, json, shutil, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
ESTUDIO = os.path.dirname(os.path.dirname(PROJ))
SRC = os.path.join(ESTUDIO, "vídeo bruto", "lexus-lfa-shax.mp4")
OUTDIR = os.path.join(PROJ, "hf", "assets", "video")
CFG = os.path.join(HERE, "shots.json")
FF = shutil.which("ffmpeg") or r"C:\ffmpeg\bin\ffmpeg.exe"
FP = shutil.which("ffprobe") or r"C:\ffmpeg\bin\ffprobe.exe"

SW, SH = 3840, 2160

def main():
    shots = json.load(open(CFG, encoding="utf-8"))
    os.makedirs(OUTDIR, exist_ok=True)
    for s in shots:
        sid = s["id"]
        out_dur = round(s["end"] - s["start"], 3)
        src_a, src_b = s["src"]
        src_dur = src_b - src_a
        factor = out_dur / src_dur
        ch = int(s.get("ch", SH))
        cw = int(round(ch * 9 / 16))
        x = int(round(s["cx"] / 100.0 * SW - cw / 2))
        x = max(0, min(SW - cw, x))
        y = (SH - ch) // 2
        vf = ("setpts=%.6f*PTS,fps=30,crop=%d:%d:%d:%d,"
              "scale=1080:1920:flags=lanczos,setsar=1,format=yuv420p"
              % (factor, cw, ch, x, y))
        out = os.path.join(OUTDIR, "shot%02d.mp4" % sid)
        nframes = int(round(out_dur * 30))
        cmd = [FF, "-y", "-loglevel", "error", "-ss", "%.3f" % src_a,
               "-t", "%.3f" % src_dur, "-i", SRC, "-vf", vf, "-an",
               "-c:v", "libx264", "-preset", "medium", "-crf", "15",
               "-frames:v", str(nframes), "-r", "30",
               "-movflags", "+faststart", out]
        subprocess.run(cmd, check=True)
        p = subprocess.run([FP, "-v", "error", "-show_entries",
                            "format=duration,size", "-of", "csv=p=0", out],
                           capture_output=True, text=True)
        print("shot%02d  src %.2f-%.2f (%.2fs) -> %.2fs (x%.3f)  cx=%d%% ch=%d  %s"
              % (sid, src_a, src_b, src_dur, out_dur, 1.0 / factor, s["cx"], ch, p.stdout.strip()))

if __name__ == "__main__":
    main()
