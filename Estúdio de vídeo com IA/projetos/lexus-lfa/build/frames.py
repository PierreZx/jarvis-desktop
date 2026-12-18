import subprocess, numpy as np, io
from PIL import Image

FF = r"C:\ffmpeg\bin\ffmpeg.exe"
mp4 = r"C:\Users\Hugo Pierre\Jarvis\Estúdio de vídeo com IA\projetos\lexus-lfa\hf\renders\lexus-silent.mp4"
ts = [1, 4, 6.5, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 28.5, 30, 31.7, 33, 35, 37, 39, 40.5]
for t in ts:
    out = subprocess.run([FF, "-v", "error", "-ss", str(t), "-i", mp4, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"], capture_output=True)
    im = Image.open(io.BytesIO(out.stdout)).convert("RGB")
    a = np.asarray(im).astype(np.float32)
    lum = a.mean(axis=2)
    yellow = ((a[:, :, 0] > 200) & (a[:, :, 1] > 170) & (a[:, :, 2] < 90)).sum()
    white = ((a[:, :, 0] > 235) & (a[:, :, 1] > 235) & (a[:, :, 2] > 235)).sum()
    print("t=%5.1f lum=%6.1f std=%6.1f yellow=%7d white=%7d" % (t, lum.mean(), lum.std(), yellow, white))
