from django.db import models
from django.contrib.auth.models import User


class LibraryDocument(models.Model):
    TYPE_CHOICES = [
        ("avl", "Approved Vendor List"),
        ("material-spec", "Material Specification"),
        ("compliance", "Compliance Document"),
        ("previous-bom", "Previous BOM"),
        ("scorecard", "Supplier Scorecard"),
        ("standard", "Design Standard"),
        ("preferred-materials", "Preferred Materials"),
    ]
    INGEST_STATUS_CHOICES = [
        ("pending", "Pending"),
        ("processing", "Processing"),
        ("ready", "Ready"),
        ("failed", "Failed"),
    ]

    workspace_owner = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="library_documents"
    )
    original_name = models.CharField(max_length=255)
    doc_type = models.CharField(max_length=30, choices=TYPE_CHOICES, blank=True)
    s3_key = models.CharField(max_length=500, unique=True)
    file_size = models.BigIntegerField()
    file_type = models.CharField(max_length=50, blank=True)
    source_file = models.ForeignKey(
        "files_api.UploadedFile",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="library_versions",
    )
    extracted_text = models.TextField(blank=True)
    ingest_status = models.CharField(
        max_length=20, choices=INGEST_STATUS_CHOICES, default="pending"
    )
    uploaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-uploaded_at"]

    def __str__(self):
        return f"{self.original_name} ({self.doc_type})"


class LibraryEmbedding(models.Model):
    document = models.OneToOneField(
        LibraryDocument, on_delete=models.CASCADE, related_name="embedding"
    )
    embedding_json = models.JSONField()
    doc_type = models.CharField(max_length=30, blank=True)
    updated_at = models.DateTimeField(auto_now=True)


class BomResearchRun(models.Model):
    STATUS_CHOICES = [
        ("gathering_inputs", "Gathering Inputs"),
        ("researching", "Researching"),
        ("generating_report", "Generating Report"),
        ("awaiting_team_input", "Awaiting Team Input"),
        ("completed", "Completed"),
        ("failed", "Failed"),
    ]

    project = models.ForeignKey(
        "projects.Project", on_delete=models.CASCADE, related_name="bom_runs"
    )
    created_by = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="bom_runs"
    )
    status = models.CharField(
        max_length=30, choices=STATUS_CHOICES, default="gathering_inputs"
    )
    inputs_json = models.JSONField(default=dict)
    research_log = models.JSONField(default=list)
    results_json = models.JSONField(default=dict)
    excel_s3_key = models.CharField(max_length=500, blank=True)
    # Identifies the latest queued research job; older deliveries see a
    # mismatch and stop, so a re-delivered message can't run twice.
    job_token = models.CharField(max_length=32, blank=True)
    library_documents = models.ManyToManyField(
        LibraryDocument, blank=True, related_name="bom_runs"
    )
    # The approved parts list this run sources (buyer workspace). Null for
    # project-wide runs started from the project page.
    bom = models.ForeignKey(
        "Bom", null=True, blank=True, on_delete=models.SET_NULL, related_name="research_runs"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return f"BOM Run {self.id} — {self.project} ({self.status})"


class BomLineItem(models.Model):
    STATUS_CHOICES = [
        ("pending", "Pending"),
        ("researching", "Researching"),
        ("sourced", "Sourced"),
        ("needs_input", "Needs Input"),
    ]

    run = models.ForeignKey(
        BomResearchRun, on_delete=models.CASCADE, related_name="line_items"
    )
    file = models.ForeignKey(
        "files_api.UploadedFile",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="bom_line_items",
    )
    part_name = models.CharField(max_length=300)
    part_number = models.CharField(max_length=100, blank=True)
    material_spec = models.CharField(max_length=300, blank=True)
    quantity = models.IntegerField(default=1)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="pending")
    # The engineer-validated row this line was seeded from, if any.
    bom_row = models.ForeignKey(
        "BomRow", null=True, blank=True, on_delete=models.SET_NULL, related_name="line_items"
    )

    class Meta:
        ordering = ["part_name"]

    def __str__(self):
        return f"{self.part_name} (run {self.run_id})"


class SupplierQuote(models.Model):
    line_item = models.ForeignKey(
        BomLineItem, on_delete=models.CASCADE, related_name="quotes"
    )
    supplier_name = models.CharField(max_length=200)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    # Set when unit_price is for a pack that makes many parts (a filament spool,
    # a resin bottle); cost per part = unit_price / parts_per_pack.
    parts_per_pack = models.PositiveIntegerField(null=True, blank=True)
    moq = models.IntegerField()
    lead_time_days = models.IntegerField()
    tooling_cost = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    landed_cost_usd = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    source_url = models.URLField(blank=True)
    notes = models.TextField(blank=True)
    is_avl = models.BooleanField(default=False)
    is_selected = models.BooleanField(default=False)
    # SCRUM-31: commodity (COTS) status is stored, not guessed from tooling cost.
    COTS_SOURCE_CHOICES = [
        ("agent", "Research agent"),
        ("human", "Human override"),
        ("backfill", "Inferred from tooling cost (backfill)"),
    ]
    is_cots = models.BooleanField(default=False)
    is_cots_source = models.CharField(max_length=10, choices=COTS_SOURCE_CHOICES, default="agent")

    def __str__(self):
        return f"{self.supplier_name} — {self.line_item.part_name}"


