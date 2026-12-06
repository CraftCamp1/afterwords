import json
import logging

from meetingnotes import store
from meetingnotes.core import decisions as text
from test_api import client_for

FIRST = """## Summary
Talked.

## Decisions
- **Delivery** by 20 December.
- We keep the weekly meeting.
- None

## Topics
- Not a decision line"""
SECOND = "## Decisions\n- Delivery moves to 15 January, not 20 December.\n- We keep the weekly meeting.\n"


def add_meeting(deps, summary, started_at, title="Customer sync"):
    conn = deps.connect()
    try:
        meeting = store.create_meeting(
            conn, title=title, space="work", engine="ollama", started_at=started_at
        )
        store.update_meeting(conn, meeting.id, status="done")
        if summary:
            store.add_summary(
                conn, meeting.id, engine="ollama", model="m", template_id=None, body_markdown=summary
            )
        return meeting.id
    finally:
        conn.close()


def test_extract_takes_the_lines_under_a_decisions_heading_once():
    found = text.extract(FIRST + "\n\n## Vedtak\n- Delivery by 20 december\n- Ny leverandør velges i mars.")
    assert [c.text for c in found] == [
        "Delivery by 20 December.",
        "We keep the weekly meeting.",
        "Ny leverandør velges i mars.",
    ]
    assert text.extract("## Summary\n- nothing decided here") == []


def test_suggest_tells_a_repeat_from_a_change_and_leaves_unrelated_lines():
    standing = [(1, "Delivery by 20 December."), (2, "We keep the weekly meeting.")]
    assert text.suggest("We keep the weekly meeting", standing) == text.Suggestion(2, "same")
    assert text.suggest("Delivery moves to 15 January, not 20 December.", standing) == text.Suggestion(
        1, "changed"
    )
    assert text.suggest("A new supplier is chosen in March.", standing) is None
    assert text.suggest("", standing) is None
    assert text.title_of("x " * 100).endswith("…") and len(text.title_of("x " * 100)) == text.MAX_TITLE_CHARS


def test_series_are_made_renamed_and_removed_only_without_decisions(deps):
    meeting_id = add_meeting(deps, FIRST, "2026-11-20T09:00:00+00:00")
    with client_for(deps) as client:
        series = client.post("/series", json={"name": " Customer X "}).json()
        assert series == {"id": series["id"], "name": "Customer X", "meetings": 0, "decisions": 0}
        assert client.post("/series", json={"name": "customer x"}).status_code == 409
        other = client.post("/series", json={"name": "Other"}).json()
        assert client.patch(f"/series/{other['id']}", json={"name": "Customer X"}).status_code == 409
        assert client.patch(f"/series/{other['id']}", json={"name": "Board"}).json()["name"] == "Board"
        assert [s["name"] for s in client.get("/series").json()] == ["Board", "Customer X"]

        assert client.put(f"/meetings/{meeting_id}/series", json={"series_id": 999}).status_code == 404
        meeting = client.put(f"/meetings/{meeting_id}/series", json={"series_id": series["id"]}).json()
        assert meeting["series_id"] == series["id"]
        assert client.get("/series").json()[1]["meetings"] == 1
        client.post(f"/meetings/{meeting_id}/decisions", json={"kind": "agreed", "text": "Ship on Friday"})
        assert client.delete(f"/series/{series['id']}").status_code == 409
        assert client.delete(f"/series/{other['id']}").status_code == 204
        assert client.delete(f"/series/{other['id']}").status_code == 404
        assert (
            client.put(f"/meetings/{meeting_id}/series", json={"series_id": None}).json()["series_id"] is None
        )


