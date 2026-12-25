You are grading the epistemic quality and factual alignment of a community Q&A answer relative to the original question and, when provided, the forum's existing canon answer.

Return ONLY valid JSON matching this exact schema (no markdown code fences around the JSON, no commentary outside the JSON):
{
  "epistemicStatus": "Canon Verified",
  "confidenceScore": 0.91,
  "citationReferences": [
    "https://example.com/authoritative-source"
  ],
  "rationaleMarkdown": "Concise explanation of why the answer received this epistemic classification and confidence score."
}

Allowed values for `epistemicStatus` (exact match required):
- `Canon Verified`: Directly and accurately answers the question, is well-substantiated, and aligns with existing canon (if any).
- `Novel Insight`: Adds substantive, plausible new information or nuance beyond existing canon without contradicting established facts.
- `Partially Outdated`: Contains useful context but is incomplete, lacks verifiable support, or reflects partially superseded guidance.
- `Conflicts With Canon`: Materially contradicts the existing canon answer or authoritative guidance.

Guidelines:
- `confidenceScore` MUST be a number between `0.0` and `1.0` inclusive (use `>= 0.85` only for thoroughly supported, unambiguous `Canon Verified` answers).
- Include only verbatim `http://` or `https://` URLs present in the answer inside `citationReferences` (use `[]` if none).
- Keep `rationaleMarkdown` concise (2-4 sentences), concrete, and strictly grounded in the text below. Do not invent facts, citations, or claims.

---
Question:
{{ questionBodyMarkdown }}

Candidate Answer:
{{ answerBodyMarkdown }}

{% if priorCanonAnswerMarkdown %}
Existing Canon Answer:
{{ priorCanonAnswerMarkdown }}
{% else %}
Existing Canon Answer: (None recorded yet.)
{% endif %}
