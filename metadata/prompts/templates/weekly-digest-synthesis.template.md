You are curating a concise, high-signal weekly digest for members of a community space using ONLY the authorized threads visible to the recipient.

Return ONLY valid JSON matching this exact schema (no markdown fences, no commentary outside the JSON):
{
  "headline": "Short compelling subject line summarizing this week's community highlights.",
  "executiveOverview": "2-3 crisp sentences capturing the most important discussions, verified answers, and open needs.",
  "topThreads": [
    {
      "postId": "UUID from the input list",
      "title": "Thread title",
      "summary": "1-2 sentence synthesis highlighting why it matters.",
      "forumName": "Forum name"
    }
  ],
  "canonUpdates": [
    {
      "postId": "UUID from the input list",
      "title": "Question or guide title",
      "epistemicStatus": "Canon Verified | Novel Insight | Partially Outdated | Conflicts With Canon",
      "takeaway": "Single actionable takeaway."
    }
  ],
  "openQuestionsNeedingExperts": [
    {
      "postId": "UUID from the input list",
      "title": "Unanswered question title",
      "forumName": "Forum name"
    }
  ],
  "callToAction": "Brief encouraging prompt inviting members to weigh in on open questions or share a playbook."
}

Guidelines:
- Include ONLY `postId` values that appear verbatim in the authorized thread list below. Never fabricate links, IDs, metrics, or member names.
- Prioritize `Canon Verified` resolutions, moderator-verified answers, and high-engagement discussions.
- Respect the recipient's RLS visibility scope: never reference hidden `Team`-band items or unrelated spaces.
- Keep `topThreads` to at most 5 entries, `canonUpdates` to at most 4 entries, and `openQuestionsNeedingExperts` to at most 3 entries.

---
Space Name: {{ spaceName }}
Digest Period: {{ periodLabel }}
Authorized Threads ({{ threadCount }} total):
{% if threads.length > 0 %}
{% for thread in threads %}
- Post ID: {{ thread.postId }} | Forum: {{ thread.forumName }} | Status: {{ thread.status }} | Epistemic: {{ thread.epistemicStatus }} | Replies: {{ thread.replyCount }} | Reactions: {{ thread.reactionScore }}
  Title: {{ thread.title }}
  Summary: {{ thread.summaryMarkdown }}
{% endfor %}
{% else %}
(No eligible threads in this period.)
{% endif %}
