# Verse timing (S21)

Measures when each verse starts in a narration recording, with three Whisper models. It does not run on the server.
The design is in `design/10-design.md`, "Verse timing made by us".

```sh
python -m venv .venv
.venv/bin/pip install -r tools/align/requirements.txt   # Windows: .venv\Scripts\pip
node tools/align/align.ts ROM:1-16 --narrators souer,hays --python .venv/bin/python
```

One `<audio sha256>.json` per recording is written to `timings/`, which is committed and copied into the image.
A verse has a start when at least two models agree within 1 s. A re-run skips recordings already measured.
A verse with no agreed start can be given one by hand under `overrides` (verse number to seconds).
