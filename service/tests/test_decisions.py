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
