from rest_framework import serializers
from datetime import timedelta
from .bom_extraction import REVIEW_THRESHOLD
from .models import (
    Bom,
    BomRow,
    TeamContact,
    GmailCredential,
    BomResearchRun,
    BomLineItem,
    SupplierQuote,
    RfqDraft,
    LibraryDocument,
    TeamRequest,
)


class LibraryDocumentSerializer(serializers.ModelSerializer):
    bom_run_count = serializers.SerializerMethodField()

    class Meta:
        model = LibraryDocument
        fields = [
            "id",
            "original_name",
            "doc_type",
            "file_type",
            "file_size",
            "uploaded_at",
            "bom_run_count",
            "ingest_status",
        ]
        read_only_fields = [
            "id", "original_name", "file_type", "file_size", "uploaded_at", "bom_run_count", "ingest_status",
        ]

    def get_bom_run_count(self, obj):
        return obj.bom_runs.count()


class SupplierQuoteSerializer(serializers.ModelSerializer):
    class Meta:
        model = SupplierQuote
        fields = [
            "id",
            "supplier_name",
            "unit_price",
            "parts_per_pack",
            "moq",
            "lead_time_days",
            "tooling_cost",
            "landed_cost_usd",
            "source_url",
            "notes",
            "is_avl",
            "is_selected",
            "is_cots",
            "is_cots_source",
        ]
        read_only_fields = ["is_cots_source"]


class BomLineItemSerializer(serializers.ModelSerializer):
    quotes = SupplierQuoteSerializer(many=True, read_only=True)
    file_name = serializers.SerializerMethodField()

    class Meta:
        model = BomLineItem
        fields = [
            "id",
            "file",
            "file_name",
            "part_name",
            "part_number",
            "material_spec",
            "quantity",
            "status",
            "bom_row",
            "quotes",
        ]
        read_only_fields = ["bom_row"]

    def get_file_name(self, obj):
        return obj.file.original_name if obj.file else None


class BomResearchRunSerializer(serializers.ModelSerializer):
    line_items = BomLineItemSerializer(many=True, read_only=True)

    class Meta:
        model = BomResearchRun
        fields = [
            "id",
            "project",
            "bom",
            "status",
            "inputs_json",
            "research_log",
            "results_json",
            "excel_s3_key",
            "line_items",
            "created_at",
            "completed_at",
        ]
        read_only_fields = [
            "id",
            "project",
            "bom",
            "status",
            "research_log",
            "results_json",
            "excel_s3_key",
            "line_items",
            "created_at",
            "completed_at",
        ]


class TeamContactSerializer(serializers.ModelSerializer):
    class Meta:
        model = TeamContact
        fields = [
            "id",
            "full_name",
            "email",
            "role",
            "department",
            "expertise_tags",
            "slack_handle",
            "preferred_channel",
            "notes",
            "allow_automated",
            "added_by",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "added_by", "created_at", "updated_at"]


class GmailCredentialSerializer(serializers.ModelSerializer):
    has_refresh_token = serializers.SerializerMethodField()

    class Meta:
        model = GmailCredential
        fields = [
            "id",
            "gmail_address",
            "token_expires_at",
            "scopes_json",
            "has_refresh_token",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "token_expires_at",
            "has_refresh_token",
            "created_at",
            "updated_at",
        ]

    def get_has_refresh_token(self, obj):
        return bool(obj.encrypted_refresh_token)


class TeamRequestSerializer(serializers.ModelSerializer):
    contact = TeamContactSerializer(read_only=True)
    is_overdue = serializers.SerializerMethodField()

    class Meta:
        model = TeamRequest
        fields = [
            "id",
            "run",
            "contact",
            "line_item",
            "recipient_email",
            "recipient_name",
            "question",
            "question_key",
            "channel",
            "email_subject",
            "email_body",
            "status",
            "response",
            "gmail_message_id",
            "gmail_thread_id",
            "gmail_reply_message_id",
            "approved_at",
            "sent_at",
            "answered_at",
            "follow_up_count",
            "last_checked_at",
            "is_overdue",
            "created_at",
        ]
        read_only_fields = [
            "id",
            "run",
            "contact",
            "line_item",
            "question",
            "question_key",
            "status",
            "response",
            "gmail_message_id",
            "gmail_thread_id",
            "gmail_reply_message_id",
            "approved_at",
            "sent_at",
            "answered_at",
            "follow_up_count",
            "last_checked_at",
            "is_overdue",
            "created_at",
        ]

    def get_is_overdue(self, obj):
        if obj.status != "sent" or not obj.sent_at:
            return False
        from django.utils import timezone

        return obj.sent_at <= timezone.now() - timedelta(hours=48)


class TeamRequestUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = TeamRequest
        fields = [
            "recipient_email",
            "recipient_name",
            "channel",
            "email_subject",
            "email_body",
        ]

    def validate_channel(self, value):
        if value not in {"email", "slack"}:
            raise serializers.ValidationError("Invalid channel.")
        return value

    def update(self, instance, validated_data):
        if instance.status != "draft":
            raise serializers.ValidationError(
                {"detail": "Only draft requests can be edited."}
            )

        request = self.context.get("request")
        recipient_email = validated_data.get("recipient_email")
        if request and recipient_email:
            matched_contact = TeamContact.objects.filter(
                workspace_owner=request.user,
                email=recipient_email,
            ).first()
            instance.contact = matched_contact

        return super().update(instance, validated_data)


