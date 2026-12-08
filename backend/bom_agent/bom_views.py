"""
Views for BOM Research Run endpoints.

POST  /api/bom/runs/                  — start a new run (scans project files)
GET   /api/bom/runs/<id>/             — run status + results
PATCH /api/bom/runs/<id>/inputs/      — submit clarifying-question answers
GET   /api/bom/runs/<id>/questions/   — structured pending questions
GET   /api/bom/runs/<id>/excel/       — presigned S3 download URL
POST  /api/bom/runs/<id>/draft-emails/ — generate team email drafts
"""

import logging

from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.generics import get_object_or_404

from core.jobs import record_failure
from projects.models import Project
from files_api.models import UploadedFile, ExtractionResult
from .models import Bom, BomResearchRun, BomLineItem, TeamContact, TeamRequest
from .serializers import (
    BomResearchRunSerializer,
    TeamContactSerializer,
    TeamRequestSerializer,
    TeamRequestUpdateSerializer,
)

logger = logging.getLogger(__name__)
from .team_requests import (
    get_follow_up_total_for_contact,
    render_email_draft,
    route_contact,
)
from .gmail_integration import poll_run_replies, send_team_request_via_gmail
from .research_pipeline import _log


# ── Helpers ───────────────────────────────────────────────────────────────────

import re

# STEP file header values that look like schema version strings rather than part
# names, e.g. "STEP AP203", "ISO 10303-21", "AUTOMOTIVE_DESIGN". Treat as junk and
# fall back to the upload filename — a machined part is never called "STEP AP203".
_JUNK_PART_NAME_PATTERNS = [
    re.compile(r"^\s*STEP\s*AP\s*\d+\s*$", re.IGNORECASE),
    re.compile(r"^\s*ISO\s*10303(-\s*\d+)?\s*$", re.IGNORECASE),
    re.compile(r"^\s*AP\s*\d+\s*$", re.IGNORECASE),
    re.compile(r"^\s*AUTOMOTIVE[_\s]DESIGN\s*$", re.IGNORECASE),
    re.compile(r"^\s*CONFIG[_\s]CONTROL[_\s]DESIGN\s*$", re.IGNORECASE),
]


def _is_junk_part_name(s: str) -> bool:
    if not s or not s.strip():
        return True
    s = s.strip()
    # Very short / numeric-only strings are never useful
    if len(s) < 3 or s.isdigit():
        return True
    return any(p.match(s) for p in _JUNK_PART_NAME_PATTERNS)


_STANDARD_QUESTIONS = [
    {
        "id": "production_volume",
        "type": "single_select",
        "text": "What is the expected production volume for this run?",
        "options": ["1–10 units", "50–100 units", "500–1 000 units", "1 000+ units"],
        "default": "50–100 units",
        "context_file": None,
        "matched_contact": None,
    },
    {
        "id": "budget",
        "type": "text",
        "text": "What is the target unit cost ceiling (USD)? Leave blank to skip.",
        "options": None,
        "default": "",
        "context_file": None,
        "matched_contact": None,
    },
    {
        "id": "preferred_suppliers",
        "type": "text",
        "text": "Any preferred suppliers or geographic regions? (e.g. 'North America only', 'Approved vendor list')",
        "options": None,
        "default": "",
        "context_file": None,
        "matched_contact": None,
    },
]

_MATERIAL_OPTIONS = [
    "6061-T6 Aluminum",
    "7075-T6 Aluminum",
    "ABS Plastic",
    "Polycarbonate",
    "304 Stainless Steel",
    "316 Stainless Steel",
    "4140 Steel",
    "Titanium Grade 5",
    "PLA (3D print filament)",
    "PETG (3D print filament)",
    "SLA resin (3D print)",
]


def _find_contact_for_tag(user, tag: str):
    """Return first workspace contact whose expertise_tags contain tag (case-insensitive)."""
    for contact in TeamContact.objects.filter(workspace_owner=user, allow_automated=True):
        if tag.lower() in [t.lower() for t in contact.expertise_tags]:
            return TeamContactSerializer(contact).data
    return None


