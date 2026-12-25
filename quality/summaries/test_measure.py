import json

import httpx
import pytest
from meetingnotes.config import Settings
from meetingnotes.core.summarize import SummarizeError
from meetingnotes.engines import EngineError
from meetingnotes.engines.ollama import OllamaEngine

import measure
from measure import MEASURED, is_the_models_fault, is_there, prepare_model, summarize
from meetings import INVENTED, read

BOOKING = read(INVENTED / "no-booking.json")


def test_a_meeting_goes_through_the_apps_own_steps():
    asked = []

    def answer(request):
        asked.append(json.loads(request.content))
        message = {"role": "assistant", "content": "# Beslutninger\n- Lansering 15. februar."}
        return httpx.Response(200, json={"message": message, "prompt_eval_count": 1500, "eval_count": 20})

    client = httpx.Client(transport=httpx.MockTransport(answer))
    settings = Settings(ollama_model=MEASURED)
    engine = OllamaEngine(settings.ollama_url, MEASURED, num_ctx=settings.ollama_num_ctx, client=client)
    body, spent = summarize(BOOKING, engine, settings)

    assert body == "# Beslutninger\n- Lansering 15. februar."
    assert (spent["answers"], spent["tokens_in"], spent["tokens_out"]) == (1, 1500, 20)
    assert len(asked) == 1
    transcript = asked[0]["messages"][1]["content"]
    assert "Thursday 2026-12-17" in transcript
    assert "Lars: Det kan jeg gjøre. Jeg sender dem en e-post i morgen." in transcript
    assert "Speaker 1" not in transcript


def test_an_answer_the_model_spoiled_is_told_from_ollama_stopping():
    def engine(**reply):
        client = httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(**reply)))
        return OllamaEngine("http://127.0.0.1:11434", MEASURED, client=client)

    def fault(**reply):
        with pytest.raises(EngineError) as raised:
            engine(**reply).complete("system", "user")
        return is_the_models_fault(raised.value)

    assert fault(status_code=200, json={"message": {"content": ""}})
    assert fault(status_code=200, json={"message": {"content": "- a"}, "done_reason": "length"})
    assert not fault(status_code=500, json={"error": "unexpected EOF"})


def test_the_model_gets_a_fixed_seed_under_a_name_of_its_own():
    made = []

    def answer(request):
        if request.url.path == "/api/tags":
            return httpx.Response(200, json={"models": [{"name": "small:1b", "digest": "abc"}]})
        made.append(json.loads(request.content))
        return httpx.Response(200, json={"status": "success"})

    client = httpx.Client(base_url="http://127.0.0.1:11434", transport=httpx.MockTransport(answer))
    assert prepare_model(client, "small:1b", 1) == "abc"
    assert made[0]["model"] == MEASURED
    assert made[0]["parameters"] == {"seed": 1}
    with pytest.raises(SystemExit, match="ollama pull large:70b"):
        prepare_model(client, "large:70b", 1)
    with pytest.raises(SystemExit, match="does not run on this computer"):
        prepare_model(client, "large:480b-cloud", 1)


def test_an_answer_that_is_there_is_kept_unless_it_was_made_in_another_way(tmp_path):
    how = {"model": "small:1b", "seed": 1}
    assert not is_there(tmp_path, "a", how)
    (tmp_path / "a.md").write_text("# Decisions\n", encoding="utf-8")
    (tmp_path / "a.json").write_text(json.dumps(how | {"spent": {"seconds": 5}}), encoding="utf-8")
    assert is_there(tmp_path, "a", how)
    with pytest.raises(SystemExit, match="another model or seed"):
        is_there(tmp_path, "a", how | {"seed": 2})


def test_a_meeting_where_ollama_stops_is_left_out(monkeypatch, tmp_path):
    def written(meeting, engine, settings):
        if meeting.name == "no-booking":
            raise EngineError("unexpected EOF")
        if meeting.name == "en-office":
            raise SummarizeError("did not shorten the text")
        return "# Decisions", {"seconds": 1}

    client = httpx.Client
    transport = httpx.MockTransport(lambda request: httpx.Response(200, json={"version": "1"}))
    monkeypatch.setattr(httpx, "Client", lambda **kw: client(**kw, transport=transport))
    monkeypatch.setattr(measure, "OUT", tmp_path)
    monkeypatch.setattr(measure, "prepare_model", lambda *_: "abc")
    monkeypatch.setattr(measure, "summarize", written)
    monkeypatch.setattr("sys.argv", ["measure.py", "--name", "a", "no-booking", "en-office", "en-release"])
    (tmp_path / "a").mkdir()
    (tmp_path / "a" / "no-booking.json").write_text("{}", encoding="utf-8")
    with pytest.raises(SystemExit, match="no-booking: unexpected EOF"):
        measure.main()
    names = {path.name for path in (tmp_path / "a").iterdir()}
    assert names == {"en-office.json", "en-release.json", "en-release.md"}
