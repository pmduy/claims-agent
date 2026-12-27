# T01 — log gọi tool thật (stdio, role triage_agent)

Sinh bởi `node evals/t01-tool-design/call-log.mjs` lúc 2026-12-27T15:19:04.604Z.

## Gọi đúng: `check_documents`

Request (`tools/call`):
```json
{
  "name": "check_documents",
  "arguments": {
    "claim_id": "CLM-021",
    "incident_type": "illness",
    "treatment_setting": "inpatient",
    "injury_reported": "no"
  }
}
```

Response — `isError: false`:
```json
{
  "content": [
    {
      "type": "text",
      "text": "{\n \"claim_id\": \"CLM-021\",\n \"required\": [\n  \"claim_form\",\n  \"discharge_paper\",\n  \"invoice\",\n  \"itemized_bill\"\n ],\n \"submitted\": [\n  \"claim_form\",\n  \"discharge_paper\"\n ],\n \"missing\": [\n  \"invoice\",\n  \"itemized_bill\"\n ]\n}"
    }
  ]
}
```

## Gọi lỗi (hồ sơ không tồn tại): `get_claim`

Request (`tools/call`):
```json
{
  "name": "get_claim",
  "arguments": {
    "claim_id": "CLM-999"
  }
}
```

Response — `isError: true`:
```json
{
  "content": [
    {
      "type": "text",
      "text": "Không tìm thấy hồ sơ \"CLM-999\". Mã có dạng CLM-000; gọi search_claims để xem các mã hợp lệ."
    }
  ],
  "isError": true
}
```

## Gọi lỗi (sai schema, bị chặn trước khi chạy): `get_claim`

Request (`tools/call`):
```json
{
  "name": "get_claim",
  "arguments": {
    "claim_id": "2"
  }
}
```

Response — `isError: true`:
```json
{
  "content": [
    {
      "type": "text",
      "text": "MCP error -32602: Input validation error: Invalid arguments for tool get_claim: claim_id phải có dạng CLM-000, ví dụ CLM-002. Gọi search_claims nếu chưa biết mã. at claim_id"
    }
  ],
  "isError": true
}
```