class TeamContact(models.Model):
    CHANNEL_CHOICES = [
        ("email", "Email"),
        ("slack", "Slack"),
    ]

    workspace_owner = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="team_contacts"
    )
    added_by = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="added_contacts"
    )
    full_name = models.CharField(max_length=200)
    email = models.EmailField()
    role = models.CharField(max_length=200)
    department = models.CharField(max_length=200, blank=True)
    expertise_tags = models.JSONField(default=list)
    slack_handle = models.CharField(max_length=100, blank=True)
    preferred_channel = models.CharField(
        max_length=10, choices=CHANNEL_CHOICES, default="email"
    )
    notes = models.TextField(blank=True)
    allow_automated = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("workspace_owner", "email")
        ordering = ["full_name"]

    def __str__(self):
        return f"{self.full_name} <{self.email}>"


class GmailCredential(models.Model):
    user = models.OneToOneField(
        User, on_delete=models.CASCADE, related_name="gmail_credential"
    )
    gmail_address = models.EmailField()
    encrypted_access_token = models.TextField(blank=True)
    encrypted_refresh_token = models.TextField(blank=True)
    token_expires_at = models.DateTimeField(null=True, blank=True)
    scopes_json = models.JSONField(default=list)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self):
        return f"GmailCredential {self.gmail_address}"


