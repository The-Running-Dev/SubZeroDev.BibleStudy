"""Transcribes one recording with word timestamps: transcribe.py AUDIO MODEL... > JSON."""
import json
import sys

import faster_whisper
from faster_whisper.audio import decode_audio

RATE = 16000
GAP_SECONDS = 4.0


def words_in(model, samples, offset=0.0):
    segments, _ = model.transcribe(samples, language="en", word_timestamps=True)
    return [(w.word.strip(), w.start + offset, w.end + offset) for s in segments for w in s.words]


# Whisper sometimes jumps over speech, typically after the pause that follows a chapter title, so every
# silent stretch of the transcript is transcribed again on its own.
def transcribe(model, samples):
    words = words_in(model, samples)
    again = []
    for (_, _, end), (_, start, _) in zip(words, words[1:]):
        if start - end > GAP_SECONDS:
            low, high = end + 0.2, start - 0.1
            again += [w for w in words_in(model, samples[int(low * RATE) : int(high * RATE)], low) if w[1] < high]
    return sorted(words + again, key=lambda w: w[1])


def main() -> None:
    audio, models = sys.argv[1], sys.argv[2:]
    samples = decode_audio(audio, sampling_rate=RATE)
    transcripts = []
    for name in models:
        model = faster_whisper.WhisperModel(name, device="cpu", compute_type="int8")
        transcripts.append([{"word": word, "start": round(float(start), 2)} for word, start, _ in transcribe(model, samples)])
    json.dump({"version": faster_whisper.__version__, "transcripts": transcripts}, sys.stdout)


if __name__ == "__main__":
    main()
