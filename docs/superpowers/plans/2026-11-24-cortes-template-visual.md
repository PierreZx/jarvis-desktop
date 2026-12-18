# Cortes Configurable Visual Template Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend the local Cortes pipeline with per-clip caption themes, logo, timed callouts, and still-image overlays, then render four reviewable examples from the selected public GTA 6 and Dilera sources.

**Architecture:** Keep the existing CLI and FFmpeg renderer. Add a small pure-Python recipe module to validate visual settings and compile overlay inputs; let each clip optionally carry an `edit` object. ASS remains responsible for subtitles and text callouts, FFmpeg `overlay` for PNG assets. The old clip JSON remains valid and produces the existing output.

**Tech Stack:** Python 3.13 standard library, FFmpeg 9/libass, faster-whisper/yt-dlp already installed; `unittest` for focused tests.

**Spec:** `docs/superpowers/specs/2026-11-24-template-edicao-cortes-design.md`

## Global Constraints

- Windows and Python 3.13; do not add Python dependencies.
- Final video remains 1080x1920 H.264/AAC with existing loudnorm/QC behavior.
- Optional edit metadata must preserve legacy `clips.json` behavior.
- Use only public accessible sources; do not bypass restrictions or publish clips.
- Store demo renders in `cortes/demonstracao_ref/`; do not overwrite unrelated or existing outputs.
- If the user logo is absent from `cortes/referencias/assets`, render no logo and disclose it.

## Review Focus

- Missing or invalid overlay files must fail before ffmpeg starts; test recipe validation for missing paths.
- Relative asset paths must resolve relative to the clip recipe file, not process cwd; test with a temporary directory.
- Callout start/end must be finite and within clip duration; test out-of-range and reversed intervals.
- An edit object omitted from old clip JSON must preserve existing command/filter behavior; test default recipe normalization.
- Text containing ASS metacharacters and line breaks must not corrupt subtitles; test escaping.

---

### Task 1: Define and validate visual edit recipes

**Files:**
- Create: `cortes/scripts/editing.py`
- Create: `cortes/tests/test_editing.py`

**Interfaces:**
- Produces: `CAPTION_PRESETS: dict[str, dict]`; `normalize_edit(edit: dict | None, clip_duration: float, recipe_dir: Path) -> dict`; `ass_escape_text(text: str) -> str`.
- Recipe format under each clip's optional `edit` key:

```json
{
  "caption_style": "gaming",
  "logo": {"path": "assets/logo.png", "x": 0.88, "y": 0.08, "width": 0.12, "opacity": 0.85},
  "callouts": [{"text": "DESTAQUE", "start": 1.0, "end": 3.0, "style": "impact", "x": 0.5, "y": 0.42}],
  "images": [{"path": "assets/apoio.png", "start": 6.0, "end": 10.0, "x": 0.5, "y": 0.2, "width": 0.3}]
}
```

- Coordinates are normalized center points in [0,1]; image width is normalized [0,1]. `x/y` for logo and callout are optional with defaults. `caption_style` accepts only `classic`, `gaming`, `clean`, `humor`; callout `style` accepts only `impact` and `label`. Missing `edit` normalizes to the legacy look. Paths resolve relative to the `clips.json` file.

- [ ] **Step 1: Write failing unit tests** for known presets, legacy `None`, missing image/logo path, unknown preset, invalid interval, out-of-range normalized geometry, and ASS escaping.
- [ ] **Step 2: Run tests and confirm expected failures** with `& cortes\.venv\Scripts\python.exe -m unittest discover -s cortes\tests -v`.
- [ ] **Step 3: Implement the exact interfaces** in `editing.py`, returning absolute asset paths and validated numeric values; raise `ValueError` with the offending recipe field.
- [ ] **Step 4: Run the focused suite** and verify all recipe tests pass.

### Task 2: Render caption themes and FFmpeg overlays

**Files:**
- Modify: `cortes/scripts/clip.py` (`build_ass`, `cmd_cut`, `cmd_auto`, help text)
- Modify: `cortes/scripts/editing.py` (filter/input compilation only if needed)
- Create/modify: `cortes/tests/test_editing.py`

