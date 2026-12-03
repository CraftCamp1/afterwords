import io
import json
import typing
from pathlib import Path

from meetingnotes import api, cli
from meetingnotes import api_models as m
from meetingnotes.engines import ENGINE_NAMES
from meetingnotes.engines.status import ENGINE_LABELS
from meetingnotes.models import ALL_STEPS

SCHEMA_FILE = Path(__file__).resolve().parents[1] / "openapi.json"


def operations(schema):
    for path, methods in schema["paths"].items():
        for method, operation in methods.items():
            yield method, path, operation


def test_committed_schema_is_up_to_date():
    # When this fails, run `uv run meetingnotes openapi --out openapi.json` in service/ and commit it.
    assert SCHEMA_FILE.read_bytes().decode("utf-8") == api.openapi_json()


def test_every_operation_has_a_unique_readable_id():
    ids = [op["operationId"] for _, _, op in operations(api.openapi_schema())]
    assert len(ids) == len(set(ids))
    assert all(i[0].islower() and i.isalnum() for i in ids)


def test_every_operation_documents_401_and_a_typed_success():
    for method, path, operation in operations(api.openapi_schema()):
        assert "401" in operation["responses"], (method, path)
        success = [code for code in operation["responses"] if code.startswith("2")]
        assert len(success) == 1, (method, path)
        if success[0] != "204":
            content = operation["responses"][success[0]]["content"]
            typed = content["text/event-stream"]["itemSchema"] if "text/event-stream" in content else (
                content["application/json"]["schema"]
            )
            assert typed, (method, path)


def test_the_levels_stream_names_its_event_model():
    content = api.openapi_schema()["paths"]["/recording/levels"]["get"]["responses"]["200"]["content"]
    data = content["text/event-stream"]["itemSchema"]["properties"]["data"]
    assert data["contentSchema"] == {"$ref": "#/components/schemas/RecordingLevels"}


def test_schema_literals_match_the_code():
    assert typing.get_args(m.EngineName) == ENGINE_NAMES
    assert typing.get_args(m.StepName) == ALL_STEPS
    assert set(ENGINE_LABELS) == set(ENGINE_NAMES)
    assert set(typing.get_args(m.EngineLabel)) == set(ENGINE_LABELS.values())


def test_openapi_command_writes_the_schema_without_a_data_folder(tmp_path, monkeypatch):
    monkeypatch.setenv("MEETINGNOTES_DATA_DIR", str(tmp_path / "never-made"))
    target = tmp_path / "schema.json"
    assert cli.main(["openapi", "--out", str(target)], out=io.StringIO()) == 0
    assert json.loads(target.read_text(encoding="utf-8"))["info"]["title"] == "meetingnotes"
    assert b"\r\n" not in target.read_bytes()
    out = io.StringIO()
    assert cli.main(["openapi"], out=out) == 0
    assert out.getvalue() == api.openapi_json()
    assert not (tmp_path / "never-made").exists()
