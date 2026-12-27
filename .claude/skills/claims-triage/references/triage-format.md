# Định dạng file triage

`out/triage/<CLAIM_ID>.json`:

```json
{
  "claim_id": "CLM-001",
  "extraction": { "...": "đúng schema ClaimExtraction, xem extraction-guide.md" },
  "coverage": {
    "relevant_quotes": [{ "clause_id": "AUTO-1.1", "quote": "đâm, va, lật, đổ" }],
    "decision": "covered | partially_covered | not_covered | insufficient_evidence",
    "exclusions_triggered": ["AUTO-2.1"],
    "open_questions": ["..."],
    "summary": "≤ 3 câu, mã điều khoản trong ngoặc vuông [AUTO-1.1]"
  }
}
```

- Không tự ghi `route`, `missing_documents` hay `checks`: `check_triage.mjs` tính và ghi các trường này.
- `coverage` có thể bỏ trống (`null`) khi `extraction.status` khác `ok`.
- Khi `decision = insufficient_evidence`, `summary` bắt đầu bằng "Chưa đủ căn cứ để kết luận."