class BomRowSerializer(serializers.ModelSerializer):
    needs_review = serializers.SerializerMethodField()
    missing = serializers.SerializerMethodField()
    total_needed = serializers.IntegerField(read_only=True)
    units_to_buy = serializers.IntegerField(read_only=True)

    class Meta:
        model = BomRow
        fields = [
            "id", "line_no", "part_number", "description", "material", "process",
            "quantity", "purchase_unit", "parts_per_unit", "total_needed", "units_to_buy",
            "spec", "revision", "confidence", "flags", "sources", "edited", "needs_review",
            "missing", "sourcing_status", "entered_price", "entered_price_note",
        ]
        read_only_fields = ["id", "line_no", "confidence", "flags", "sources", "edited", "needs_review",
                            "missing", "sourcing_status", "entered_price", "entered_price_note"]
        extra_kwargs = {"parts_per_unit": {"min_value": 1}}

    def get_needs_review(self, row) -> bool:
        return not row.edited and row.confidence < REVIEW_THRESHOLD

    def get_missing(self, row) -> list[str]:
        from .readiness import missing_fields
        return missing_fields(row)


class BomSerializer(serializers.ModelSerializer):
    reference = serializers.CharField(read_only=True)
    rows = BomRowSerializer(many=True, read_only=True)
    review_count = serializers.SerializerMethodField()
    missing_count = serializers.SerializerMethodField()
    latest_run_id = serializers.SerializerMethodField()
    project_name = serializers.CharField(source="project.name", read_only=True)

    class Meta:
        model = Bom
        fields = [
            "id", "reference", "project", "project_name", "source_file", "source_name", "status",
            "error", "build_quantity", "approved_at", "created_at", "review_count", "missing_count", "latest_run_id", "rows",
        ]

    def get_review_count(self, bom) -> int:
        return sum(1 for r in bom.rows.all() if not r.edited and r.confidence < REVIEW_THRESHOLD)

    def get_missing_count(self, bom) -> int:
        from .readiness import bom_missing
        return len(bom_missing(bom))

    def get_latest_run_id(self, bom) -> int | None:
        """Newest run on this list, including one engineering ran on the whole project."""
        from .run_suggestions import runs_for_bom

        run = runs_for_bom(bom).first()
        return run.pk if run else None


class RfqDraftSerializer(serializers.ModelSerializer):
    assumptions = serializers.ListField(child=serializers.CharField(), read_only=True)
    bom_reference = serializers.CharField(source="bom_row.bom.reference", read_only=True)
    bom_id = serializers.IntegerField(source="bom_row.bom_id", read_only=True)
    row_sourcing_status = serializers.CharField(source="bom_row.sourcing_status", read_only=True)
    demo_mode = serializers.SerializerMethodField()
    research = serializers.SerializerMethodField()
    # The drafted email; the buyer copies it or opens it in their own mail app.
    email_subject = serializers.SerializerMethodField()
    email_body = serializers.SerializerMethodField()

    LOOP_FIELDS = [
        "gmail_message_id", "gmail_thread_id", "sent_at", "send_error", "last_checked_at",
        "replied_at", "reply_text", "parsed_reply", "needs_attention", "attention_reason",
        "excluded_suppliers", "next_suppliers", "quote",
    ]

    class Meta:
        model = RfqDraft
        fields = [
            "id", "bom_row", "bom_id", "bom_reference", "status", "part_number", "part_context", "material",
            "blank_size", "tolerance", "process", "quantity", "due_date", "notes",
            "supplier_name", "supplier_email", "row_sourcing_status", "demo_mode",
            "gmail_message_id", "gmail_thread_id", "sent_at", "send_error", "last_checked_at",
            "replied_at", "reply_text", "parsed_reply", "needs_attention", "attention_reason",
            "excluded_suppliers", "next_suppliers", "quote", "research", "email_subject", "email_body",
            "assumptions", "created_at", "updated_at",
        ]
        read_only_fields = [
            "id", "bom_row", "bom_id", "bom_reference", "status", "row_sourcing_status", "demo_mode", "research",
            "email_subject", "email_body",
            "gmail_message_id", "gmail_thread_id", "sent_at", "send_error", "last_checked_at",
            "replied_at", "reply_text", "parsed_reply", "needs_attention", "attention_reason",
            "excluded_suppliers", "next_suppliers", "quote",
            "assumptions", "created_at", "updated_at",
        ]

    def get_demo_mode(self, obj) -> bool:
        from .rfq_loop import demo_mode

        return demo_mode()

    def get_email_subject(self, obj) -> str:
        from .rfq_loop import render_rfq_email

        return render_rfq_email(obj)[0]

    def get_email_body(self, obj) -> str:
        from .rfq_loop import render_rfq_email

        return render_rfq_email(obj)[1]

    def get_research(self, obj) -> dict | None:
        """What Orbit's supplier research found for this row (buyer-only context)."""
        from .excel_export import pack_size, per_part
        from .rfq_views import researched_supplier

        quote = researched_supplier(obj.bom_row)
        if quote is None:
            return None
        return {
            "supplier_name": quote.supplier_name,
            "unit_price": str(quote.unit_price),
            "parts_per_pack": pack_size(quote),
            "per_part": f"{per_part(quote):.4f}",
            "moq": quote.moq,
            "lead_time_days": quote.lead_time_days,
            "source_url": quote.source_url,
        }
