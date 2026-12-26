"""Transcribes one recording with word timestamps: transcribe.py AUDIO MODEL... > JSON."""
import json
import sys

import faster_whisper


def main() -> None:
    audio, models = sys.argv[1], sys.argv[2:]
    transcripts = []
    for name in models:
        model = faster_whisper.WhisperModel(name, device="cpu", compute_type="int8")
        segments, _ = model.transcribe(audio, language="en", word_timestamps=True)
        transcripts.append([{"word": w.word.strip(), "start": round(w.start, 2)} for s in segments for w in s.words])
    json.dump({"version": faster_whisper.__version__, "transcripts": transcripts}, sys.stdout)


if __name__ == "__main__":
    main()
