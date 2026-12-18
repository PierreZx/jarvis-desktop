import subprocess

FF = r"C:\ffmpeg\bin\ffmpeg.exe"
B = r"C:\Users\Hugo Pierre\Jarvis\Estúdio de vídeo com IA\projetos\lexus-lfa"
A = B + r"\assets"

premix_chain = (
    "[0:a]asplit=2[vo][key];"
    "[1:a]volume=0.30[mus];"
    "[2:a]volume=0.60[sx];"
    "[3:a]aresample=48000,aformat=channel_layouts=stereo,adelay=31150|31150[v10];"
    "[mus][key]sidechaincompress=threshold=0.025:ratio=8:attack=5:release=280:makeup=1[duck];"
    "[vo][duck][sx][v10]amix=inputs=4:normalize=0:duration=longest,"
    "atrim=0:41,apad=whole_dur=41[pre]"
)
subprocess.run([FF, "-y", "-v", "error",
                "-i", A + r"\vo_shift.wav", "-i", A + r"\music.wav", "-i", A + r"\sfx.wav", "-i", A + r"\v10_roar.wav",
                "-filter_complex", premix_chain, "-map", "[pre]", "-ar", "48000", "-ac", "2", A + r"\premix.wav"], check=True)

subprocess.run([FF, "-y", "-v", "error", "-i", A + r"\premix.wav",
                "-af", "volume=1.4dB,aresample=48000",
                "-ar", "48000", "-ac", "2", A + r"\mix.wav"], check=True)
print("mix ok")
