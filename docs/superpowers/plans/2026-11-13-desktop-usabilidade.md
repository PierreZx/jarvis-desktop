# Jarvis Desktop Usability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add draggable interaction, three window sizes, five screen positions, tray/UI hide and restore, persisted geometry, and safe recovery.

**Architecture:** Use existing Tauri 2 window APIs in Rust for geometry and tray commands, with a small JSON file in the application config directory. Add a dedicated interactive drag handle and compact controls to the existing WebView; keep the eye canvas independent.

**Tech Stack:** Existing Rust/Tauri 2, serde/serde_json, HTML/CSS/JavaScript, PowerShell local checks. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-13-desktop-usabilidade-design.md`

## Global Constraints
- No new dependencies or installations.
- Do not modify Python backend or agents; do not call OpenCode/models.
- Preserve transparency, particle animation, chat-on-eye-click, and Ctrl+Alt+J recovery.
- Exact logical sizes: 300x300, 520x520, 800x800.
- Store local preference and clamp startup/moved geometry to visible monitor work area.
- No 3D eye or automatic fallback.

## Review Focus
- Invalid/missing/corrupt JSON must use safe defaults; test parse/default behavior.
- Window larger than work area must still start with visible controls; test position calculation.
- Negative monitor origins and multi-monitor work areas must not yield unreachable positions; test clamping with negative origin.
- Programmatic preset movement must not destroy the chosen preset; test pure preset geometry.
- Hidden window must be restored interactively by Ctrl+Alt+J; verify in local Windows run.

---

### Task 1: Pure window presets and geometry

**Files:**
- Modify: `desktop/src-tauri/src/main.rs`

**Interfaces:**
- Produce `WindowSizePreset` (`Compacto`, `Normal`, `Grande`) and `WindowPositionPreset` (`Centro`, `InferiorEsquerdo`, `InferiorDireito`, `LateralEsquerda`, `LateralDireita`, `Personalizado`).
- Produce pure helpers for logical size, preset position, and clamping to a physical work area.

- [x] Add unit tests first: exact three logical dimensions; preset positions in corners/sides/center; negative work-area origin; oversized window clamps to work-area origin; custom coordinates clamp.
- [x] Run `cargo test` and observe expected missing-helper failures.
- [x] Implement only the enums/helpers needed by these tests.
- [x] Run `cargo test` and confirm all pass.

### Task 2: Persisted preferences and native window/tray controls

**Files:**
- Modify: `desktop/src-tauri/src/main.rs`

**Interfaces:**
- Store selected size, position preset, and custom physical coordinates in `jarvis-window.json` under `app_config_dir`.
- Commands: apply size, apply position, hide, restore interactively, start native drag, save current geometry.

- [x] Add tests for preference defaults and JSON round-trip before persistence implementation.
- [x] Implement config load with defaults on missing/corrupt file and safe directory creation.
- [x] Implement size/position commands using current monitor work area; clamp resulting location.
- [x] Add tray entries for hide, restore, each size and each position; keep existing toggle/exit actions.
- [x] Make Ctrl+Alt+J show/focus a hidden window and activate interaction; preserve visible-window toggle.
- [x] Debounce move/resize geometry persistence and keep preferences updated.
- [x] Test and compile (`cargo test`, `cargo check`).

### Task 3: Interactive toolbar and safe drag area

**Files:**
- Modify: `desktop/ui/index.html`
- Modify: `desktop/ui/estilos.css`
- Modify: `desktop/ui/app.js`

**Interfaces:**
- Interactive-only toolbar with a dedicated drag handle, size selector, position selector, and hide button.
- The drag handle invokes the Rust native drag command; the eye canvas keeps its existing click-to-open-chat listener.

- [x] Add compact toolbar markup and labels for all requested choices.
- [x] Style toolbar to remain discreet and not intercept pointer events outside its actual controls.
- [x] Connect selectors/buttons to Tauri commands and initialize selection from saved preferences.
- [x] Ensure toolbar is unavailable in passive mode and its controls are excluded from dragging.
- [x] Run JS syntax checks and local Tauri build; manually verify eye-click still opens chat.

### Task 4: End-to-end local verification and session handoff

**Files:**
- Update: `sessoes/ultima-sessao.md`

- [x] Run Rust unit tests, cargo check, and `npm.cmd run build` (no backend real, no model calls).
- [x] Start app with the local simulator; check shortcut, drag, presets, hide/restore, persistence, and visible-area recovery.
- [x] Confirm only one simulator process remains; do not stop any unrelated process.
- [x] Record verified behavior and pending checks in the session handoff.
