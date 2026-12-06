import time

import pytest
from fastapi.testclient import TestClient

from fakes import make_deps
from meetingnotes import api, store
from test_api import AUTH, TOKEN
from test_code_index import SHOP, SUMMARY, write_tree

CODE_ROUTES = [
    ("GET", "/code/repos"),
    ("POST", "/code/repos"),
    ("GET", "/code/repos/1"),
    ("DELETE", "/code/repos/1"),
    ("POST", "/code/repos/1/index"),
    ("GET", "/meetings/1/code-matches"),
    ("POST", "/meetings/1/code-matches"),
]


def client_for(deps):
    return TestClient(api.create_app(deps, TOKEN, run_jobs=False), headers=AUTH)


@pytest.fixture
def deps(tmp_path, monkeypatch):
    # Beside the repos, not around them: a repo inside the data folder is refused.
    return make_deps(tmp_path / "data", monkeypatch)


@pytest.fixture
def shop(tmp_path):
    return write_tree(tmp_path / "shop", SHOP)


def wait_until_indexed(client, repo_id, seconds=10.0):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        body = client.get(f"/code/repos/{repo_id}").json()
        if body["index_state"] != "indexing":
            return body
        time.sleep(0.05)
    raise AssertionError(f"repo {repo_id} was not indexed")


def summarized_meeting(deps, space="work"):
    conn = deps.connect()
    try:
        meeting = store.create_notes_meeting(conn, title="Planning", space=space, engine="ollama")
        store.add_summary(
            conn, meeting.id, engine="ollama", model="m", template_id=None, body_markdown=SUMMARY
        )
        return meeting.id
    finally:
        conn.close()


@pytest.mark.parametrize("method, path", CODE_ROUTES)
def test_code_routes_need_the_token(deps, method, path):
    with client_for(deps) as client:
        assert TestClient(client.app).request(method, path).status_code == 401


def test_link_index_list_and_remove_a_repo(deps, shop):
    with client_for(deps) as client:
        created = client.post("/code/repos", json={"path": str(shop), "space": "work"})
        assert created.status_code == 201
        repo = created.json()
        assert (repo["name"], repo["space"]) == ("shop", "work")
        assert repo["index_state"] in ("indexing", "ready")
        ready = wait_until_indexed(client, repo["id"])
        assert (ready["index_state"], ready["file_count"], ready["index_error"]) == ("ready", 6, None)
        assert ready["symbol_count"] > 5 and ready["last_indexed_at"]
        assert ready["index_progress"] is None

        assert [r["id"] for r in client.get("/code/repos").json()] == [repo["id"]]
        assert client.get("/code/repos", params={"space": "personal"}).json() == []

        again = client.post(f"/code/repos/{repo['id']}/index")
        assert again.status_code == 202
        assert wait_until_indexed(client, repo["id"])["index_state"] == "ready"

        assert client.delete(f"/code/repos/{repo['id']}").status_code == 204
        assert client.get(f"/code/repos/{repo['id']}").status_code == 404
        assert client.delete(f"/code/repos/{repo['id']}").status_code == 404
        assert client.post(f"/code/repos/{repo['id']}/index").status_code == 404
    assert shop.is_dir()


def test_link_without_indexing(deps, shop):
    with client_for(deps) as client:
        body = {"path": str(shop), "space": "personal", "index": False}
        repo = client.post("/code/repos", json=body).json()
        assert repo["index_state"] == "new" and repo["file_count"] == 0


@pytest.mark.parametrize("path", ["relative/repo", "\\\\server\\share\\repo", "//server/share/repo", ""])
def test_relative_and_network_paths_are_refused(deps, path):
    with client_for(deps) as client:
        response = client.post("/code/repos", json={"path": path, "space": "work"})
        assert response.status_code == 422
        assert path not in str(response.json()) or not path


def test_a_missing_or_linked_folder_is_409(deps, shop, tmp_path):
    with client_for(deps) as client:
        missing = client.post("/code/repos", json={"path": str(tmp_path / "nope"), "space": "work"})
        assert missing.status_code == 409 and "does not exist" in missing.json()["detail"]
        client.post("/code/repos", json={"path": str(shop), "space": "work", "index": False})
        twice = client.post("/code/repos", json={"path": str(shop), "space": "personal"})
        assert twice.status_code == 409 and "linked already" in twice.json()["detail"]
        bad_space = client.post("/code/repos", json={"path": str(shop), "space": "home"})
        assert bad_space.status_code == 409 and "space does not exist" in bad_space.json()["detail"]
        for folder in (deps.data_dir, tmp_path, deps.data_dir / "audio"):
            folder.mkdir(parents=True, exist_ok=True)
            app_folder = client.post("/code/repos", json={"path": str(folder), "space": "work"})
            assert app_folder.status_code == 409
            assert "data, export or Logseq folder" in app_folder.json()["detail"]


def test_meeting_code_matches_are_stored_and_found_again(deps, shop):
    meeting_id = summarized_meeting(deps)
    with client_for(deps) as client:
        empty = client.get(f"/meetings/{meeting_id}/code-matches").json()
        assert (empty["repo_count"], empty["computed"], empty["topics"]) == (0, False, [])

        repo = client.post("/code/repos", json={"path": str(shop), "space": "work"}).json()
        wait_until_indexed(client, repo["id"])
        found = client.post(f"/meetings/{meeting_id}/code-matches")
        assert found.status_code == 200
        body = found.json()
        assert (body["computed"], body["stale"], body["space"]) == (True, False, "work")
        assert body["repo_count"] == 1
        assert body["threshold"] == pytest.approx(0.6)
        retry = next(t for t in body["topics"] if t["text"] == "Fix retry of failed jobs")
        assert retry["kind"] == "action"
        assert retry["matches"][0] | {"score": None} == {
            "repo_id": repo["id"], "repo_name": "shop", "path": "src/jobs/runner.rs",
            "symbol": "retry_failed_jobs", "kind": "function", "line": 1, "score": None,
        }
        assert all(t["matches"] for t in body["topics"])
        assert body["topic_count"] > len(body["topics"])
        assert client.get(f"/meetings/{meeting_id}/code-matches").json() == body

        # Moving the meeting to the other space hides the work matches at once.
        client.patch(f"/meetings/{meeting_id}", json={"space": "personal"})
        moved = client.get(f"/meetings/{meeting_id}/code-matches").json()
        assert (moved["topics"], moved["stale"], moved["repo_count"]) == ([], True, 0)

        assert client.get("/meetings/999/code-matches").status_code == 404
        assert client.post("/meetings/999/code-matches").status_code == 404


def test_revision_moves_when_a_repo_is_indexed(deps, shop):
    with client_for(deps) as client:
        before = client.get("/events/state").json()["revision"]
        repo = client.post("/code/repos", json={"path": str(shop), "space": "work"}).json()
        wait_until_indexed(client, repo["id"])
        assert client.get("/events/state").json()["revision"] > before
