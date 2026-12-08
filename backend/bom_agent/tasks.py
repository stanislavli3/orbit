"""
Celery tasks for BOM research and Library ingestion.

Views enqueue through the ``enqueue_*`` helpers, which defer the send until the
surrounding transaction commits so the worker never reads a row that isn't
there yet. ``recover_orphaned_jobs`` runs when a worker starts and re-queues
anything the database still shows as in flight.
"""

import csv
import io
import logging
import os
import uuid

from django.db import transaction

from core.jobs import monitored_task
from files_api.embeddings import generate_embedding
from files_api.s3_service import download_file_from_s3, get_s3_client
from .bom_extraction import BOM_FILE_TYPES, extract_bom_rows
from .models import Bom, BomResearchRun, BomRow, LibraryDocument, LibraryEmbedding

# Statuses in which a research job is queued or running.
RESEARCH_IN_FLIGHT = ("researching", "generating_report")
INGEST_IN_FLIGHT = ("pending", "processing")

_EXTRACT_ROW_LIMIT = 300
_EXTRACT_CHAR_LIMIT = 8_000


# ── BOM research ─────────────────────────────────────────────────────────────

def enqueue_bom_research(run) -> None:
    """
    Queue research for ``run``. Each enqueue issues a fresh job token; the
    pipeline stops as soon as it sees a newer one, so a re-delivered or
    superseded message never researches the same run twice.
    """
    token = uuid.uuid4().hex
    BomResearchRun.objects.filter(pk=run.pk).update(job_token=token)
    run.job_token = token
    transaction.on_commit(lambda: research_bom_run.delay(run.pk, token))


def _mark_research_failed(args, exc) -> None:
    from .research_pipeline import _log, _set_status

    run = BomResearchRun.objects.filter(pk=args[0]).first()
    if run is not None:
        _log(run, "error", f"Job failed: {type(exc).__name__}: {str(exc)[:300]}")
        _set_status(run, "failed")


@monitored_task("bom_research", on_dead=_mark_research_failed)
def research_bom_run(run_id: int, job_token: str) -> None:
    from .research_pipeline import run_bom_research

    # A late re-delivery of a finished or superseded job is a no-op.
    if not BomResearchRun.objects.filter(
        pk=run_id, job_token=job_token, status__in=RESEARCH_IN_FLIGHT
    ).exists():
        return
    run_bom_research(run_id, job_token=job_token)


# ── Library ingestion (#60) ──────────────────────────────────────────────────

def _extract_csv(file_bytes: bytes) -> str:
    text = file_bytes.decode("utf-8", errors="ignore")
    reader = csv.reader(io.StringIO(text))
    rows = []
    for i, row in enumerate(reader):
        if i >= _EXTRACT_ROW_LIMIT:
            break
        line = ", ".join(c.strip() for c in row if c.strip())
        if line:
            rows.append(line)
    return "\n".join(rows)[:_EXTRACT_CHAR_LIMIT]


def _extract_xlsx(file_bytes: bytes) -> str:
    # A corrupt workbook raises (BadZipFile, InvalidFileException...) so the
    # ingest job is dead-lettered and alerted instead of looking "ready".
    import openpyxl
    wb = openpyxl.load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=True)
    try:
        lines = []
        for sheet in wb.worksheets:
            for row in sheet.iter_rows(values_only=True):
                cells = [str(c).strip() for c in row if c is not None and str(c).strip()]
                if cells:
                    lines.append(", ".join(cells))
            if len(lines) >= _EXTRACT_ROW_LIMIT:
                break
    finally:
        wb.close()
    return "\n".join(lines[:_EXTRACT_ROW_LIMIT])[:_EXTRACT_CHAR_LIMIT]


def _extract_pdf(file_bytes: bytes) -> str:
    # A corrupt PDF raises (PdfReadError...). An image-only PDF is valid and just
    # has no text layer, so it returns "" and falls back to name+type embedding.
    import pypdf
    reader = pypdf.PdfReader(io.BytesIO(file_bytes))
    if reader.is_encrypted and not reader.decrypt(""):
        raise ValueError("PDF is password-protected and cannot be read")
    pages = []
    for page in reader.pages[:20]:
        pages.append(page.extract_text() or "")
    return "\n".join(pages)[:_EXTRACT_CHAR_LIMIT]


def _extract_text(file_bytes: bytes, file_type: str) -> str:
    """Extract plain text from a library document based on its file type."""
    if file_type == "csv":
        return _extract_csv(file_bytes)
    if file_type == "xlsx":
        return _extract_xlsx(file_bytes)
    if file_type == "pdf":
        return _extract_pdf(file_bytes)
    # docx: return empty — no python-docx dependency; filename still used for context
    return ""


def enqueue_library_ingest(doc) -> None:
    LibraryDocument.objects.filter(pk=doc.pk).update(ingest_status="pending")
    doc.ingest_status = "pending"
    transaction.on_commit(lambda: ingest_library_document.delay(doc.pk))


