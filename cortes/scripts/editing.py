"""Receitas visuais locais: validacao sem dependencias e composicao FFmpeg/ASS."""
from __future__ import annotations

import math
from pathlib import Path
import struct
import zlib


# Cores ASS em AABBGGRR. Tamanho/margem continuam controlados pela CLI.
CAPTION_PRESETS: dict[str, dict] = {
    "classic": {"font": "Arial", "base": "&H00FFFFFF", "active": "&H0000FFFF",
                "outline": 7, "shadow": 3, "impact_size": 100},
    "gaming": {"font": "Arial", "base": "&H0000FFFF", "active": "&H000080FF",
               "outline": 8, "shadow": 4, "impact_size": 100},
    "clean": {"font": "Arial", "base": "&H00FFFFFF", "active": "&H00FFFF00",
              "outline": 4, "shadow": 1, "impact_size": 96},
    "humor": {"font": "Arial", "base": "&H0000FFFF", "active": "&H00FF80FF",
              "outline": 9, "shadow": 4, "impact_size": 112},
}


def _object(value, field: str, allowed: set[str]) -> dict:
    if not isinstance(value, dict):
        raise ValueError(f"{field}: esperado objeto")
    for key in value:
        if key not in allowed:
            raise ValueError(f"{field}.{key}: campo desconhecido")
    return value


def _number(value, field: str, low: float, high: float, *, positive=False) -> float:
    try:
        finite = not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(value)
    except OverflowError:
        finite = False
    if (not finite or not low <= value <= high
            or (positive and value <= 0)):
        raise ValueError(f"{field}: numero finito {'>' if positive else '>='} {low} e <= {high}")
    return float(value)


def _validate_png(path: Path) -> None:
    """Confere estrutura/CRC antes do FFmpeg; APNG nao e imagem estatica."""
    with path.open("rb") as stream:
        if stream.read(8) != b"\x89PNG\r\n\x1a\n":
            raise ValueError("assinatura PNG invalida")
        seen_header = seen_data = seen_palette = seen_idat = ended_data = False
        color_type = None
        while True:
            header = stream.read(8)
            if len(header) != 8:
                raise ValueError("PNG truncado (sem IEND)")
            length, kind = struct.unpack(">I4s", header)
            if length > path.stat().st_size - stream.tell() - 4:
                raise ValueError("chunk PNG truncado")
            if (not seen_header and kind != b"IHDR") or (seen_header and kind == b"IHDR"):
                raise ValueError("IHDR PNG invalido")
            if kind in (b"acTL", b"fcTL", b"fdAT"):
                raise ValueError("APNG animado nao suportado; use PNG estatico")
            crc = zlib.crc32(kind)
            remaining = length
            while remaining:
                block = stream.read(min(remaining, 65536))
                if not block:
                    raise ValueError("chunk PNG truncado")
                crc = zlib.crc32(block, crc)
                if kind == b"IHDR":
                    if length != 13 or not all(struct.unpack(">II", block[:8])):
                        raise ValueError("dimensoes IHDR PNG invalidas")
                    if len(block) >= 13:
                        _, _, depth, color_type, compression, filtering, interlace = struct.unpack(
                            ">IIBBBBB", block[:13])
                        valid_depths = {0: {1, 2, 4, 8, 16}, 2: {8, 16},
                                        3: {1, 2, 4, 8}, 4: {8, 16}, 6: {8, 16}}
                        if (color_type not in valid_depths
                                or depth not in valid_depths[color_type]
                                or compression != 0 or filtering != 0 or interlace not in (0, 1)):
                            raise ValueError("formato IHDR PNG invalido")
                    seen_header = True
                remaining -= len(block)
            checksum = stream.read(4)
            if len(checksum) != 4 or struct.unpack(">I", checksum)[0] != crc & 0xffffffff:
                raise ValueError("CRC PNG invalido")
            if kind == b"PLTE":
                if (seen_palette or seen_idat or color_type in (0, 4)
                        or length < 3 or length > 768 or length % 3):
                    raise ValueError("chunk PLTE PNG invalido ou fora de ordem")
                seen_palette = True
            if kind == b"IDAT":
                if ended_data or (color_type == 3 and not seen_palette):
                    raise ValueError("chunk IDAT PNG invalido ou fora de ordem")
                seen_idat = True
                seen_data |= length > 0
            elif seen_idat:
                ended_data = True
            if kind == b"IEND":
                if length or not seen_data or stream.read(1):
                    raise ValueError("fim PNG invalido")
                return


def _asset(value, field: str, recipe_dir: Path) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{field}: caminho PNG obrigatorio")
    try:
        path = (recipe_dir / value).resolve()
        if path.suffix.lower() != ".png" or not path.is_file():
            raise ValueError("esperado arquivo PNG local existente")
        _validate_png(path)
    except (OSError, ValueError) as exc:
        raise ValueError(f"{field}: {exc}") from exc
    return str(path)


