"""Receitas visuais: validacao pura, ASS e integracao local do render."""
import copy
import argparse
import importlib
import json
import os
from pathlib import Path
import subprocess
import struct
import sys
import tempfile
import unittest
from unittest.mock import patch
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))


def write_png(path, width=4, height=2):
    """Fixture PNG real, sem Pillow/dependencias adicionais."""
    def chunk(kind, data):
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff))
    pixels = (b"\0" + bytes([255, 0, 0, 255]) * width) * height
    path.write_bytes(b"\x89PNG\r\n\x1a\n"
                     + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
                     + chunk(b"IDAT", zlib.compress(pixels)) + chunk(b"IEND", b""))


def write_indexed_png_without_palette(path):
    """PNG CRC-consistente, mas inválido: color type 3 exige PLTE."""
    def chunk(kind, data):
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff))
    ihdr = struct.pack(">IIBBBBB", 1, 1, 8, 3, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
                     + chunk(b"IDAT", zlib.compress(b"\0\0")) + chunk(b"IEND", b""))


def write_indexed_png_palette_after_data(path):
    """PNG CRC-consistente, mas inválido: PLTE precisa preceder o IDAT."""
    def chunk(kind, data):
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff))
    ihdr = struct.pack(">IIBBBBB", 1, 1, 8, 3, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
                     + chunk(b"IDAT", zlib.compress(b"\0\0"))
                     + chunk(b"PLTE", b"\xff\x00\x00") + chunk(b"IEND", b""))


def write_truecolor_png_empty_data_before_palette(path):
    """PLTE é opcional em truecolor, mas não pode surgir após um IDAT vazio."""
    def chunk(kind, data):
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff))
    ihdr = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
                     + chunk(b"IDAT", b"") + chunk(b"PLTE", b"\xff\x00\x00")
                     + chunk(b"IDAT", zlib.compress(b"\0\0\0\0")) + chunk(b"IEND", b""))


