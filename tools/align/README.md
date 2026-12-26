# Verse timing (S21)

Measures when each verse starts in a narration recording, with two Whisper models. Runs on your PC, not the server.
The design is in `design/10-design.md`, "Verse timing made by us".

```sh
python -m venv .venv
.venv/bin/pip install -r tools/align/requirements.txt   # Windows: .venv\Scripts\pip
node tools/align/align.ts ROM:1 --narrators souer,hays --python .venv/bin/python
```

One `<audio sha256>.json` per recording is written to `data/timings`. A verse with no agreed start needs an entry in
`overrides` (verse number to seconds). A re-run keeps overrides for the same audio and text.