def _mark_ingest_failed(args, exc) -> None:
    LibraryDocument.objects.filter(pk=args[0]).update(ingest_status="failed")


@monitored_task("library_ingest", on_dead=_mark_ingest_failed)
def ingest_library_document(doc_id: int) -> None:
    """Download a doc from S3, extract its text, embed it, and store both."""
    try:
        doc = LibraryDocument.objects.get(id=doc_id)
    except LibraryDocument.DoesNotExist:
        return  # deleted while queued

    LibraryDocument.objects.filter(pk=doc.pk).update(ingest_status="processing")
    s3 = get_s3_client()
    bucket = os.getenv("AWS_STORAGE_BUCKET_NAME", "")
    buf = io.BytesIO()
    s3.download_fileobj(bucket, doc.s3_key, buf)
    extracted = _extract_text(buf.getvalue(), doc.file_type)

    # Persist extracted text so the BOM agent can include it in context
    if extracted:
        LibraryDocument.objects.filter(pk=doc.pk).update(extracted_text=extracted)
        doc.extracted_text = extracted

    # Embed extracted content; fall back to name+type if extraction produced nothing
    embed_source = extracted if extracted else f"{doc.original_name} {doc.doc_type}"
    vector = generate_embedding(embed_source)

    LibraryEmbedding.objects.update_or_create(
        document=doc,
        defaults={"embedding_json": vector, "doc_type": doc.doc_type},
    )
    LibraryDocument.objects.filter(pk=doc.pk).update(ingest_status="ready")


# ── Structured BOM extraction (SCRUM-22) ────────────────────────────────────

def enqueue_bom_extraction(file) -> None:
    """Queue BOM extraction for a STEP, PDF or STL upload; other types are skipped."""
    if (file.file_type or "").lower() in BOM_FILE_TYPES:
        transaction.on_commit(lambda: extract_bom.delay(file.pk))


def build_bom(file, data: bytes | None = None) -> Bom:
    """Extract and save a BOM for ``file``. Pass ``data`` to skip the S3 download."""
    bom = Bom.objects.create(project=file.project, source_file=file, source_name=file.original_name)
    if data is None:
        data = download_file_from_s3(file.s3_key)
    rows = extract_bom_rows(data, file.file_type, file.original_name)
    BomRow.objects.bulk_create(BomRow(bom=bom, line_no=n, **row) for n, row in enumerate(rows, start=1))
    bom.status = "needs_review" if rows else "failed"
    bom.error = "" if rows else "No parts found in this file."
    bom.save(update_fields=["status", "error"])
    if rows:
        from part_history.handoff import record  # SCRUM-75 handoff timing

        record(bom, "cad_finished", at=file.created_at)
        record(bom, "bom_shared", at=bom.created_at)
        from .run_suggestions import apply_latest_run

        try:
            apply_latest_run(bom)  # a run on this file already: pre-fill what it found
        except Exception:  # suggestions are a bonus; the parts list itself is saved
            logging.getLogger(__name__).exception("Parts-list suggestions failed for BOM %s", bom.pk)
    return bom


def _mark_bom_failed(args, exc) -> None:
    Bom.objects.filter(source_file_id=args[0], status="extracting").update(
        status="failed", error=f"Extraction failed: {exc}"[:500]
    )


@monitored_task("bom_extraction", on_dead=_mark_bom_failed)
def extract_bom(file_id: int) -> None:
    from files_api.models import UploadedFile

    file = UploadedFile.objects.filter(pk=file_id).first()
    if file is None:
        return  # deleted while queued
    build_bom(file)


# ── Worker-start recovery ────────────────────────────────────────────────────

def recover_orphaned_jobs() -> None:
    """Re-queue research runs and library ingests a dead worker left in flight."""
    from .research_pipeline import _log

    for run in BomResearchRun.objects.filter(status__in=RESEARCH_IN_FLIGHT):
        _log(run, "warn", "Worker started — re-queued this unfinished run")
        enqueue_bom_research(run)

    for doc_id in LibraryDocument.objects.filter(
        ingest_status__in=INGEST_IN_FLIGHT
    ).values_list("pk", flat=True):
        ingest_library_document.delay(doc_id)

    # A BOM still "extracting" lost its worker; start that file over.
    for bom in Bom.objects.filter(status="extracting", source_file__isnull=False):
        file_id = bom.source_file_id
        bom.delete()
        extract_bom.delay(file_id)


# ── RFQ reply polling (SCRUM-34) ─────────────────────────────────────────────

@monitored_task("rfq_poll", notify=False)
def poll_rfq_replies_task():
    """Beat-scheduled every settings.RFQ_POLL_MINUTES: check RFQ threads, escalate silent ones."""
    from .rfq_loop import escalate_silent_rfqs, poll_rfq_replies

    replied = poll_rfq_replies()
    escalated = escalate_silent_rfqs()
    return {"replied": replied, "escalated": escalated}