class TeamRequest(models.Model):
    STATUS_CHOICES = [
        ("draft", "Draft"),
        ("approved", "Approved"),
        ("sent", "Sent"),
        ("answered", "Answered"),
        ("follow_up", "Follow-up Sent"),
    ]

    run = models.ForeignKey(
        BomResearchRun, on_delete=models.CASCADE, related_name="team_requests"
    )
    contact = models.ForeignKey(
        TeamContact,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="team_requests",
    )
    line_item = models.ForeignKey(
        BomLineItem,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="team_requests",
    )
    recipient_email = models.EmailField()
    recipient_name = models.CharField(max_length=200)
    question = models.TextField()
    question_key = models.CharField(max_length=200, blank=True)
    channel = models.CharField(
        max_length=10, choices=TeamContact.CHANNEL_CHOICES, default="email"
    )
    email_subject = models.CharField(max_length=500, blank=True)
    email_body = models.TextField(blank=True)
    status = models.CharField(
        max_length=20, choices=STATUS_CHOICES, default="draft"
    )
    response = models.TextField(blank=True)
    gmail_message_id = models.CharField(max_length=255, blank=True)
    gmail_thread_id = models.CharField(max_length=255, blank=True)
    gmail_reply_message_id = models.CharField(max_length=255, blank=True)
    approved_at = models.DateTimeField(null=True, blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    answered_at = models.DateTimeField(null=True, blank=True)
    follow_up_count = models.IntegerField(default=0)
    last_checked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"TeamRequest {self.id} — {self.recipient_email} ({self.status})"


class Bom(models.Model):
    """A structured BOM extracted from one uploaded file (SCRUM-22).

    Later features (estimates, supplier shortlist, RFQs) reference it by
    ``reference`` (BOM-00012). Rows stay editable until a person approves it.
    """

    STATUS_CHOICES = [
        ("extracting", "Extracting"),
        ("needs_review", "Needs Review"),
        ("approved", "Approved"),
        ("failed", "Failed"),
    ]

    project = models.ForeignKey(
        "projects.Project", on_delete=models.CASCADE, related_name="boms"
    )
    source_file = models.ForeignKey(
        "files_api.UploadedFile",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="boms",
    )
    source_name = models.CharField(max_length=255, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="extracting")
    error = models.TextField(blank=True)
    approved_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    # How many finished products this list builds. Row quantities are per product.
    build_quantity = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    @property
    def reference(self) -> str:
        return f"BOM-{self.pk:05d}"

    def __str__(self):
        return f"{self.reference} — {self.source_name} ({self.status})"


class BomRow(models.Model):
    bom = models.ForeignKey(Bom, on_delete=models.CASCADE, related_name="rows")
    line_no = models.PositiveIntegerField()
    part_number = models.CharField(max_length=100, blank=True)
    description = models.CharField(max_length=500, blank=True)
    material = models.CharField(max_length=200, blank=True)
    process = models.CharField(max_length=100, blank=True)
    quantity = models.PositiveIntegerField(default=1)  # per finished product
    # What you buy and how many of this part one of it makes, e.g. "bottle of resin"
    # makes 40 minis, "pack of 100" screws. Blank / null: bought one each.
    purchase_unit = models.CharField(max_length=60, blank=True)
    parts_per_unit = models.PositiveIntegerField(null=True, blank=True)
    spec = models.CharField(max_length=200, blank=True)
    revision = models.CharField(max_length=20, blank=True)
    # 0-1; below bom_extraction.REVIEW_THRESHOLD the row is flagged for review.
    confidence = models.FloatField(default=1.0)
    flags = models.JSONField(default=list)
    # field name -> where the value came from, e.g. "STEP PRODUCT #20".
    sources = models.JSONField(default=dict)
    edited = models.BooleanField(default=False)
    # SCRUM-35: "sourced" once a supplier quote from an RFQ thread is accepted.
    SOURCING_CHOICES = [("", "Open"), ("rfq_sent", "RFQ sent"), ("sourced", "Sourced")]
    sourcing_status = models.CharField(max_length=10, choices=SOURCING_CHOICES, blank=True, default="")
    # A prototype / entered price per unit (SCRUM-74), compared against the should-cost range.
    entered_price = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    entered_price_note = models.CharField(max_length=200, blank=True)  # e.g. "prototype, Amazon"

    class Meta:
        ordering = ["line_no"]
        indexes = [models.Index(fields=["bom", "part_number"])]

    @property
    def total_needed(self) -> int:
        """Parts needed for the whole build: qty per product × products built."""
        return (self.quantity or 1) * (self.bom.build_quantity or 1)

    @property
    def units_to_buy(self) -> int:
        """Packs / bottles to buy, rounded up; equals total_needed when bought one each."""
        per = self.parts_per_unit or 1
        return -(-self.total_needed // per)

    def __str__(self):
        return f"{self.part_number or '(no part number)'} × {self.quantity}"


class RfqDraft(models.Model):
    """An RFQ spec sheet drafted from one structured BOM row (SCRUM-32).

    Blank quote-critical fields are never filled with guesses; they surface
    as "assumption — confirm" lines until someone fills them in.
    """

    # SCRUM-33/34/35: draft -> sent (or send_failed) -> a reply moves it to
    # quoted / needs_review / declined / info_requested; silence -> escalated.
    STATUS_CHOICES = [
        ("draft", "Draft"),
        ("final", "Final"),
        ("sent", "Sent"),
        ("send_failed", "Send failed"),
        ("needs_review", "Needs review"),
        ("quoted", "Quoted"),
        ("declined", "Declined"),
        ("info_requested", "Info requested"),
        ("escalated", "Escalated"),
    ]
    # field -> label for the quote-critical fields a supplier needs.
    CRITICAL_FIELDS = {
        "part_context": "Part description",
        "material": "Material",
        "blank_size": "Blank / stock size",
        "tolerance": "Tolerance",
        "quantity": "Quantity",
        "due_date": "Quote due date",
    }

    bom_row = models.ForeignKey(BomRow, on_delete=models.CASCADE, related_name="rfq_drafts")
    created_by = models.ForeignKey(User, on_delete=models.CASCADE, related_name="rfq_drafts")
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="draft")
    part_number = models.CharField(max_length=100, blank=True)
    supplier_name = models.CharField(max_length=200, blank=True)
    supplier_email = models.EmailField(blank=True)
    gmail_message_id = models.CharField(max_length=255, blank=True)
    gmail_thread_id = models.CharField(max_length=255, blank=True)
    gmail_reply_message_id = models.CharField(max_length=255, blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    send_error = models.TextField(blank=True)
    last_checked_at = models.DateTimeField(null=True, blank=True)
    replied_at = models.DateTimeField(null=True, blank=True)
    reply_text = models.TextField(blank=True)
    # {intent, unit_price, lead_time_days, moq, notes, confidence}
    parsed_reply = models.JSONField(default=dict, blank=True)
    needs_attention = models.BooleanField(default=False)
    attention_reason = models.CharField(max_length=300, blank=True)
    excluded_suppliers = models.JSONField(default=list, blank=True)
    # Shortlist re-run after a decline, excluding the suppliers above.
    next_suppliers = models.JSONField(default=list, blank=True)
    quote = models.ForeignKey(
        "part_history.Quote", null=True, blank=True, on_delete=models.SET_NULL, related_name="rfqs"
    )
    part_context = models.TextField(blank=True)
    material = models.CharField(max_length=200, blank=True)
    blank_size = models.CharField(max_length=200, blank=True)
    tolerance = models.CharField(max_length=200, blank=True)
    process = models.CharField(max_length=100, blank=True)
    quantity = models.PositiveIntegerField(null=True, blank=True)
    due_date = models.DateField(null=True, blank=True)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    @property
    def assumptions(self) -> list[str]:
        return [
            f"{label}: not stated — assumption — confirm before quoting"
            for field, label in self.CRITICAL_FIELDS.items()
            if getattr(self, field) in (None, "")
        ]

    def __str__(self):
        return f"RFQ {self.pk} — {self.part_number} ({self.status})"