def _geometry(item: dict, field: str, *, logo=False, text=False) -> dict:
    result = {}
    defaults = {"x": 0.88 if logo else 0.5, "y": 0.08 if logo else 0.42,
                "width": 0.12, "opacity": 0.85 if logo else 1.0}
    keys = ("x", "y") if text else ("x", "y", "width", "opacity")
    for key in keys:
        # Imagens temporizadas exigem geometria explicita; logo/texto tem defaults.
        value = item.get(key, defaults[key] if logo or text or key == "opacity" else None)
        result[key] = _number(value, f"{field}.{key}", 0, 1, positive=key == "width")
    return result


def _interval(item: dict, field: str, duration: float) -> dict:
    start = _number(item.get("start"), f"{field}.start", 0, duration)
    end = _number(item.get("end"), f"{field}.end", 0, duration)
    if start >= end:
        raise ValueError(f"{field}.end: deve ser maior que start")
    return {"start": start, "end": end}


def normalize_edit(edit: dict | None, clip_duration: float, recipe_dir: Path) -> dict:
    """Valida toda a receita antes do render; nao altera o objeto fornecido."""
    duration = _number(clip_duration, "clip_duration", 0, float("inf"), positive=True)
    edit = _object({} if edit is None else edit, "edit",
                   {"caption_style", "logo", "callouts", "images"})
    style = edit.get("caption_style", "classic")
    if not isinstance(style, str) or style not in CAPTION_PRESETS:
        raise ValueError("caption_style: esperado classic, gaming, clean ou humor")
    result = {"caption_style": style, "logo": None, "callouts": [], "images": []}
    if edit.get("logo") is not None:
        logo = _object(edit["logo"], "logo", {"path", "x", "y", "width", "opacity"})
        result["logo"] = {"path": _asset(logo.get("path"), "logo.path", recipe_dir),
                          **_geometry(logo, "logo", logo=True)}
    for collection in ("callouts", "images"):
        items = edit.get(collection, [])
        if not isinstance(items, list):
            raise ValueError(f"{collection}: esperado lista")
        for index, item in enumerate(items):
            field = f"{collection}[{index}]"
            is_text = collection == "callouts"
            allowed = {"start", "end", "x", "y"} | (
                {"text", "style"} if is_text else {"path", "width", "opacity"})
            item = _object(item, field, allowed)
            normalized = _interval(item, field, duration)
            normalized.update(_geometry(item, field, text=is_text))
            if is_text:
                text = item.get("text")
                if not isinstance(text, str) or not text.strip():
                    raise ValueError(f"{field}.text: texto nao vazio obrigatorio")
                if item.get("style") not in ("impact", "label"):
                    raise ValueError(f"{field}.style: esperado impact ou label")
                normalized.update(text=text, style=item["style"])
            else:
                normalized["path"] = _asset(item.get("path"), f"{field}.path", recipe_dir)
            result[collection].append(normalized)
    return result


def ass_escape_text(text: str) -> str:
    """Neutraliza sintaxe ASS com equivalentes visiveis; so quebras reais viram \\N."""
    text = text.replace("\\", "＼").replace("{", "｛").replace("}", "｝")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    return "".join(r"\N" if c == "\n" else " " if ord(c) < 32 else c for c in text)


def compile_overlays(edit: dict, clip_duration: float,
                     first_input_index: int = 1) -> tuple[list[str], str]:
    """Compila receita normalizada. Entrada [0:v] ja deve estar em 1080x1920."""
    assets = ([edit["logo"]] if edit["logo"] else []) + edit["images"]
    inputs: list[str] = []
    filters = ["[0:v]null[base0]"]
    for index, asset in enumerate(assets):
        stream = first_input_index + index
        inputs += ["-loop", "1", "-framerate", "30", "-t", f"{clip_duration:g}",
                   "-an", "-i", asset["path"]]
        width = max(2, round(1080 * asset["width"] / 2) * 2)
        filters.append(f"[{stream}:v]scale={width}:-1,format=rgba,"
                       f"colorchannelmixer=aa={asset['opacity']:g}[img{index}]")
        start = asset.get("start", 0)
        end = asset.get("end", clip_duration)
        filters.append(f"[base{index}][img{index}]overlay="
                       f"x=W*{asset['x']:g}-w/2:y=H*{asset['y']:g}-h/2:"
                       f"enable='gte(t,{start:g})*lt(t,{end:g})':"
                       f"eof_action=pass:repeatlast=0[base{index + 1}]")
    filters.append(f"[base{len(assets)}]null[vout]")
    return inputs, ";".join(filters)