class RecipeTests(unittest.TestCase):
    def setUp(self):
        try:
            self.editing = importlib.import_module("editing")
        except ModuleNotFoundError:
            self.fail("Task 1: modulo editing ainda nao implementado")
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        (self.root / "assets").mkdir()
        write_png(self.root / "assets" / "logo.png")
        self.image = {"path": "assets/logo.png", "start": 1, "end": 3,
                      "x": 0.5, "y": 0.2, "width": 0.3}
        self.callout = {"text": "DESTAQUE", "start": 1, "end": 3, "style": "impact"}

    def normalize(self, edit, duration=10):
        return self.editing.normalize_edit(edit, duration, self.root)

    def test_none_and_empty_edit_keep_legacy_defaults(self):
        expected = {"caption_style": "classic", "logo": None, "callouts": [], "images": []}
        self.assertEqual(self.normalize(None), expected)
        self.assertEqual(self.normalize({}), expected)

    def test_all_named_presets_are_accepted(self):
        self.assertEqual(set(self.editing.CAPTION_PRESETS), {"classic", "gaming", "clean", "humor"})
        for style in ("classic", "gaming", "clean", "humor"):
            self.assertEqual(self.normalize({"caption_style": style})["caption_style"], style)

    def test_paths_resolve_against_recipe_not_cwd_without_mutating_recipe(self):
        recipe = {"logo": {"path": "assets/logo.png"}, "images": [self.image],
                  "callouts": [self.callout]}
        original = copy.deepcopy(recipe)
        result = self.normalize(recipe)
        self.assertEqual(Path(result["logo"]["path"]), self.root / "assets" / "logo.png")
        self.assertEqual(result["images"][0]["path"], result["logo"]["path"])
        self.assertEqual(result["logo"]["x"], 0.88)
        self.assertEqual(result["logo"]["y"], 0.08)
        self.assertEqual(result["callouts"][0]["x"], 0.5)
        self.assertEqual(result["callouts"][0]["y"], 0.42)
        self.assertEqual(recipe, original)

    def test_missing_asset_or_path_field_is_rejected(self):
        for field in ("logo", "images"):
            for path in (None, "", "assets/absent.png", "assets"):
                with self.subTest(field=field, path=path):
                    asset = {**self.image, "path": path}
                    if path is None:
                        del asset["path"]
                    if field == "logo":
                        asset = {k: v for k, v in asset.items() if k not in ("start", "end")}
                    with self.assertRaisesRegex(ValueError, field + r".*path"):
                        self.normalize({field: asset if field == "logo" else [asset]})

    def test_non_png_or_invalid_png_is_rejected(self):
        for name in ("video.mp4", "broken.png"):
            (self.root / name).write_bytes(b"not an image")
            with self.assertRaisesRegex(ValueError, r"logo.path"):
                self.normalize({"logo": {"path": name}})

    def test_truncated_corrupted_or_animated_png_is_rejected_before_render(self):
        path = self.root / "assets" / "logo.png"
        valid = path.read_bytes()
        for broken in (valid[:24], valid[:-12], valid[:-1] + b"x",
                       valid[:37] + b"\0\0\0\0acTL\x92\x93\xa4\x2c" + valid[37:]):
            with self.subTest(size=len(broken)):
                path.write_bytes(broken)
                with self.assertRaisesRegex(ValueError, r"logo.path"):
                    self.normalize({"logo": {"path": "assets/logo.png"}})

    def test_indexed_png_without_required_palette_is_rejected_before_render(self):
        for name, writer in (("indexed-no-palette.png", write_indexed_png_without_palette),
                             ("indexed-palette-after-idat.png", write_indexed_png_palette_after_data),
                             ("truecolor-empty-idat-before-palette.png",
                              write_truecolor_png_empty_data_before_palette)):
            with self.subTest(name=name):
                path = self.root / "assets" / name
                writer(path)
                with self.assertRaisesRegex(ValueError, r"logo.path"):
                    self.normalize({"logo": {"path": f"assets/{name}"}})

    def test_missing_required_fields_are_named(self):
        for collection, item, fields in (
            ("images", self.image, ("start", "end", "x", "y", "width")),
            ("callouts", self.callout, ("text", "start", "end", "style")),
        ):
            for field in fields:
                bad = {k: v for k, v in item.items() if k != field}
                with self.subTest(field=field, collection=collection):
                    with self.assertRaisesRegex(ValueError, collection + r"\[0\].*" + field):
                        self.normalize({collection: [bad]})

    def test_unknown_presets_styles_and_fields_are_rejected(self):
        for recipe, field in (({"caption_style": "auto"}, "caption_style"),
                              ({"callouts": [{**self.callout, "style": "boom"}]}, "style"),
                              ({"caption_stlye": "clean"}, "caption_stlye")):
            with self.subTest(recipe=recipe), self.assertRaisesRegex(ValueError, field):
                self.normalize(recipe)

    def test_intervals_are_finite_ordered_and_inside_clip(self):
        for collection, item in (("images", self.image), ("callouts", self.callout)):
            for start, end in ((-1, 2), (3, 3), (4, 2), (1, 11), (float("nan"), 2),
                               (1, float("inf")), (True, 2), ("1", 2)):
                with self.subTest(collection=collection, start=start, end=end):
                    with self.assertRaisesRegex(ValueError, collection + r"\[0\].*(start|end)"):
                        self.normalize({collection: [{**item, "start": start, "end": end}]})
        self.assertEqual(self.normalize({"images": [{**self.image, "start": 0, "end": 10}]})
                         ["images"][0]["end"], 10)

    def test_invalid_geometry_and_opacity_are_rejected(self):
        for field in ("x", "y", "width", "opacity"):
            invalid = [-0.1, 1.1, float("inf"), float("nan"), None, True, "0.5", 10 ** 400]
            if field == "width":
                invalid.append(0)
            for value in invalid:
                with self.subTest(field=field, value=value):
                    with self.assertRaisesRegex(ValueError, "logo." + field):
                        self.normalize({"logo": {"path": "assets/logo.png", field: value}})
        with self.assertRaisesRegex(ValueError, r"callouts\[0\].x"):
            self.normalize({"callouts": [{**self.callout, "x": 2}]})
        with self.assertRaisesRegex(ValueError, r"images\[0\].width"):
            self.normalize({"images": [{**self.image, "width": 0}]})

    def test_invalid_structure_and_empty_text_are_rejected(self):
        for recipe, field in (([], "edit"), ({"logo": []}, "logo"),
                              ({"callouts": None}, "callouts"), ({"images": {}}, "images"),
                              ({"callouts": [None]}, "callouts"),
                              ({"callouts": [{**self.callout, "text": "  "}]}, "text")):
            with self.subTest(recipe=recipe), self.assertRaisesRegex(ValueError, field):
                self.normalize(recipe)
        for duration in (0, -1, float("nan"), float("inf")):
            with self.assertRaisesRegex(ValueError, "clip_duration"):
                self.normalize(None, duration)

    def test_ass_escape_neutralizes_tags_literal_slashes_and_linebreaks(self):
        escaped = self.editing.ass_escape_text("Oi {\\pos(0,0)}\\N\r\nlinha\rfim\x00")
        self.assertEqual(escaped, "Oi ｛＼pos(0,0)｝＼N\\Nlinha\\Nfim ")
        self.assertNotIn("{", escaped)
        self.assertNotIn("\n", escaped)


