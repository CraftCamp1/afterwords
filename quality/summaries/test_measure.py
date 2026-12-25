import json

import httpx
import httpx2
import pytest
from meetingnotes.config import Settings
from meetingnotes.core.summarize import SummarizeError
from meetingnotes.engines import EngineError, claude_api
from meetingnotes.engines.ollama import OllamaEngine

import measure
from measure import KEY, MEASURED, ClaudeWithALimit, is_the_models_fault, is_there, prepare_model, summarize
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


def claude(tmp_path, stop_at=2.0, answer="# Beslutninger\n- Lansering 15. februar.", tokens_out=50_000):
    """The engine with a service of our own behind it, and what it was asked."""
    asked = []

    def events():
        usage = {"input_tokens": 100_000, "output_tokens": 0}
        yield "message_start", {
            "message": {
                "id": "msg_1", "type": "message", "role": "assistant", "model": claude_api.DEFAULT_MODEL,
                "content": [], "stop_reason": None, "stop_sequence": None, "usage": usage,
            }
        }  # fmt: skip
        yield "content_block_start", {"index": 0, "content_block": {"type": "text", "text": ""}}
        yield "content_block_delta", {"index": 0, "delta": {"type": "text_delta", "text": answer}}
        yield "content_block_stop", {"index": 0}
        yield (
            "message_delta",
            {
                "delta": {"stop_reason": "end_turn", "stop_sequence": None},
                "usage": {"output_tokens": tokens_out},
            },
        )
        yield "message_stop", {}

    def reply(request):
        asked.append(request)
        if answer is None:
            return httpx2.Response(401, json={"error": {"type": "authentication_error", "message": "no"}})
        body = "".join(f"event: {n}\ndata: {json.dumps({'type': n} | data)}\n\n" for n, data in events())
        return httpx2.Response(200, headers={"content-type": "text/event-stream"}, text=body)

    client = httpx2.Client(transport=httpx2.MockTransport(reply))
    return ClaudeWithALimit("invented-key", stop_at, tmp_path / "dollars.json", http_client=client), asked


def test_claude_is_asked_through_the_apps_own_steps_and_the_cost_is_kept(tmp_path):
    engine, asked = claude(tmp_path, stop_at=10)
    body, spent = summarize(BOOKING, engine, Settings())
    assert body == "# Beslutninger\n- Lansering 15. februar."
    assert "Lars: Det kan jeg gjøre." in json.loads(asked[0].content)["messages"][0]["content"]
    assert {request.url.host for request in asked} == {claude_api.API_HOST}
    # 100,000 tokens in and 50,000 out are 70 cents.
    assert spent["dollars"] == pytest.approx(0.70 * len(asked))
    assert engine.spent == pytest.approx(spent["dollars"])


def test_claude_is_not_asked_when_the_answer_could_bring_the_cost_over_the_limit(tmp_path):
    engine, asked = claude(tmp_path)
    engine.complete("system", "user")
    engine.complete("system", "user")
    assert engine.spent == pytest.approx(1.40)
    # A second run on this computer goes on from the same sum.
    engine, more = claude(tmp_path)
    with pytest.raises(SystemExit, match="Stopped at 1.40 dollars"):
        engine.complete("system", "user")
    assert (len(asked), len(more)) == (2, 0)


def test_a_request_that_failed_is_counted_as_the_most_it_can_cost(tmp_path):
    engine, _ = claude(tmp_path, answer=None)
    with pytest.raises(EngineError):
        engine.complete("system", "user")
    assert engine.spent == pytest.approx(0.64, abs=0.001)


def test_the_run_stops_at_the_first_meeting_claude_fails(monkeypatch, tmp_path, capsys):
    engine, asked = claude(tmp_path, answer=None)
    monkeypatch.setattr(measure, "OUT", tmp_path)
    monkeypatch.setattr(measure, "ClaudeWithALimit", lambda *_: engine)
    monkeypatch.setattr("sys.argv", ["measure.py", "--name", "a", "--claude", "no-booking", "en-office"])
    monkeypatch.delenv(KEY, raising=False)
    with pytest.raises(SystemExit, match=f"no key in {KEY}"):
        measure.main()
    monkeypatch.setenv(KEY, "invented-key")
    with pytest.raises(SystemExit, match="no-booking: Claude: the key was refused"):
        measure.main()
    assert len(asked) == 1
    assert "invented-key" not in capsys.readouterr().out