def test_a_decision_is_agreed_changed_and_dropped_across_meetings(deps, caplog):
    caplog.set_level(logging.DEBUG)
    first = add_meeting(deps, FIRST, "2026-11-20T09:00:00+00:00")
    second = add_meeting(deps, SECOND, "2026-12-04T09:00:00+00:00")
    third = add_meeting(deps, "", "2026-12-11T09:00:00+00:00")
    with client_for(deps) as client:
        assert client.get(f"/meetings/{first}/decisions").json() == {
            "series_id": None,
            "found": [],
            "recorded": [],
        }
        refused = client.post(f"/meetings/{first}/decisions", json={"kind": "agreed", "text": "x"})
        assert refused.status_code == 409 and "series" in refused.json()["detail"]
        series = client.post("/series", json={"name": "Customer X"}).json()["id"]
        for meeting_id in (first, second, third):
            client.put(f"/meetings/{meeting_id}/series", json={"series_id": series})

        found = client.get(f"/meetings/{first}/decisions").json()["found"]
        assert [(f["text"], f["suggestion"], f["outcome"]) for f in found] == [
            ("Delivery by 20 December.", None, None),
            ("We keep the weekly meeting.", None, None),
        ]
        for line in found:
            body = {"kind": "agreed", "text": line["text"], "candidate_key": line["key"], "person": "Kari"}
            after = client.post(f"/meetings/{first}/decisions", json=body)
            assert after.status_code == 201
        assert [f["outcome"] for f in after.json()["found"]] == ["recorded", "recorded"]
        assert client.post(f"/meetings/{first}/decisions", json=body).status_code == 409
        assert [v["decided_on"] for v in after.json()["recorded"]] == ["2026-11-20", "2026-11-20"]

        found = client.get(f"/meetings/{second}/decisions").json()["found"]
        delivery, weekly = (f["suggestion"] for f in found)
        log = client.get(f"/series/{series}/decisions").json()
        assert [(d["number"], d["status"], d["title"]) for d in log] == [
            (1, "agreed", "Delivery by 20 December."),
            (2, "agreed", "We keep the weekly meeting."),
        ]
        assert delivery == {"decision_id": log[0]["id"], "kind": "changed"}
        assert weekly == {"decision_id": log[1]["id"], "kind": "same"}
        assert (
            client.post(
                f"/meetings/{second}/decisions", json={"kind": "changed", "text": found[0]["text"]}
            ).status_code
            == 409
        )
        client.post(
            f"/meetings/{second}/decisions",
            json={
                "kind": "changed",
                "text": found[0]["text"],
                "decision_id": log[0]["id"],
                "candidate_key": found[0]["key"],
            },
        )
        after = client.put(
            f"/meetings/{second}/decisions/found", json={"key": found[1]["key"], "outcome": "same"}
        ).json()
        assert [f["outcome"] for f in after["found"]] == ["recorded", "same"]
        assert (
            client.put(
                f"/meetings/{second}/decisions/found", json={"key": found[0]["key"], "outcome": "ignored"}
            ).status_code
            == 409
        )
        again = client.put(
            f"/meetings/{second}/decisions/found", json={"key": found[1]["key"], "outcome": None}
        )
        assert again.json()["found"][1]["outcome"] is None

        dropped = client.post(
            f"/meetings/{third}/decisions",
            json={"kind": "dropped", "text": "The weekly meeting stops.", "decision_id": log[1]["id"]},
        ).json()
        log = client.get(f"/series/{series}/decisions").json()
        assert [d["status"] for d in log] == ["changed", "dropped"]
        assert [(v["kind"], v["decided_on"], v["person"]) for v in log[0]["versions"]] == [
            ("changed", "2026-12-04", None),
            ("agreed", "2026-11-20", "Kari"),
        ]

        version = dropped["recorded"][0]["id"]
        assert client.delete(f"/decisions/versions/{version}").status_code == 204
        assert client.delete(f"/decisions/versions/{version}").status_code == 404
        assert client.get(f"/series/{series}/decisions").json()[1]["status"] == "agreed"
        changed = client.get(f"/meetings/{second}/decisions").json()
        client.delete(f"/decisions/versions/{changed['recorded'][0]['id']}")
        assert client.get(f"/meetings/{second}/decisions").json()["found"][0]["outcome"] is None

        client.delete(f"/meetings/{first}")
        log = client.get(f"/series/{series}/decisions").json()
        assert [v["meeting_id"] for d in log for v in d["versions"]] == [None, None]
    for secret in ("Delivery", "weekly", "Kari", "Customer X"):
        assert secret not in caplog.text


