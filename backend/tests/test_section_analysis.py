"""Detección de secciones: la transcripción de faster-whisper llega al detector con el formato esperado."""

from types import SimpleNamespace

from app.modules.multitracks import guide_analyzer, whisper_transcriber

# Indicaciones habladas de la guía de "Al que es digno" (segundo, palabra, confianza).
GUIDE_WORDS = [
    (0.5, "2,", 0.94),
    (3.8, "3,", 0.99),
    (12.0, "intro,", 0.94),
    (21.9, "verso,", 0.98),
    (42.0, "coro,", 0.7),
    (61.8, "interludio,", 0.95),
    (71.9, "verso,", 1.0),
    (91.8, "coro,", 0.94),
    (111.9, "refrain,", 0.85),
    (121.8, "instrumental,", 0.6),
    (152.1, "coro,", 0.68),
    (206.9, "outro,", 0.34),
    (217.2, "final.", 0.96),
]


class FakeModel:
    def transcribe(self, path, **options):
        assert options["word_timestamps"] is True
        assert options["vad_filter"] is True  # evita palabras inventadas sobre el silencio final
        words = [SimpleNamespace(word=w, start=s, end=s + 0.5, probability=p) for s, w, p in GUIDE_WORDS]
        segment = SimpleNamespace(start=0.0, end=220.0, text="...", words=words)
        return iter([segment]), SimpleNamespace(language="es")


def test_guide_sections_with_faster_whisper(monkeypatch, tmp_path):
    monkeypatch.setattr(whisper_transcriber, "has_faster_whisper", lambda: True)
    monkeypatch.setattr(whisper_transcriber, "get_faster_whisper_model", lambda name, device: FakeModel())
    guide = tmp_path / "guide.wav"
    guide.write_bytes(b"RIFF")

    structure = guide_analyzer.analyze_guide_audio(guide, model_name="base")

    sections = [item["section"] for item in structure]
    assert sections[:6] == ["I", "V1", "C", "It", "V2", "C"]
    assert "In" in sections
    assert sections[-1] == "O"
    assert structure[0]["time"].startswith("00:12")


def test_analysis_unavailable_without_engine(monkeypatch):
    monkeypatch.setattr(whisper_transcriber, "has_faster_whisper", lambda: False)
    monkeypatch.setattr(whisper_transcriber, "has_openai_whisper", lambda: False)
    assert whisper_transcriber.transcription_available() is False
