import base64
import logging

import pytest

from fakes import make_deps
from meetingnotes import store
from meetingnotes.core import pictures
from test_api import add_meeting, client_for

PNG = b"\x89PNG\r\n\x1a\n" + b"PICTURE-BYTES" * 4
JPEG = b"\xff\xd8\xff\xe0" + b"jpeg-bytes"
GIF = b"GIF89a" + b"gif-bytes"
WEBP = b"RIFF\x10\x00\x00\x00WEBPVP8 "


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def post(client, meeting_id: int, data: bytes):
    return client.post(f"/meetings/{meeting_id}/pictures", json={"data_base64": b64(data)})


@pytest.fixture
def deps(tmp_path, monkeypatch):
    return make_deps(tmp_path, monkeypatch)


def test_the_type_is_read_from_the_file_itself():
    assert pictures.kind_of(PNG) == "image/png"
    assert pictures.kind_of(JPEG) == "image/jpeg"
    assert pictures.kind_of(GIF) == "image/gif"
    assert pictures.kind_of(WEBP) == "image/webp"
    for other in (b"", b"<svg/>", b"%PDF-1.7", b"RIFF\x10\x00\x00\x00WAVEfmt "):
        assert pictures.kind_of(other) is None


def test_decode_refuses_what_is_not_a_picture_sized_base64():
    assert pictures.decode(b64(PNG)) == PNG
    for bad in ("not base64!", "", b64(b"x" * (pictures.MAX_BYTES + 1))):
        with pytest.raises(ValueError):
            pictures.decode(bad)


def test_pictures_are_added_listed_read_and_deleted(deps):
    meeting_id = add_meeting(deps)
    with client_for(deps) as client:
        assert client.get(f"/meetings/{meeting_id}/pictures").json() == []
        first = post(client, meeting_id, PNG)
        assert first.status_code == 201
        assert (first.json()["mime"], first.json()["size_bytes"]) == ("image/png", len(PNG))
        second = post(client, meeting_id, JPEG).json()

        listed = client.get(f"/meetings/{meeting_id}/pictures").json()
        assert [p["id"] for p in listed] == [first.json()["id"], second["id"]]
        assert all("data_base64" not in p for p in listed)

        one = client.get(f"/meetings/{meeting_id}/pictures/{second['id']}").json()
        assert one == {"id": second["id"], "mime": "image/jpeg", "data_base64": b64(JPEG)}

        assert client.delete(f"/meetings/{meeting_id}/pictures/{second['id']}").status_code == 204
        assert client.delete(f"/meetings/{meeting_id}/pictures/{second['id']}").status_code == 404
        assert client.get(f"/meetings/{meeting_id}/pictures/{second['id']}").status_code == 404
        assert len(client.get(f"/meetings/{meeting_id}/pictures").json()) == 1


def test_what_is_not_a_picture_is_refused(deps):
    meeting_id = add_meeting(deps)
    with client_for(deps) as client:
        for body in (
            {"data_base64": b64(b"<svg/>")},
            {"data_base64": "not base64!"},
            {"data_base64": ""},
            {},
            {"data_base64": b64(PNG), "mime": "image/png"},
        ):
            assert client.post(f"/meetings/{meeting_id}/pictures", json=body).status_code == 422
        assert client.post("/meetings/999/pictures", json={"data_base64": b64(PNG)}).status_code == 404
        assert client.get(f"/meetings/{meeting_id}/pictures").json() == []


def test_a_meeting_holds_only_so_many_pictures(deps, monkeypatch):
    monkeypatch.setattr(pictures, "MAX_PER_MEETING", 2)
    meeting_id = add_meeting(deps)
    with client_for(deps) as client:
        for _ in range(2):
            assert post(client, meeting_id, PNG).status_code == 201
        assert post(client, meeting_id, PNG).status_code == 409


def test_a_picture_belongs_to_its_meeting_and_goes_with_it(deps):
    mine, other = add_meeting(deps), add_meeting(deps)
    with client_for(deps) as client:
        picture = post(client, mine, PNG).json()
        assert client.get(f"/meetings/{other}/pictures/{picture['id']}").status_code == 404
        assert client.delete(f"/meetings/{other}/pictures/{picture['id']}").status_code == 404
    conn = deps.connect()
    try:
        before = store.revision(conn)
        store.add_note_picture(conn, mine, "image/png", PNG)
        assert store.revision(conn) > before
        store.delete_meeting(conn, mine)
        assert conn.execute("SELECT COUNT(*) FROM note_pictures").fetchone()[0] == 0
    finally:
        conn.close()


def test_the_log_never_holds_the_picture(deps, caplog):
    meeting_id = add_meeting(deps)
    with caplog.at_level(logging.DEBUG), client_for(deps) as client:
        post(client, meeting_id, PNG)
        client.post(f"/meetings/{meeting_id}/pictures", json={"data_base64": b64(b"SECRET-NOT-A-PICTURE")})
    assert "PICTURE-BYTES" not in caplog.text and b64(PNG)[:24] not in caplog.text
    assert "SECRET-NOT-A-PICTURE" not in caplog.text and b64(b"SECRET-NOT-A-PICTURE") not in caplog.text