class RenderTests(unittest.TestCase):
    def setUp(self):
        self.clip = importlib.import_module("clip")
        self.editing = importlib.import_module("editing")
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.ass = self.root / "test.ass"
        self.words = [{"start": 11, "end": 11.5, "word": "Oi"}]

    def test_ass_presets_emit_distinct_base_active_colors_and_outline(self):
        for style, base, active, outline in (
            ("classic", "&H00FFFFFF", "&H0000FFFF", 7),
            ("gaming", "&H0000FFFF", "&H000080FF", 8),
            ("clean", "&H00FFFFFF", "&H00FFFF00", 4),
            ("humor", "&H0000FFFF", "&H00FF80FF", 9),
        ):
            with self.subTest(style=style):
                self.clip.build_ass(self.words, 10, 15, self.ass, style=style)
                text = self.ass.read_text(encoding="utf-8-sig")
                self.assertIn(f"Style: Base,Arial,86,{base},", text)
                self.assertIn(f"{{\\c{active}&}}Oi", text)
                self.assertIn(f",1,{outline},", text)

    def test_callouts_render_without_transcript_at_relative_time_and_position(self):
        events = [{"text": "{\\pos(0,0)}\nOi", "start": 1.25, "end": 2.75,
                   "style": "impact", "x": 0.5, "y": 0.42},
                  {"text": "Nota", "start": 3, "end": 4,
                   "style": "label", "x": 0.25, "y": 0.2}]
        count = self.clip.build_ass([], 10, 15, self.ass, style="humor", callouts=events)
        text = self.ass.read_text(encoding="utf-8-sig")
        self.assertEqual(count, 2)
        self.assertIn("Style: Impact,Arial,112,", text)
        self.assertIn("Style: Label,Arial,54,", text)
        self.assertIn(r"Dialogue: 1,0:00:01.25,0:00:02.75,Impact,,0,0,0,,{\an5\pos(540,806)}", text)
        self.assertIn(r"Dialogue: 1,0:00:03.00,0:00:04.00,Label,,0,0,0,,{\an5\pos(270,384)}Nota", text)
        self.assertIn("｛＼pos(0,0)｝\\NOi", text)

    def test_transcript_text_cannot_inject_ass_events(self):
        self.clip.build_ass([{"start": 0, "end": 1, "word": "{\\b0}\\N\r\nOi"}], 0, 2, self.ass)
        text = self.ass.read_text(encoding="utf-8-sig")
        self.assertNotIn(r"{\b0}", text)
        self.assertIn("｛＼b0｝＼N\\NOi", text)

    def test_overlay_graph_uses_video_only_inputs_center_geometry_and_intervals(self):
        logo = self.root / "logo com espaco.png"
        write_png(logo)
        edit = self.editing.normalize_edit({"logo": {"path": str(logo)},
            "images": [{"path": str(logo), "start": 1.25, "end": 3.5,
                        "x": 0.5, "y": 0.2, "width": 0.3}]}, 5, self.root)
        self.assertTrue(hasattr(self.editing, "compile_overlays"), "Task 2: compile_overlays ausente")
        inputs, graph = self.editing.compile_overlays(edit, 5, first_input_index=2)
        self.assertEqual(inputs.count("-i"), 2)
        self.assertEqual(inputs.count("-an"), 2)
        self.assertEqual(inputs.count("-loop"), 2)
        self.assertEqual(inputs[inputs.index("-i") + 1], str(logo))
        self.assertIn("[2:v]", graph)
        self.assertIn("[3:v]", graph)
        self.assertIn("scale=324:-1", graph)
        self.assertIn("colorchannelmixer=aa=0.85", graph)
        self.assertIn("x=W*0.5-w/2:y=H*0.2-h/2", graph)
        self.assertIn("enable='gte(t,1.25)*lt(t,3.5)'", graph)
        self.assertTrue(graph.startswith("[0:v]"))
        self.assertTrue(graph.endswith("[vout]"))
        self.assertNotIn(":a]", graph)
        self.assertNotIn(str(logo), graph)  # Caminhos nao passam pelo parser de filtros.

    def cut_fixture(self, edits):
        source = self.root / "source.mp4"
        source.touch()
        recipe = self.root / "clips.json"
        clips = [{"id": i, "start": 10, "end": 15, "titulo": "Teste",
                  **({"edit": edit} if edit is not None else {})}
                 for i, edit in enumerate(edits, 1)]
        recipe.write_text(json.dumps({"clips": clips}), encoding="utf-8")
        transcript = self.root / "transcript.json"
        transcript.write_text(json.dumps({"words": self.words}), encoding="utf-8")
        args = argparse.Namespace(video=str(source), clips=str(recipe), transcript=str(transcript),
            out=str(self.root / "out"), tmp=None, reframe="center", captions="karaoke",
            caption_group=3, caption_size=86, caption_margin=260, audio_norm=True,
            crf=20, preset="veryfast")
        return args

    def capture_cut(self, args):
        commands = []
        info = {"video": {"width": 1920, "height": 1080}, "duration": 30, "size_mb": 1,
                "audio": {"codec": "aac", "channels": 1, "sample_rate": "48000"}}
        with patch.object(self.clip, "run", side_effect=lambda cmd, **kw: commands.append(cmd)), \
             patch.object(self.clip, "media_info", return_value=info.copy()):
            self.clip.cmd_cut(args)
        return commands

    def test_cut_maps_only_source_audio_and_places_ass_after_overlays(self):
        write_png(self.root / "logo.png")
        args = self.cut_fixture([{"logo": {"path": "logo.png"}, "caption_style": "clean"}])
        command, = self.capture_cut(args)
        self.assertNotIn("-vf", command)
        self.assertIn("-filter_complex", command)
        maps = [command[i + 1] for i, value in enumerate(command) if value == "-map"]
        self.assertEqual(maps, ["[vout]", "0:a?"])
        self.assertIn("loudnorm=I=-14:TP=-1.5:LRA=11", command)
        graph = command[command.index("-filter_complex") + 1]
        self.assertLess(graph.index("crop="), graph.index("overlay="))
        self.assertLess(graph.index("overlay="), graph.index("ass="))
        self.assertIn(str(self.root / "logo.png"), command)

    def test_cut_renders_callouts_when_captions_disabled_and_words_absent(self):
        args = self.cut_fixture([{"callouts": [{"text": "Nota", "start": 1, "end": 2,
                                               "style": "label"}]}])
        args.captions = "none"
        args.transcript = None
        command, = self.capture_cut(args)
        self.assertIn("ass=caps_01.ass", command[command.index("-vf") + 1])
        text = (self.root / "out" / "_tmp" / "caps_01.ass").read_text(encoding="utf-8-sig")
        self.assertIn(",Label,", text)
        self.assertNotIn("Dialogue: 0,", text)
        manifest = json.loads((self.root / "out" / "manifest.json").read_text(encoding="utf-8"))
        self.assertFalse(manifest["clips"][0]["captions"])

    def test_invalid_second_recipe_stops_before_any_ffmpeg_or_probe(self):
        args = self.cut_fixture([None, {"logo": {"path": "missing.png"}}])
        with patch.object(self.clip, "run") as run, patch.object(
                self.clip, "media_info", side_effect=lambda path: self.fail(
                    "probe iniciado antes de validar todas as receitas")) as probe:
            with self.assertRaises(SystemExit):
                self.clip.cmd_cut(args)
        run.assert_not_called()
        probe.assert_not_called()

    def test_legacy_recipe_keeps_vf_default_captions_and_no_extra_inputs(self):
        args = self.cut_fixture([None])
        command, = self.capture_cut(args)
        self.assertEqual(command.count("-i"), 1)
        self.assertNotIn("-filter_complex", command)
        self.assertNotIn("-map", command)
        self.assertEqual(command[command.index("-vf") + 1],
                         "crop=608:1080:656:0,scale=1080:1920:flags=lanczos,setsar=1,ass=caps_01.ass")
        text = (self.root / "out" / "_tmp" / "caps_01.ass").read_text(encoding="utf-8-sig")
        self.assertIn("Style: Base,Arial,86,&H00FFFFFF,", text)
        self.assertIn(r"{\c&H0000FFFF&}Oi{\c&H00FFFFFF&}", text)

    def test_empty_edit_and_no_overlay_compilation_keep_default_path(self):
        legacy, = self.capture_cut(self.cut_fixture([None]))
        empty, = self.capture_cut(self.cut_fixture([{}]))
        self.assertEqual(empty, legacy)
        inputs, graph = self.editing.compile_overlays(
            self.editing.normalize_edit(None, 5, self.root), 5)
        self.assertEqual(inputs, [])
        self.assertEqual(graph, "[0:v]null[base0];[base0]null[vout]")

    def test_auto_forwards_supplied_visual_recipe_without_rewriting_it(self):
        write_png(self.root / "logo.png")
        args = self.cut_fixture([{"caption_style": "clean", "logo": {"path": "logo.png"}}])
        original = Path(args.clips).read_bytes()
        args.source = args.video  # Arquivo local: nunca acessa a rede.
        args.work = str(self.root)
        args.num = 1
        args.max_res = 480
        args.cookies = args.cookies_from_browser = None
        args.force = False  # Reutiliza transcript real da fixture; sem Whisper.
        args.min_len, args.max_len, args.max_overlap = 0.1, 5, 0.35
        commands = []
        info = {"video": {"width": 1920, "height": 1080}, "duration": 30, "size_mb": 1,
                "audio": {"codec": "aac", "channels": 1, "sample_rate": "48000"}}
        with patch.object(self.clip, "run", side_effect=lambda cmd, **kw: commands.append(cmd)), \
             patch.object(self.clip, "media_info", return_value=info.copy()), \
             patch.object(self.clip, "cmd_qc"):
            self.clip.cmd_auto(args)
        self.assertEqual(Path(args.clips).read_bytes(), original)
        command, = commands
        self.assertIn("-filter_complex", command)
        manifest = json.loads((self.root / "out" / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["clips"][0]["edit"]["caption_style"], "clean")
        self.assertEqual(manifest["clips"][0]["edit"]["logo"]["path"], str(self.root / "logo.png"))


@unittest.skipUnless(os.environ.get("CORTES_FFMPEG_TEST") == "1",
                     "Render sintetico opt-in: CORTES_FFMPEG_TEST=1 (FFmpeg/libass)")
class SyntheticFFmpegTests(unittest.TestCase):
    """Sem rede: cinco renders temporarios, pixels, audio-fonte e QC reais."""
    def checked(self, command):
        proc = subprocess.run(command, capture_output=True)
        self.assertEqual(proc.returncode, 0, proc.stderr.decode("utf-8", "replace")[-3000:])
        return proc.stdout

    def test_visual_only_recipe_does_not_invent_audio_for_silent_source(self):
        clip = importlib.import_module("clip")
        with tempfile.TemporaryDirectory(prefix="cortes silent ") as temp:
            root = Path(temp).resolve()
            source = root / "silent.mp4"
            self.checked(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i",
                          "color=c=blue:s=180x320:r=10:d=1", "-an", "-c:v", "libx264", str(source)])
            write_png(root / "image.png")
            recipe = root / "clips.json"
            recipe.write_text(json.dumps({"clips": [{"id": 1, "start": 0, "end": 1,
                "edit": {"images": [{"path": "image.png", "start": 0, "end": 1,
                                      "x": 0.5, "y": 0.2, "width": 0.3}]}}]}), encoding="utf-8")
            out = root / "out"
            clip.cmd_cut(argparse.Namespace(video=str(source), clips=str(recipe), transcript=None,
                out=str(out), tmp=None, reframe="center", captions="none", caption_group=3,
                caption_size=86, caption_margin=260, audio_norm=True, crf=28, preset="ultrafast"))
            target, = out.glob("*.mp4")
            self.assertIsNone(clip.media_info(target)["audio"])
            qc = out / "qc.json"
            with self.assertRaises(SystemExit) as exit_info:
                clip.cmd_qc(argparse.Namespace(input=[str(target)], out=str(qc),
                                              min_seconds=0.5, max_seconds=2))
            self.assertEqual(exit_info.exception.code, 3)
            self.assertIn("sem faixa de audio", json.loads(qc.read_text(encoding="utf-8"))
                          ["clips"][0]["problems"])

    def test_all_presets_and_legacy_render_preserve_source_audio_and_timing(self):
        clip = importlib.import_module("clip")
        with tempfile.TemporaryDirectory(prefix="cortes visual ") as temp:
            root = Path(temp).resolve()
            source = root / "source.mp4"
            self.checked(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i",
                          "color=c=blue:s=320x180:r=12:d=4", "-f", "lavfi", "-i",
                          "sine=frequency=440:sample_rate=48000:duration=4",
                          "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(source)])
            write_png(root / "logo fixture.png")
            write_png(root / "apoio.png")
            transcript = root / "transcript.json"
            transcript.write_text(json.dumps({"words": [
                {"start": 1, "end": 1.7, "word": "Oi"},
                {"start": 1.7, "end": 2.8, "word": "{teste}\\N"}]}), encoding="utf-8")
            for style in (None, "classic", "gaming", "clean", "humor"):
                with self.subTest(style=style):
                    recipe_clip = {"id": 1, "start": 1, "end": 3, "titulo": style or "legacy"}
                    if style:
                        recipe_clip["edit"] = {"caption_style": style,
                            "logo": {"path": "logo fixture.png"},
                            "callouts": [{"text": "IMPACTO", "start": 0.2, "end": 0.8,
                                          "style": "impact"},
                                         {"text": "Nota", "start": 1, "end": 1.7, "style": "label"}],
                            "images": [{"path": "apoio.png", "start": 0.5, "end": 1.3,
                                        "x": 0.5, "y": 0.2, "width": 0.3}]}
                    recipe = root / "clips.json"
                    recipe.write_text(json.dumps({"clips": [recipe_clip]}), encoding="utf-8")
                    out = root / (style or "legacy")
                    clip.cmd_cut(argparse.Namespace(video=str(source), clips=str(recipe),
                        transcript=str(transcript), out=str(out), tmp=None, reframe="center",
                        captions="karaoke", caption_group=3, caption_size=86, caption_margin=260,
                        audio_norm=True, crf=28, preset="ultrafast"))
                    target, = out.glob("*.mp4")
                    self.assertGreater(target.stat().st_size, 0)
                    info = clip.media_info(target)
                    self.assertEqual((info["video"]["width"], info["video"]["height"]), (1080, 1920))
                    self.assertEqual(info["video"]["codec"], "h264")
                    self.assertEqual(info["audio"]["codec"], "aac")
                    self.assertAlmostEqual(info["duration"], 2, delta=0.15)
                    pcm = self.checked(["ffmpeg", "-v", "error", "-ss", "0.3", "-i", str(target),
                                        "-t", "1", "-map", "0:a:0", "-ar", "8000", "-ac", "1",
                                        "-f", "s16le", "-"])
                    samples = struct.unpack("<" + "h" * (len(pcm) // 2), pcm)
                    crossings = sum(a <= 0 < b for a, b in zip(samples, samples[1:]))
                    self.assertAlmostEqual(crossings * 8000 / len(samples), 440, delta=5)
                    for timestamp, red in ((0.1, False), (0.9, bool(style)), (1.7, False)):
                        pixel = self.checked(["ffmpeg", "-v", "error", "-ss", str(timestamp),
                            "-i", str(target), "-frames:v", "1", "-vf", "crop=2:2:540:384,format=rgb24",
                            "-f", "rawvideo", "-"])
                        self.assertEqual(len(pixel), 12)
                        self.assertGreater(pixel[0] if red else pixel[2], 150)
                        self.assertLess(pixel[2] if red else pixel[0], 100)
                    logo_pixel = self.checked(["ffmpeg", "-v", "error", "-ss", "0.1", "-i", str(target),
                        "-frames:v", "1", "-vf", "crop=2:2:950:154,format=rgb24", "-f", "rawvideo", "-"])
                    self.assertGreater(logo_pixel[0] if style else logo_pixel[2], 150)
                    self.assertLess(logo_pixel[2] if style else logo_pixel[0], 100)
                    qc = out / "qc.json"
                    clip.cmd_qc(argparse.Namespace(input=[str(target)], out=str(qc),
                                                  min_seconds=1, max_seconds=4))
                    report = json.loads(qc.read_text(encoding="utf-8"))["clips"][0]
                    self.assertEqual(report["status"], "ok")
                    self.assertAlmostEqual(report["lufs"], -14, delta=3)
                    print(f"SINTETICO {style or 'legacy'}: 1080x1920 H.264/AAC, "
                          f"{info['duration']}s, {report['lufs']} LUFS, audio 440 Hz; timing pixels OK")


if __name__ == "__main__":
    unittest.main()
