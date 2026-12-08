"""STL support: parsing, extraction dispatch, BOM row, upload. No network."""

import struct
from unittest.mock import patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from bom_agent.bom_extraction import BOM_FILE_TYPES, extract_bom_rows, infer_process
from files_api.extractor import extract_metadata
from files_api.stl import StlParseError, parse_stl, summary
from projects.models import Project


def _box_triangles(x, y, z):
    """12 outward-facing triangles of an axis-aligned box from the origin."""
    p = [(0, 0, 0), (x, 0, 0), (x, y, 0), (0, y, 0), (0, 0, z), (x, 0, z), (x, y, z), (0, y, z)]
    faces = [(0, 2, 1), (0, 3, 2), (4, 5, 6), (4, 6, 7), (0, 1, 5), (0, 5, 4),
             (1, 2, 6), (1, 6, 5), (2, 3, 7), (2, 7, 6), (3, 0, 4), (3, 4, 7)]
    return [(p[a], p[b], p[c]) for a, b, c in faces]


def binary_stl(tris, header=b"Exported from TestCAD"):
    out = header.ljust(80, b"\x00") + struct.pack("<I", len(tris))
    for t in tris:
        out += struct.pack("<3f", 0, 0, 0) + b"".join(struct.pack("<3f", *v) for v in t) + b"\x00\x00"
    return out


def ascii_stl(tris, name="cube"):
    lines = [f"solid {name}"]
    for t in tris:
        lines += ["  facet normal 0 0 0", "    outer loop"]
        lines += [f"      vertex {v[0]} {v[1]} {v[2]}" for v in t]
        lines += ["    endloop", "  endfacet"]
    lines.append(f"endsolid {name}")
    return "\n".join(lines).encode()


BOX = _box_triangles(40, 20, 10)  # 8 cm3, 28 cm2


@pytest.mark.parametrize("data,fmt", [(binary_stl(BOX), "binary"), (ascii_stl(BOX), "ascii")])
def test_parse_stl_measures_a_box(data, fmt):
    r = parse_stl(data)
    assert r["format"] == "stl" and r["schema"] == f"STL ({fmt})"
    assert r["mesh"]["triangles"] == 12
    assert r["mesh"]["size_mm"] == {"x": 40, "y": 20, "z": 10}
    assert r["mesh"]["volume_cm3"] == 8.0
    assert r["mesh"]["surface_area_cm2"] == 28.0
    assert r["mesh"]["watertight"] is True and r["warnings"] == []
    # 8 cm3 x 40% fill x 1.24 g/cm3 ; resin = 8 x 1.1
    assert r["print_estimate"]["fdm_filament_g"] == 4.0
    assert r["print_estimate"]["resin_ml"] == 8.8


def test_binary_header_starting_with_solid_is_still_binary():
    r = parse_stl(binary_stl(BOX, header=b"solid exported by a slicer"))
    assert r["schema"] == "STL (binary)" and r["mesh"]["volume_cm3"] == 8.0


def test_open_mesh_and_tiny_part_are_flagged():
    r = parse_stl(binary_stl(_box_triangles(1, 1, 1)[:-1]))
    assert r["mesh"]["watertight"] is False
    assert any("not watertight" in w for w in r["warnings"])
    assert any("under 2 mm" in w for w in r["warnings"])
    assert r["confidence"] < 0.8


def test_malformed_stl_is_an_error_not_a_crash():
    with pytest.raises(StlParseError):
        parse_stl(b"solid x\nfacet normal 0 0 0\nendsolid x")
    result = extract_metadata("broken.stl", b"\x00" * 90)
    assert result["error"].startswith("Malformed STL file")
    assert result["confidence"] == 0.0


def test_extract_metadata_dispatches_stl_and_keeps_step():
    assert extract_metadata("Box.STL", binary_stl(BOX))["format"] == "stl"
    assert "format" not in extract_metadata("part.step", b"ISO-10303-21;")


def test_summary_line():
    assert summary(parse_stl(binary_stl(BOX))) == (
        "40 x 20 x 10 mm, 8 cm3 solid volume; needs ~4 g PLA filament (FDM) or ~8.8 mL resin")


def test_stl_becomes_one_printed_part_row():
    assert "stl" in BOM_FILE_TYPES
    [row] = extract_bom_rows(binary_stl(BOX), "stl", "phone_stand.stl")
    assert row["part_number"] == "phone_stand"
    assert row["process"] == "3D printed"
    assert row["description"].startswith("3D-printed part: 40 x 20 x 10 mm")
    assert row["quantity"] == 1
    assert "No material found" not in row["flags"]
    assert any("sourcing context" in f for f in row["flags"])
    assert extract_bom_rows(b"garbage", "stl", "x.stl") == []


def test_infer_process_recognises_printing_without_changing_others():
    assert infer_process("PETG bracket", "") == "3D printed"
    assert infer_process("Bracket", "6061-T6") == "machined"
    assert infer_process("M5 x 12 SHCS", "") == "purchased"


@pytest.mark.django_db
def test_stl_upload_is_accepted(auth_client, user):
    project = Project.objects.create(name="Prints", owner=user)
    upload = SimpleUploadedFile("stand.stl", binary_stl(BOX))
    with patch("files_api.views.upload_file_to_s3", return_value="projects/x/stand.stl"), \
         patch("files_api.views.describe_file"), patch("files_api.views.enqueue_bom_extraction"):
        r = auth_client.post("/api/files/upload/", {"file": upload, "project_id": project.id}, format="multipart")
    assert r.status_code == 201, r.content
    assert r.json()["file_type"] == "stl"


def test_stl_parts_list_row_flags_assumed_quantity_and_missing_material():
    """An STL has no quantity or material: the engineer is told to set both."""
    from bom_agent.bom_extraction import extract_bom_from_stl

    [row] = extract_bom_from_stl(binary_stl(BOX), "bracket.stl")
    assert row["quantity"] == 1 and row["sources"]["quantity"].startswith("assumed")
    assert "Quantity assumed (1): set how many you need" in row["flags"]
    assert row["material"] == "" and row["process"] == "3D printed"