def test_a_decision_of_another_series_is_refused_and_one_without_versions_goes(deps):
    one = add_meeting(deps, "", "2026-11-20T09:00:00+00:00")
    two = add_meeting(deps, "", "2026-11-21T09:00:00+00:00")
    with client_for(deps) as client:
        a = client.post("/series", json={"name": "A"}).json()["id"]
        b = client.post("/series", json={"name": "B"}).json()["id"]
        client.put(f"/meetings/{one}/series", json={"series_id": a})
        client.put(f"/meetings/{two}/series", json={"series_id": b})
        made = client.post(f"/meetings/{one}/decisions", json={"kind": "agreed", "text": "Only in A"}).json()
        decision = made["recorded"][0]["decision_id"]
        refused = client.post(
            f"/meetings/{two}/decisions", json={"kind": "dropped", "text": "x", "decision_id": decision}
        )
        assert refused.status_code == 409
        client.delete(f"/decisions/versions/{made['recorded'][0]['id']}")
        assert client.get(f"/series/{a}/decisions").json() == []
        assert client.delete(f"/series/{a}").status_code == 204
        assert client.get(f"/meetings/{one}").json()["meeting"]["series_id"] is None


def log_with_two_meetings(client, deps):
    first = add_meeting(deps, FIRST, "2026-11-20T09:00:00+00:00")
    second = add_meeting(deps, SECOND, "2026-12-04T09:00:00+00:00")
    series = client.post("/series", json={"name": "Customer X"}).json()["id"]
    for meeting_id in (first, second):
        client.put(f"/meetings/{meeting_id}/series", json={"series_id": series})
    return series, first, second


def test_suggestions_go_by_what_stood_when_the_meeting_was_held(deps):
    with client_for(deps) as client:
        series, first, second = log_with_two_meetings(client, deps)
        later = {"kind": "agreed", "text": "Delivery by 20 December"}
        client.post(f"/meetings/{second}/decisions", json=later)
        assert [f["suggestion"] for f in client.get(f"/meetings/{first}/decisions").json()["found"]] == [
            None,
            None,
        ]


def test_a_version_keeps_its_number_when_its_meeting_moves_to_another_series(deps):
    with client_for(deps) as client:
        series, first, _ = log_with_two_meetings(client, deps)
        client.post(f"/meetings/{first}/decisions", json={"kind": "agreed", "text": "One"})
        client.post(f"/meetings/{first}/decisions", json={"kind": "agreed", "text": "Two"})
        other = client.post("/series", json={"name": "Other"}).json()["id"]
        client.put(f"/meetings/{first}/series", json={"series_id": other})
        recorded = client.get(f"/meetings/{first}/decisions").json()["recorded"]
        assert [(v["number"], v["series_id"]) for v in recorded] == [(1, series), (2, series)]


