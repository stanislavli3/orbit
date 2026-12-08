"""STL (3D-printing mesh) parser: binary and ASCII, numpy only.

Reads the triangle mesh and reports what a maker or buyer needs before printing
or sourcing it: size, volume, surface area, whether the mesh is closed, and how
much print material it takes. STL carries no units; millimetres are assumed
(what slicers assume) and a warning is added when the size looks wrong for mm.

Material estimates are deliberately simple and stated in the result, so the
assistant and the sourcing agent can quote them with their assumptions:

* FDM filament: solid volume x an effective fill of 40 % (walls plus ~20 %
  infill), at PLA density 1.24 g/cm3, on 1.75 mm filament.
* Resin (SLA/MSLA): solid volume plus 10 % for supports and waste.
"""

import re
import struct
from datetime import datetime, timezone

import numpy as np

PLA_DENSITY_G_CM3 = 1.24
FDM_EFFECTIVE_FILL = 0.40
FILAMENT_DIAMETER_MM = 1.75
RESIN_WASTE_FACTOR = 1.10

_BINARY_RECORD = np.dtype([
    ("normal", "<f4", (3,)), ("v", "<f4", (3, 3)), ("attr", "<u2"),
])
_VERTEX_RE = re.compile(rb"vertex\s+(\S+)\s+(\S+)\s+(\S+)")


class StlParseError(ValueError):
    pass


def _is_binary(data: bytes) -> bool:
    if len(data) >= 84:
        (count,) = struct.unpack_from("<I", data, 80)
        if 84 + count * 50 == len(data):
            return True
    # Some exporters write "solid" at the start of binary headers too, so the
    # size check above wins; otherwise ASCII must start with "solid" and have facets.
    return not (data.lstrip().lower().startswith(b"solid") and b"facet" in data[:2048].lower())


def _triangles(data: bytes) -> tuple[np.ndarray, str, str]:
    """(n, 3, 3) float64 vertices, the format label, and the header/solid name."""
    if _is_binary(data):
        if len(data) < 84:
            raise StlParseError("file is too short to be a binary STL")
        (count,) = struct.unpack_from("<I", data, 80)
        if 84 + count * 50 > len(data):
            raise StlParseError(f"header says {count} triangles but the file is truncated")
        records = np.frombuffer(data, dtype=_BINARY_RECORD, count=count, offset=84)
        name = data[:80].split(b"\x00")[0].decode("ascii", "replace").strip()
        return records["v"].astype(np.float64), "binary", name
    try:
        coords = np.array(_VERTEX_RE.findall(data), dtype=np.float64)
    except ValueError as exc:
        raise StlParseError(f"bad vertex value: {exc}") from exc
    if len(coords) % 3:
        raise StlParseError("vertex count is not a multiple of 3")
    first = data.lstrip().split(b"\n", 1)[0]
    name = first[5:].decode("ascii", "replace").strip()
    return coords.reshape(-1, 3, 3), "ascii", name


def _is_watertight(tris: np.ndarray) -> bool:
    """Closed mesh: every edge is shared by exactly two triangles."""
    verts = np.round(tris.reshape(-1, 3), 5)
    _, idx = np.unique(verts, axis=0, return_inverse=True)
    faces = idx.reshape(-1, 3)
    edges = np.sort(np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), axis=1)
    _, counts = np.unique(edges, axis=0, return_counts=True)
    return bool(len(counts)) and bool(np.all(counts == 2))


def parse_stl(data: bytes) -> dict:
    tris, fmt, name = _triangles(data)
    if len(tris) == 0:
        raise StlParseError("no triangles found")
    if not np.isfinite(tris).all():
        raise StlParseError("mesh contains NaN or infinite coordinates")

    v0, v1, v2 = tris[:, 0], tris[:, 1], tris[:, 2]
    cross = np.cross(v1 - v0, v2 - v0)
    area_mm2 = float(np.linalg.norm(cross, axis=1).sum() / 2)
    volume_mm3 = float(abs(np.einsum("ij,ij->i", v0, np.cross(v1, v2)).sum() / 6))
    lo, hi = tris.reshape(-1, 3).min(axis=0), tris.reshape(-1, 3).max(axis=0)
    size = [round(float(d), 2) for d in hi - lo]
    watertight = _is_watertight(tris)

    warnings = []
    if not watertight:
        warnings.append("Mesh is not watertight (open edges): volume and material estimates may be off; "
                        "repair it in the slicer before printing.")
    if max(size) < 2:
        warnings.append("Part is under 2 mm across: the STL may be in metres or inches, not mm.")
    elif max(size) > 1000:
        warnings.append("Part is over 1 m across: the STL may be in micrometres or scaled wrong.")

    volume_cm3 = volume_mm3 / 1000
    filament_g = volume_cm3 * FDM_EFFECTIVE_FILL * PLA_DENSITY_G_CM3
    filament_cross_cm2 = np.pi * (FILAMENT_DIAMETER_MM / 20) ** 2
    filament_m = volume_cm3 * FDM_EFFECTIVE_FILL / filament_cross_cm2 / 100

    return {
        "format": "stl",
        "schema": f"STL ({fmt})",
        "file_description": name or None,
        "units_hint": "mm (assumed: STL files carry no units)",
        "confidence": 0.8 if watertight else 0.6,
        "warnings": warnings,
        "mesh": {
            "triangles": int(len(tris)),
            "size_mm": {"x": size[0], "y": size[1], "z": size[2]},
            "volume_cm3": round(volume_cm3, 2),
            "surface_area_cm2": round(area_mm2 / 100, 2),
            "watertight": watertight,
        },
        "print_estimate": {
            "fdm_filament_g": round(filament_g, 1),
            "fdm_filament_m": round(float(filament_m), 2),
            "resin_ml": round(volume_cm3 * RESIN_WASTE_FACTOR, 1),
            "assumptions": (f"FDM: {int(FDM_EFFECTIVE_FILL * 100)}% effective fill (walls + ~20% infill), "
                            f"PLA {PLA_DENSITY_G_CM3} g/cm3, {FILAMENT_DIAMETER_MM} mm filament. "
                            f"Resin: solid volume + {int((RESIN_WASTE_FACTOR - 1) * 100)}% for supports/waste."),
        },
        "extracted_at": datetime.now(timezone.utc).isoformat(),
    }


def summary(result: dict) -> str:
    """One line a person (or a prompt) can read: size, volume and material needed."""
    m, p = result["mesh"], result["print_estimate"]
    s = m["size_mm"]
    return (f"{s['x']:g} x {s['y']:g} x {s['z']:g} mm, {m['volume_cm3']:g} cm3 solid volume; "
            f"needs ~{p['fdm_filament_g']:g} g PLA filament (FDM) or ~{p['resin_ml']:g} mL resin")