def _build_questions(run: BomResearchRun, user) -> list:
    """Build the full question list for a run."""
    questions = list(_STANDARD_QUESTIONS)  # shallow copy of standard stubs

    # Already-answered question ids
    answered_ids = set(run.inputs_json.keys())

    # Per-file material gap questions
    for item in run.line_items.filter(material_spec="").select_related("file"):
        q_id = f"material_file_{item.file_id or item.id}"
        if q_id in answered_ids:
            continue
        file_name = item.file.original_name if item.file else item.part_name
        questions.append({
            "id": q_id,
            "type": "single_select",
            "text": f'No material spec found for "{file_name}". Which material applies?',
            "options": _MATERIAL_OPTIONS,
            "allow_other": True,  # the user can type a material that isn't listed
            "default": "6061-T6 Aluminum",
            "context_file": file_name,
            "matched_contact": _find_contact_for_tag(user, "materials"),
            "_line_item_id": item.id,  # internal — stripped before response
        })

    # Filter out already-answered standard questions
    return [q for q in questions if q["id"] not in answered_ids]


def _get_run_for_user(user, pk: int) -> BomResearchRun:
    return get_object_or_404(
        BomResearchRun.objects.prefetch_related("line_items__quotes", "team_requests"),
        pk=pk,
        created_by=user,
    )


def _send_request(team_request: TeamRequest) -> None:
    if team_request.status != "approved":
        raise ValueError("A draft must be approved before sending.")

    is_follow_up_send = team_request.sent_at is not None
    if is_follow_up_send and get_follow_up_total_for_contact(
        team_request.run, team_request.recipient_email
    ) >= 1:
        raise ValueError("Auto follow-up cap reached for this contact on this run.")

    gmail_response = send_team_request_via_gmail(team_request)
    team_request.sent_at = timezone.now()
    if gmail_response.get("message_id"):
        team_request.gmail_message_id = gmail_response["message_id"]
    if gmail_response.get("thread_id"):
        team_request.gmail_thread_id = gmail_response["thread_id"]
    if is_follow_up_send:
        team_request.status = "follow_up"
        team_request.follow_up_count += 1
    else:
        team_request.status = "sent"
    team_request.save(
        update_fields=[
            "status",
            "sent_at",
            "follow_up_count",
            "gmail_message_id",
            "gmail_thread_id",
        ]
    )
    verb = "Follow-up sent" if is_follow_up_send else "Email sent"
    _log(
        team_request.run,
        "email",
        f"📧 {verb} to {team_request.recipient_email} — awaiting reply",
    )


# ── Views ─────────────────────────────────────────────────────────────────────

class BomRunListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        project_id = request.query_params.get("project_id")
        runs = BomResearchRun.objects.filter(created_by=request.user).prefetch_related(
            "line_items__quotes"
        )
        if project_id:
            runs = runs.filter(project_id=project_id)
        return Response(BomResearchRunSerializer(runs, many=True).data)

    def post(self, request):
        bom_id = request.data.get("bom_id")
        if bom_id:
            return self._create_from_bom(request, bom_id)
        project_id = request.data.get("project_id")
        if not project_id:
            return Response(
                {"detail": "project_id is required."}, status=status.HTTP_400_BAD_REQUEST
            )

        project = get_object_or_404(Project, pk=project_id, owner=request.user)
        run = BomResearchRun.objects.create(project=project, created_by=request.user)

        # Auto-scan: create a BomLineItem per extracted part / per file
        files = UploadedFile.objects.filter(project=project, status="processed").prefetch_related("result")
        for f in files:
            try:
                result = f.result.result_json
            except ExtractionResult.DoesNotExist:
                result = None

            parts = []
            if result:
                product_names = (result.get("products") or {}).get("product_names") or []
                parts = product_names

            if parts:
                for part_name in parts:
                    BomLineItem.objects.create(
                        run=run,
                        file=f,
                        part_name=part_name,
                        material_spec=(result or {}).get("appearance", {}).get("materials", [""])[0]
                            if (result or {}).get("appearance", {}).get("materials") else "",
                    )
            elif (result or {}).get("format") == "stl" and (result or {}).get("mesh"):
                # A 3D-print mesh: name it from the file (binary STL headers are
                # exporter text) and carry size + print material into the name,
                # which is what the research prompt sees.
                from files_api.stl import summary
                stem = (f.original_name or "part").rsplit(".", 1)[0]
                BomLineItem.objects.create(
                    run=run, file=f, part_name=f"{stem} (3D-printed part: {summary(result)})"[:300],
                )
            else:
                # For STEP files use the FILE_DESCRIPTION header value as the
                # part name when available. But many STEP headers contain the
                # schema version (e.g. "STEP AP203") rather than an actual part
                # name — detect those and fall back to the filename, which is
                # usually much more useful as a research handle.
                step_description = (result or {}).get("file_description") if result else None
                if step_description and not _is_junk_part_name(step_description):
                    part_name = step_description
                else:
                    # Strip common CAD extensions from the filename for a cleaner label
                    fn = f.original_name or ""
                    for ext in (".step", ".stp", ".STEP", ".STP", ".igs", ".iges", ".IGS", ".IGES"):
                        if fn.endswith(ext):
                            fn = fn[: -len(ext)]
                            break
                    part_name = fn or f.original_name
                BomLineItem.objects.create(
                    run=run,
                    file=f,
                    part_name=part_name,
                )

        # If no processed files, create a placeholder
        if not run.line_items.exists():
            BomLineItem.objects.create(run=run, part_name="(no files processed yet)")

        return Response(BomResearchRunSerializer(run).data, status=status.HTTP_201_CREATED)

    def _create_from_bom(self, request, bom_id):
        """Buyer workspace: source exactly the rows the engineer approved."""
        bom = get_object_or_404(
            Bom.objects.select_related("project", "source_file").prefetch_related("rows"),
            pk=bom_id,
            project__owner=request.user,
        )
        if bom.status != "approved":
            return Response(
                {"detail": "Approve the parts list first: engineering sends it to purchasing."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        run = BomResearchRun.objects.create(project=bom.project, bom=bom, created_by=request.user)
        is_stl = (getattr(bom.source_file, "file_type", "") or "").lower() == "stl"
        for row in bom.rows.all():
            name = row.description or row.part_number or f"Line {row.line_no}"
            if is_stl and "3D-printed" not in name:
                name = f"{name} (3D-printed part)"
            BomLineItem.objects.create(
                run=run,
                file=bom.source_file,
                bom_row=row,
                part_name=name[:300],
                part_number=row.part_number,
                material_spec=" — ".join(v for v in (row.material, row.spec) if v)[:300],
                quantity=row.total_needed,  # qty per product × products built
            )
        return Response(BomResearchRunSerializer(run).data, status=status.HTTP_201_CREATED)


class BomRunDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        run = get_object_or_404(BomResearchRun, pk=pk, created_by=request.user)
        return Response(BomResearchRunSerializer(run).data)


class BomRunInputsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, pk):
        run = get_object_or_404(BomResearchRun, pk=pk, created_by=request.user)
        if run.status not in ("gathering_inputs", "awaiting_team_input"):
            return Response(
                {"detail": f"Run is in '{run.status}' status — inputs cannot be updated."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        answers = request.data.get("answers", {})
        if not isinstance(answers, dict):
            return Response(
                {"detail": "answers must be an object."}, status=status.HTTP_400_BAD_REQUEST
            )

        # Merge new answers into existing inputs
        run.inputs_json = {**run.inputs_json, **answers}

        # Apply material answers to line items
        for key, value in answers.items():
            if key.startswith("material_file_"):
                try:
                    suffix = key[len("material_file_"):]
                    # Try file_id first, then line_item id
                    items = run.line_items.filter(file_id=suffix)
                    if not items.exists():
                        items = run.line_items.filter(id=suffix)
                    items.update(material_spec=value)
                except (ValueError, TypeError):
                    pass

        from datetime import datetime, timezone as tz
        run.status = "researching"
        run.research_log = run.research_log + [
            {
                "ts": datetime.now(tz.utc).strftime("%H:%M:%S"),
                "type": "info",
                "message": "Inputs submitted — starting research pipeline",
            }
        ]
        run.save(update_fields=["inputs_json", "status", "research_log"])

        # Start research pipeline in background (#60)
        from .tasks import enqueue_bom_research
        enqueue_bom_research(run)

        return Response(BomResearchRunSerializer(run).data)


class BomRunQuestionsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        run = get_object_or_404(BomResearchRun, pk=pk, created_by=request.user)
        questions = _build_questions(run, request.user)

        # Strip internal keys before returning
        for q in questions:
            q.pop("_line_item_id", None)

        has_team_contacts = TeamContact.objects.filter(workspace_owner=request.user).exists()

        return Response({
            "run_id": run.id,
            "status": run.status,
            "questions": questions,
            "total": len(questions),
            "has_team_contacts": has_team_contacts,
        })


class BomRunExcelView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        run = get_object_or_404(BomResearchRun, pk=pk, created_by=request.user)
        if not run.excel_s3_key:
            return Response(
                {"detail": "Excel report not yet generated."}, status=status.HTTP_404_NOT_FOUND
            )
        from files_api.s3_service import generate_presigned_url, get_s3_object_metadata

        from .excel_export import upload_bom_workbook

        # Rebuild from the current quotes so edits (and export format changes)
        # show up; it's local work, no model calls. Fall back to the stored copy.
        try:
            upload_bom_workbook(run, key=run.excel_s3_key)
        except Exception:
            logger.exception("Excel rebuild failed for run %s; serving the stored copy", run.id)

        url = generate_presigned_url(run.excel_s3_key, expires=3600)
        metadata = get_s3_object_metadata(run.excel_s3_key)
        generated_at = (
            metadata.get("last_modified").isoformat()
            if metadata.get("last_modified")
            else (run.completed_at.isoformat() if run.completed_at else None)
        )
        filename = run.excel_s3_key.rsplit("/", 1)[-1] if "/" in run.excel_s3_key else run.excel_s3_key
        return Response(
            {
                "url": url,
                "file_size": metadata.get("size"),
                "generated_at": generated_at,
                "filename": filename,
            }
        )


class BomRunLogView(APIView):
    """
    GET /api/bom/runs/<id>/log/?since=HH:MM:SS

    Returns log entries for a run, optionally filtered to only entries whose
    timestamp is strictly after `since`.  Also returns the current run status
    so the frontend knows when to stop polling (status == "completed" | "failed").

    Response:
        {
          "run_id": 42,
          "status": "researching",
          "entries": [
            {"ts": "12:04:01", "type": "search", "message": "..."},
            ...
          ]
        }
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        run = get_object_or_404(BomResearchRun, pk=pk, created_by=request.user)

        since = request.query_params.get("since", "").strip()
        entries = list(run.research_log or [])

        if since:
            entries = [e for e in entries if e.get("ts", "") > since]

        return Response({
            "run_id": run.pk,
            "status": run.status,
            "entries": entries,
        })


class BomRunDraftEmailsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        run = _get_run_for_user(request.user, pk)
        unanswered = _build_questions(run, request.user)
        if not unanswered:
            return Response(
                {"detail": "No unanswered BOM questions remain for this run.", "requests": []},
                status=status.HTTP_200_OK,
            )

        created_or_updated = []
        skipped = []
        for question in unanswered:
            contact = route_contact(request.user, question)
            if not contact:
                skipped.append(
                    {
                        "question": question.get("text", ""),
                        "reason": "No automated team contact available.",
                    }
                )
                continue

            if run.team_requests.filter(
                question=question.get("text", ""),
                recipient_email=contact.email,
                status__in=["sent", "answered", "follow_up"],
            ).exists():
                continue

            subject, body = render_email_draft(run, contact, question)
            team_request, _created = TeamRequest.objects.update_or_create(
                run=run,
                question=question.get("text", ""),
                recipient_email=contact.email,
                status="draft",
                defaults={
                    "contact": contact,
                    "line_item_id": question.get("_line_item_id"),
                    "recipient_name": contact.full_name,
                    "channel": contact.preferred_channel,
                    "question_key": question.get("id", ""),
                    "email_subject": subject,
                    "email_body": body,
                },
            )
            created_or_updated.append(team_request)
            _log(
                run,
                "email",
                f"📧 Draft email generated for {contact.full_name} — {question.get('text', '')[:80]}",
            )

        if created_or_updated:
            run.status = "awaiting_team_input"
            run.save(update_fields=["status"])

        return Response(
            {
                "created_count": len(created_or_updated),
                "requests": TeamRequestSerializer(created_or_updated, many=True).data,
                "skipped": skipped,
            },
            status=status.HTTP_201_CREATED,
        )


class BomRunEmailListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        run = _get_run_for_user(request.user, pk)
        email_requests = run.team_requests.select_related("contact").all()
        return Response(TeamRequestSerializer(email_requests, many=True).data)


class BomRunEmailDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, pk, eid):
        run = _get_run_for_user(request.user, pk)
        team_request = get_object_or_404(run.team_requests.select_related("contact"), pk=eid)
        serializer = TeamRequestUpdateSerializer(
            team_request,
            data=request.data,
            partial=True,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(TeamRequestSerializer(team_request).data)

    def delete(self, request, pk, eid):
        run = _get_run_for_user(request.user, pk)
        team_request = get_object_or_404(run.team_requests.select_related("contact"), pk=eid)
        if team_request.status != "draft":
            return Response(
                {"detail": "Only draft requests can be discarded."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        team_request.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class BomRunEmailApproveView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk, eid):
        run = _get_run_for_user(request.user, pk)
        team_request = get_object_or_404(run.team_requests, pk=eid)
        if team_request.status != "draft":
            return Response(
                {"detail": "Only draft requests can be approved."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        team_request.status = "approved"
        team_request.approved_at = timezone.now()
        team_request.save(update_fields=["status", "approved_at"])
        return Response(TeamRequestSerializer(team_request).data)


class BomRunEmailApproveAllView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        run = _get_run_for_user(request.user, pk)
        approved_count = run.team_requests.filter(status="draft").update(
            status="approved",
            approved_at=timezone.now(),
        )
        return Response({"approved_count": approved_count})


class BomRunEmailSendView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk, eid):
        run = _get_run_for_user(request.user, pk)
        team_request = get_object_or_404(run.team_requests, pk=eid)
        try:
            _send_request(team_request)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as exc:
            record_failure("email_send", team_request.pk, exc)
            return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
        return Response(TeamRequestSerializer(team_request).data)


class BomRunEmailSendAllView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        run = _get_run_for_user(request.user, pk)
        sent = []
        errors = []
        for team_request in run.team_requests.filter(status="approved").order_by("created_at"):
            try:
                _send_request(team_request)
                sent.append(team_request.id)
            except Exception as exc:
                if not isinstance(exc, ValueError):
                    record_failure("email_send", team_request.pk, exc)
                errors.append({"id": team_request.id, "detail": str(exc)})

        return Response({"sent_ids": sent, "error_count": len(errors), "errors": errors})


class BomRunEmailFollowUpView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk, eid):
        run = _get_run_for_user(request.user, pk)
        team_request = get_object_or_404(run.team_requests.select_related("contact"), pk=eid)
        if team_request.status not in {"sent", "answered", "follow_up"} and not team_request.sent_at:
            return Response(
                {"detail": "Follow-up can only be drafted after the original email has been sent."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if team_request.status == "answered":
            return Response(
                {"detail": "Answered requests do not need a follow-up."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if get_follow_up_total_for_contact(run, team_request.recipient_email) >= 1:
            return Response(
                {"detail": "Only one auto follow-up is allowed per contact per run."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        question = {"text": team_request.question}
        contact = team_request.contact
        if contact is None:
            contact = TeamContact(
                full_name=team_request.recipient_name,
                email=team_request.recipient_email,
                preferred_channel=team_request.channel,
            )

        subject, body = render_email_draft(run, contact, question, is_follow_up=True)
        team_request.email_subject = subject
        team_request.email_body = body
        team_request.status = "draft"
        team_request.approved_at = None
        team_request.save(update_fields=["email_subject", "email_body", "status", "approved_at"])
        _log(
            run,
            "email",
            f"⏰ 48h no reply — follow-up draft generated for {team_request.recipient_name}",
        )
        return Response(TeamRequestSerializer(team_request).data)


class BomRunEmailPollView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        run = _get_run_for_user(request.user, pk)
        try:
            answered_ids = poll_run_replies(run)
        except Exception as exc:
            record_failure("email_poll", run.pk, exc)
            raise
        return Response({"answered_ids": answered_ids, "count": len(answered_ids)})