**Interfaces:**
- `build_ass(..., style: str = "classic", callouts: list[dict] | None = None) -> int` renders the selected preset and timed ASS callouts.
- `compile_overlays(edit: dict, clip_duration: float, first_input_index: int = 1) -> tuple[list[str], str]` in `editing.py` returns FFmpeg still-image input arguments and the filter-complex chain from `[0:v]` through `[vout]`, assigning image stream indices from `first_input_index`. `cmd_cut` appends these inputs after the source video, maps `[vout]` and source audio `0:a?`; overlay inputs are muted.
- `cmd_cut` accepts the optional per-clip `edit` object and resolves paths relative to the clips JSON.
- Presets: `classic` preserves today's white/yellow look; `gaming` uses warm yellow/orange emphasis; `clean` uses white/cyan; `humor` uses yellow/pink emphasis and bolder callout. Theme choice is explicit in recipe; no false promise of automatic mood detection.

- [ ] **Step 1: Add failing tests** that assert ASS callout time/position, preset colors, and overlay graph enabling images only for the declared intervals.
- [ ] **Step 2: Run tests and confirm failures** are caused by the absent recipe rendering behavior.
- [ ] **Step 3: Implement ASS preset/callout rendering and static PNG overlay composition**, preserving the no-edit legacy `-vf` path.
- [ ] **Step 4: Run a synthetic FFmpeg render** with a generated source frame, logo PNG, timed still overlay, and each caption preset; assert outputs exist and use `ffprobe` to verify 1080x1920 and source audio.
- [ ] **Step 5: Run `python -m py_compile cortes/scripts/clip.py cortes/scripts/editing.py` and all `unittest` tests.**

### Task 3: Document usage and test the legacy path

**Files:**
- Modify: `cortes/README.md`
- Modify: `.opencode/agent/cortes.md`
- Modify: `.opencode/skills/cortes/SKILL.md`
- Test: `cortes/tests/test_editing.py`

- [ ] **Step 1: Add a regression test** proving an existing clip recipe without `edit` still renders with default captions and no overlays.
- [ ] **Step 2: Verify it passes** before changing docs.
- [ ] **Step 3: Document the JSON format, presets, asset path rules, and manual visual review** in README and Cortes agent/skill.
- [ ] **Step 4: Run full focused tests and `clip.py doctor`.**

### Task 4: Select and render four source-based examples

**Files:**
- Create: `cortes/demonstracao_ref/` (source metadata, clip recipes, rendered MP4s, manifest/QC)
- Create: `cortes/demonstracao_ref/README.md` (selection rationale and review notes)

- [ ] **Step 1: Check free disk and source metadata** for Piuzinho video `sdRQyza1VYg` and `DILERA - Podpah #113` (`h1mc82Xe1jY`); use audio-first downloads for transcript-led selection.
- [ ] **Step 2: Transcribe both audios locally with `base`, inspect candidate moments, and select two distinct, context-complete moments from each.** Correct names/numbers from the transcript against the source where possible.
- [ ] **Step 3: Download each source video at no more than 480p only if there is enough free space; if section download fails, full download is allowed only after a fresh disk check.**
- [ ] **Step 4: Create four clip recipes with different fitting caption themes and concise timed callouts; use a supplied logo only if a real asset exists.**
- [ ] **Step 5: Render four 20–60 second 1080x1920 clips into `cortes/demonstracao_ref/`, run `qc`, and record source ID/title/timestamps, style, warnings and QC in manifest/README.**
- [ ] **Step 6: Remove only downloaded/intermediate files created for this task after successful renders; retain source reference `cortes/referencias/source.mp4` and the four demos.**

### Task 5: Final verification and handoff

**Files:**
- Modify: `sessoes/ultima-sessao.md`

- [ ] **Step 1: Run the focused unit suite, CLI doctor, `git diff --check`, and final `qc.json` review.**
- [ ] **Step 2: Confirm git changes are limited to this work plus pre-existing changes; do not stage or commit.**
- [ ] **Step 3: Update the session summary** with artifacts, verification evidence, and any source/access/storage blockers.
- [ ] **Step 4: Report output paths, actual source moments, QC and limitations without claiming unverified exact stylistic fidelity.**