def test_the_log_is_exported_as_a_page_and_a_file_per_decision(deps, tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    out = tmp_path / "out"
    with client_for(deps) as client:
        client.patch("/settings", json={"export_dir": str(out)})
        series, first, second = log_with_two_meetings(client, deps)
        assert client.post("/series/999/export", json={}).status_code == 404
        one = client.post(
            f"/meetings/{first}/decisions",
            json={"kind": "agreed", "text": "Delivery by <b>20 December</b>", "person": "Kari"},
        ).json()["recorded"][0]
        client.post(f"/meetings/{first}/decisions", json={"kind": "agreed", "text": "# Weekly: stays"})
        client.post(
            f"/meetings/{second}/decisions",
            json={"kind": "changed", "text": "Delivery by 15 January", "decision_id": one["decision_id"]},
        )

        result = client.post(f"/series/{series}/export", json={}).json()
        folder = out.resolve() / "Decision log" / "Customer X"
        assert result == {"folder": str(folder), "page": str(folder / "index.html"), "files": 2}
        page = (folder / "index.html").read_text(encoding="utf-8")
        assert "Decided on 2026-12-04" in page and "Delivery by 15 January" in page
        assert "&lt;b&gt;20 December&lt;/b&gt;" in page and "<b>" not in page
        assert "Kari" not in page and "<script" not in page and "http" not in page.replace("http-equiv", "")
        first_file = folder / "D-001 Delivery by b20 December-b.md"
        assert sorted(p.name for p in folder.iterdir()) == [
            ".decision-log.json",
            first_file.name,
            "D-002 # Weekly - stays.md",
            "index.html",
        ]
        text_one = first_file.read_text(encoding="utf-8")
        front = '---\nid: D-001\ntitle: "Delivery by <b>20 December</b>"\nstatus: changed\n'
        assert text_one.startswith(front)
        assert text_one.index("## 2026-11-20: agreed") < text_one.index("## 2026-12-04: changed")
        assert "Kari" not in text_one
        assert "\n\\# Weekly: stays\n" in (folder / "D-002 # Weekly - stays.md").read_text(encoding="utf-8")

        client.post(f"/series/{series}/export", json={"show_people": True})
        assert "(Kari)" in (folder / "index.html").read_text(encoding="utf-8")
        assert "Decided by: Kari" in first_file.read_text(encoding="utf-8")

        # An edited file is never overwritten, and nothing else is written then either.
        first_file.write_text("mine", encoding="utf-8")
        before = (folder / "index.html").read_bytes()
        refused = client.post(f"/series/{series}/export", json={})
        assert refused.status_code == 409 and str(tmp_path) not in refused.text
        assert first_file.read_text(encoding="utf-8") == "mine"
        assert (folder / "index.html").read_bytes() == before
        first_file.unlink()

        # A decision that left the log takes its unchanged file with it; a stranger's file stays.
        (folder / "notes.txt").write_text("keep", encoding="utf-8")
        versions = client.get(f"/series/{series}/decisions").json()[1]["versions"]
        client.delete(f"/decisions/versions/{versions[0]['id']}")
        assert client.post(f"/series/{series}/export", json={}).json()["files"] == 1
        assert sorted(p.name for p in folder.iterdir()) == [
            ".decision-log.json",
            first_file.name,
            "index.html",
            "notes.txt",
        ]

        # Another series whose name gives the same folder does not take it over.
        client.patch(f"/series/{series}", json={"name": "Customer Y"})
        twin = client.post("/series", json={"name": "Customer X."}).json()["id"]
        assert client.post(f"/series/{twin}/export", json={}).status_code == 409
    logged = caplog.text
    assert "Delivery" not in logged and "Kari" not in logged and "Customer X" not in logged


def test_an_export_cut_short_before_its_manifest_is_picked_up_again(deps, tmp_path):
    out = tmp_path / "out"
    with client_for(deps) as client:
        client.patch("/settings", json={"export_dir": str(out)})
        series, first, _ = log_with_two_meetings(client, deps)
        client.post(f"/meetings/{first}/decisions", json={"kind": "agreed", "text": "One"})
        client.post(f"/series/{series}/export", json={})
        folder = out.resolve() / "Decision log" / "Customer X"
        outside = tmp_path / "outside.md"
        outside.write_text("x", encoding="utf-8")
        odd = {"series": series, "files": {"../../../outside.md": "0" * 64}}
        (folder / ".decision-log.json").write_text(json.dumps(odd), encoding="utf-8")
        assert client.post(f"/series/{series}/export", json={}).status_code == 200
        assert outside.exists()
        manifest = json.loads((folder / ".decision-log.json").read_text(encoding="utf-8"))
        assert "D-001 One.md" in manifest["files"]
