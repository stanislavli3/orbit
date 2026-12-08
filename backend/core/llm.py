"""One place for the Claude model Orbit calls, and for reading its replies.

``ORBIT_MODEL`` (env) picks the model for every call. The default is Claude
Haiku 5.5, the cheapest current model; set ``ORBIT_MODEL=claude-sonnet-4-6``
(or another ID priced in :mod:`core.usage`) to move everything back up.

Haiku 5.5 thinks by default, so a reply can start with a ``thinking`` block:
read text with :func:`response_text`, never ``response.content[0].text``.
"""

import os

MODEL = os.environ.get("ORBIT_MODEL", "claude-haiku-5-5")

# For short single-shot jobs (JSON, one-paragraph summaries) and for the sourcing
# agent loop, which trims and replays its history: no thinking, so max_tokens all
# goes to the answer. Accepted by Haiku 5.5 at its default effort and by Sonnet 4.6.
NO_THINKING = {"thinking": {"type": "disabled"}}


def response_text(response) -> str:
    """The reply's text blocks joined, ignoring thinking and tool blocks."""
    parts = []
    for block in getattr(response, "content", None) or []:
        if isinstance(block, dict):
            if block.get("type", "text") == "text":
                parts.append(block.get("text", ""))
        elif getattr(block, "type", "text") == "text":
            parts.append(getattr(block, "text", ""))
    return "".join(parts).strip()
