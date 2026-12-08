# Donssaem Threads analysis publishing

The daily TOP 5 workflow is unchanged. The separate Donssaem Threads Analysis
workflow accepts one manifest per push to main under
`donssam/threads_analysis_queue/<analysis-id>.json`.

1. Create a unique analysis ID (lowercase ASCII letters, digits, hyphens).
2. Add 1–25 ordered parts. Every text is limited to 500 UTF-16 code units.
   A part may include one chart: kind table or bars, title, subtitle, source,
   up to 10 rows with label/value strings, and alt_text. For bars, include a
   nonnegative numeric number and optionally color (neutral/orange/green/red).
   Use table for signed figures. Chart rows must be manually fact-checked.
3. Keep approved false to generate the preview artifact without public posting.
4. After reviewing the text, charts, sources and receiving publication approval,
   set approved true and commit only that queue. The workflow verifies the
   existing account binding and token, uploads immutable chart PNGs to the
   public repository (requires public access), then publishes the root and
   chained replies in order.
5. Inspect the resulting permalink and state in
   `donssam/threads_analysis_state/<analysis-id>.json`.

The same ID and manifest resume safely; an ambiguous provider publish response
halts rather than risking duplicates. Reconcile the existing publication
before retrying an ambiguous state. Changing a manifest after publication
begins is rejected. Never put access tokens into manifests. Secrets are reused
from the existing workflow.

Manual Actions dispatch defaults to verify (read-only). Preview and publish
require an analysis ID. Preview produces images and manifest as an artifact.
Publishing requires an approved manifest. Charts are generated from structured
data, not a screenshot of the ChatGPT UI. Each chart is public once uploaded.

Example (illustrative only; not a real financial claim):
```json
{"schema_version":1,"id":"demo-analysis","account":"donssam1","approved":false,
 "parts":[{"text":"개념 설명용 예시입니다.","alt_text":"A 10, B 5",
 "chart":{"kind":"bars","title":"항목 비교","subtitle":"가상 수치",
 "source":"예시이며 실제 공시가 아님.",
 "rows":[{"label":"A","value":"10","number":10},{"label":"B","value":"5","number":5}]}},
 {"text":"두 번째 게시물입니다."}]}
```
