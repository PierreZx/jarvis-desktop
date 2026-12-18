# -*- coding: utf-8 -*-
"""Mux: render silencioso do HyperFrames + mix.wav -> MP4 final 1080x1920."""
import os, subprocess, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
ESTUDIO = os.path.dirname(os.path.dirname(PROJ))
SILENT = os.path.join(PROJ, "hf", "renders", "lexus-lfa-video-silent.mp4")
MIX = os.path.join(PROJ, "assets", "mix.wav")
OUT = os.path.join(ESTUDIO, "exportação", "lexus-lfa", "lexus-lfa-reel-video-1080x1920.mp4")
FF = shutil.which("ffmpeg") or r"C:\ffmpeg\bin\ffmpeg.exe"
FP = shutil.which("ffprobe") or r"C:\ffmpeg\bin\ffprobe.exe"

if not os.path.exists(SILENT):
    print("faltando", SILENT); sys.exit(1)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
subprocess.run([FF, "-y", "-v", "error", "-i", SILENT, "-i", MIX,
                "-map", "0:v:0", "-map", "1:a:0",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                "-ar", "48000", "-ac", "2", "-t", "41.0",
                "-movflags", "+faststart", OUT], check=True)
print(subprocess.run([FP, "-v", "error", "-show_entries",
                      "format=duration,size,bit_rate:stream=codec_name,width,height,r_frame_rate",
                      "-of", "default=noprint_wrappers=1", OUT], capture_output=True, text=True).stdout)
print("final:", OUT)
