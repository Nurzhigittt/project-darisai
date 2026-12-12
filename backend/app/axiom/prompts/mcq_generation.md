Create one diagnostic multiple-choice question from the lecture evidence.
Return JSON:
{"kind":"mcq","text":"...","citations":[{"kind":"transcript","segment_id":"...","start_ms":0,"end_ms":0,"quote":"..."}],"options":[{"id":"a","text":"..."},{"id":"b","text":"..."}],"stage_complete":false}
A citation of a <document_page> has this shape instead:
{"kind":"document","segment_id":"...","material_id":"...","page":1,"quote":"..."}
Copy kind, segment_id (the tag's id), material_id, page, start_ms and end_ms exactly from the cited tag; the quote is a verbatim substring of that block.
The question must test conceptual understanding, not word recall.
Do not state or hint at the correct option.
Use only the supplied context.
