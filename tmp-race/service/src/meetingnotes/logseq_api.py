"""Exports a meeting to a Logseq database graph through Logseq's local HTTP API server.

Only an address on this PC is used. The token comes from the credential store and is never logged,
printed or put in an error. Every error sentence is our own: Logseq's answers are never passed on.
Nothing is written unless the graph open in Logseq is the one the person chose."""
import json
import logging
import re
import sqlite3
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from urllib.parse import urlsplit

import httpx

from meetingnotes import exporter, secrets, store
from meetingnotes.config import Settings
from meetingnotes.core import export
from meetingnotes.core import logseq_blocks as lb

log = logging.getLogger(__name__)

TOKEN_NAME = "logseq_api_token"
DB_PREFIX = "logseq_db_"
LOOPBACK_HOSTS = ("127.0.0.1", "localhost", "::1")
TIMEOUT = httpx.Timeout(30.0, connect=3.0)
MAX_RESPONSE_BYTES = 16 * 2**20
MAX_NAME_TRIES = 50
MAX_GRAPH_NAME_CHARS = 200
MAX_SHAPE_KEYS = 30
MAX_KEY_CHARS = 40
# Printable ASCII without spaces: anything else cannot be sent in a header anyway.
_TOKEN = re.compile(r"[\x21-\x7e]{1,1024}")
_UUID = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")

SET_TOKEN_HINT = (
    "Store the token from Logseq's API server settings in Settings, Export, or with"
    " `meetingnotes logseq set-token`."
)
SET_GRAPH_HINT = "Choose the graph in Settings, Export, or with `meetingnotes logseq set-graph NAME`."


class LogseqError(Exception):
    """The message is safe to show: it holds no token, no meeting text and nothing Logseq sent."""


class LogseqConfigError(LogseqError):
    pass


class GraphGuardError(LogseqError):
    pass


class LogseqStatusError(LogseqError):
    def __init__(self, status: int):
        super().__init__(f"Logseq answered with HTTP {status}.")
        self.status = status


# Address and token


def check_address(url: str) -> str:
    """The API endpoint for a base address on this PC (http, host 127.0.0.1, localhost or [::1])."""
    text = url.strip()
    refused = LogseqConfigError(
        "The Logseq address must be http:// on this PC, such as http://127.0.0.1:12315."
        " Fix logseq_api_url in the settings file."
    )
    if not text or any(c.isspace() or ord(c) < 32 or c == "\\" for c in text):
        raise refused
    try:
        parts = urlsplit(text)
        port = parts.port
    except ValueError:
        raise refused from None
    if parts.scheme != "http" or "@" in parts.netloc or parts.query or parts.fragment:
        raise refused
    if parts.path not in ("", "/"):
        raise refused
    host = parts.hostname or ""
    if host not in LOOPBACK_HOSTS:
        raise refused
    if host == "::1" and not parts.netloc.startswith("[::1]"):
        raise refused
    if port is not None and not 1 <= port <= 65535:
        raise refused
    shown = "[::1]" if host == "::1" else host
    return f"http://{shown}:{80 if port is None else port}/api"


def check_token(value: str) -> str:
    token = value.strip()
    if not _TOKEN.fullmatch(token):
        # Never echo the value: it may be a secret pasted in the wrong place.
        raise ValueError(
            "That does not look like a Logseq API token. Copy it from Logseq's API server settings."
        )
    return token


def save_token(value: str) -> None:
    token = check_token(value)
    try:
        secrets.set_secret(TOKEN_NAME, token)
    except Exception as exc:
        raise _store_error("stored in", exc) from None
    log.info("Logseq token saved")


def clear_token() -> None:
    try:
        secrets.delete_secret(TOKEN_NAME)
    except Exception as exc:
        raise _store_error("removed from", exc) from None
    log.info("Logseq token removed")


def read_token() -> str | None:
    try:
        return secrets.get_secret(TOKEN_NAME)
    except Exception as exc:
        raise _store_error("read from", exc) from None


def _store_error(what: str, exc: Exception) -> LogseqConfigError:
    # The class name only: a credential store's message could hold the value.
    if isinstance(exc, secrets.StoreUnavailableError):
        return LogseqConfigError(str(exc))
    name = type(exc).__name__
    log.warning("Logseq token not %s the credential store: %s", what, name)
    return LogseqConfigError(f"The Logseq token could not be {what} the credential store ({name}).")


def check_graph_name(value: str) -> str:
    name = value.strip().removeprefix(DB_PREFIX)
    if not name or len(name) > MAX_GRAPH_NAME_CHARS or any(_hidden(c) for c in name):
        raise ValueError(f"The graph name must have 1 to {MAX_GRAPH_NAME_CHARS} characters, on one line.")
    return name


def shown(text: str, limit: int = MAX_GRAPH_NAME_CHARS) -> str:
    """Text from Logseq made safe to print: no control or format characters (such as bidi
    overrides), and cut to limit."""
    clean = "".join(c for c in text if not _hidden(c))
    return clean if len(clean) <= limit else clean[: limit - 3] + "..."


def _hidden(c: str) -> bool:
    return unicodedata.category(c).startswith("C")


# The client


def _http_client(url: str, transport: httpx.BaseTransport | None) -> httpx.Client:
    # No proxy from the environment: the token must go straight to Logseq on this PC.
    return httpx.Client(transport=transport, timeout=TIMEOUT, follow_redirects=False, trust_env=False)


class LogseqClient:
    def __init__(self, base_url: str, token: str | None, transport: httpx.BaseTransport | None = None):
        self.url = check_address(base_url)
        self._token = token
        self._client = _http_client(self.url, transport)

    def __repr__(self) -> str:
        return f"LogseqClient({self.url!r})"

    def __enter__(self) -> "LogseqClient":
        return self

    def __exit__(self, *exc: object) -> None:
        self._client.close()

    def call(self, method: str, *args: object) -> object:
        """The method's result as JSON; None for an empty answer."""
        headers = {"Accept-Encoding": "identity"}
        if self._token:
            headers["Authorization"] = f"Bearer {self._token}"
        try:
            request = self._client.build_request(
                "POST", self.url, json={"method": method, "args": list(args)}, headers=headers
            )
            response = self._client.send(request, stream=True)
        except httpx.ConnectError:
            raise LogseqError(
                "Logseq did not answer. Start Logseq and turn on its API server (Settings, Features,"
                " HTTP APIs server), then try again."
            ) from None
        except httpx.TimeoutException:
            raise LogseqError("Logseq did not answer in time. Try again when Logseq is not busy.") from None
        except httpx.HTTPError as exc:
            raise LogseqError(f"The request to Logseq failed ({type(exc).__name__}).") from None
        except (ValueError, UnicodeError):
            raise LogseqConfigError(f"The stored Logseq token cannot be sent. {SET_TOKEN_HINT}") from None
        try:
            log.debug("Logseq %s: HTTP %d", method, response.status_code)
            if response.status_code in (401, 403):
                hint = SET_TOKEN_HINT if self._token else f"No token is stored. {SET_TOKEN_HINT}"
                raise LogseqConfigError(f"Logseq refused the request. {hint}")
            if 300 <= response.status_code < 400:
                raise LogseqError("Logseq answered with a redirect, which is not followed.")
            if response.status_code != 200:
                raise LogseqStatusError(response.status_code)
            body = _read(response)
        finally:
            response.close()
        if not body.strip():
            return None
        try:
            data = json.loads(body)
        except ValueError:
            raise LogseqError("Logseq sent an answer that could not be read.") from None
        if isinstance(data, dict) and "error" in data and "uuid" not in data:
            raise LogseqError(f"Logseq could not run {method}.")
        return data


def _read(response: httpx.Response) -> bytes:
    chunks, size = [], 0
    try:
        for chunk in response.iter_bytes():
            size += len(chunk)
            if size > MAX_RESPONSE_BYTES:
                raise LogseqError("Logseq sent an answer that is too large; it was not read.")
            chunks.append(chunk)
    except httpx.HTTPError as exc:
        raise LogseqError(f"The answer from Logseq could not be read ({type(exc).__name__}).") from None
    return b"".join(chunks)


def open_client(settings: Settings, *, need_token: bool = True) -> LogseqClient:
    check_address(settings.logseq_api_url)
    token = read_token()
    if need_token and not token:
        raise LogseqConfigError(f"No Logseq token is stored. {SET_TOKEN_HINT}")
    return LogseqClient(settings.logseq_api_url, token)


# The graph guard


@dataclass(frozen=True)
class GraphInfo:
    # Without the database prefix, as Logseq sent it: compare this, print shown(name).
    name: str | None
    # Whether the answer showed the database prefix (in name or url); None when it cannot tell.
    is_db: bool | None
    # The answer's top-level key names, made safe to print; never its values.
    keys: tuple[str, ...]


def current_graph(client: LogseqClient) -> GraphInfo:
    """What Logseq says about the open graph. LogseqError when the answer cannot be read."""
    data = client.call("logseq.App.getCurrentGraph")
    if data is None:
        return GraphInfo(None, None, ())
    if not isinstance(data, dict):
        raise LogseqError("Logseq sent an answer about the open graph that could not be read.")
    keys = tuple(shown(str(k), MAX_KEY_CHARS) for k in list(data)[:MAX_SHAPE_KEYS])
    name, url = data.get("name"), data.get("url")
    if name is not None and not isinstance(name, str):
        raise LogseqError("Logseq sent an answer about the open graph that could not be read.")
    is_db = None
    if isinstance(name, str) or isinstance(url, str):
        in_name = isinstance(name, str) and name.startswith(DB_PREFIX)
        is_db = in_name or (isinstance(url, str) and DB_PREFIX in url)
    return GraphInfo(name.removeprefix(DB_PREFIX) if name is not None else None, is_db, keys)


def open_graph(client: LogseqClient) -> str | None:
    """The open graph's name without the database prefix; None when Logseq does not say."""
    return current_graph(client).name


def chosen_graph(settings: Settings) -> str:
    if not settings.logseq_db_graph.strip():
        raise LogseqConfigError(f"No Logseq graph is chosen. {SET_GRAPH_HINT}")
    try:
        return check_graph_name(settings.logseq_db_graph)
    except ValueError:
        raise LogseqConfigError(
            f"The chosen graph name in the settings file is not valid. {SET_GRAPH_HINT}"
        ) from None


def guard(client: LogseqClient, chosen: str) -> GraphInfo:
    """The open graph; GraphGuardError unless it is the chosen one (exact, case-sensitive)."""
    try:
        info = current_graph(client)
    except LogseqConfigError:
        raise
    except LogseqError as exc:
        raise GraphGuardError(f'{exc} Nothing was written to the graph "{chosen}".') from None
    if info.name is None:
        raise GraphGuardError(
            f'Logseq did not say which graph is open, so nothing was written. Open the graph "{chosen}"'
            " in Logseq and try again."
        )
    if info.name != chosen:
        log.warning("Logseq export stopped: another graph is open")
        raise GraphGuardError(
            f'The graph "{shown(info.name)}" is open in Logseq, but the chosen graph is "{chosen}". Nothing'
            f' was written. Open "{chosen}" in Logseq, or choose another graph in Settings, Export, or with'
            " `meetingnotes logseq set-graph NAME`."
        )
    return info


# Exporting


@dataclass(frozen=True)
class _Survey:
    page_uuid: str | None
    page_name: str
    root_uuid: str | None
    # The root block's direct children (removed with their own children), and all its blocks.
    old_children: tuple[str, ...]
    old_count: int


@dataclass(frozen=True)
class DbResult:
    plan: lb.Plan
    graph: str
    # The graph open after the writes, when it was not the chosen one (None: Logseq did not say).
    graph_after: str | None = None
    graph_changed: bool = False
    # Whether that day's journal links the page: "added", "there" or "failed".
    journal: str = "there"

    def warning(self) -> str | None:
        if not self.graph_changed:
            if self.journal == "failed":
                return "The page was written, but the link on that day's journal could not be added."
            return None
        after = f'"{shown(self.graph_after)}"' if self.graph_after else "another graph or none"
        return (
            f'The open graph in Logseq changed during the export: it is now {after}, not "{self.graph}".'
            " The page may have been written to the wrong graph. Check both graphs in Logseq."
        )


@dataclass(frozen=True)
class DryRun:
    plan: lb.Plan
    graph: GraphInfo


def plan_export(
    conn: sqlite3.Connection,
    meeting_id: int,
    client: LogseqClient,
    graph: str,
    parts: Iterable[str] | None = None,
    content: str = "all",
) -> DryRun:
    """What an export would do, with read-only calls only."""
    meeting, parts = export.for_logseq(exporter.load_finished(conn, meeting_id), parts, content)
    blocks = lb.page_blocks(meeting, parts)
    info = guard(client, graph)
    survey = _survey(client, store.get_logseq_page(conn, meeting_id, graph), lb.page_title(meeting))
    return DryRun(_plan(survey, blocks), info)


def export_to_graph(
    conn: sqlite3.Connection,
    meeting_id: int,
    client: LogseqClient,
    graph: str,
    parts: Iterable[str] | None = None,
    content: str = "all",
) -> DbResult:
    meeting, parts = export.for_logseq(exporter.load_finished(conn, meeting_id), parts, content)
    blocks = lb.page_blocks(meeting, parts)
    guard(client, graph)
    survey = _survey(client, store.get_logseq_page(conn, meeting_id, graph), lb.page_title(meeting))
    plan = _plan(survey, blocks)
    # Again just before the first write: the reads above can take a moment.
    guard(client, graph)

    page_uuid = survey.page_uuid
    if page_uuid is None:
        created = client.call(
            "logseq.Editor.createPage", survey.page_name, {}, {"redirect": False, "createFirstBlock": False}
        )
        page_uuid = _uuid_of(created)
        if page_uuid is None:
            raise LogseqError("Logseq did not create the page.")
        # Kept at once, so a failure below finds this page next time instead of making a "(2)".
        store.save_logseq_page(conn, meeting_id, graph, page_uuid, survey.page_name, None)
    root_uuid = survey.root_uuid
    if root_uuid is None:
        root_uuid = _uuid_of(client.call("logseq.Editor.appendBlockInPage", page_uuid, lb.ROOT_CONTENT))
        if root_uuid is None:
            raise LogseqError("Logseq did not add the app's block to the page.")
        store.save_logseq_page(conn, meeting_id, graph, page_uuid, survey.page_name, root_uuid)
    # New blocks first, old ones only once Logseq confirms the new ones: a failure leaves both.
    if blocks:
        try:
            inserted = client.call(
                "logseq.Editor.insertBatchBlock", root_uuid, lb.to_batch(blocks), {"sibling": False}
            )
        except LogseqStatusError as exc:
            if exc.status != 500:
                raise
            # One block Logseq refuses fails the whole batch.
            raise LogseqError(
                "Logseq rejected the meeting's content (HTTP 500), so nothing was replaced: the old blocks"
                " are kept."
            ) from None
        if not _confirms(inserted, blocks):
            raise LogseqError(
                "Logseq did not confirm the new blocks, so the old ones were kept. Check the page in"
                " Logseq; the next export replaces both."
            )
    for uuid in survey.old_children:
        client.call("logseq.Editor.removeBlock", uuid)
    store.save_logseq_page(conn, meeting_id, graph, page_uuid, survey.page_name, root_uuid)
    journal = _link_from_journal(client, meeting.started_at.date(), page_uuid, survey.page_name)

    after: str | None
    try:
        after = open_graph(client)
    except LogseqError:
        after = None
    changed = after != graph
    log.info(
        "meeting %d exported to a Logseq database graph (%s, %d blocks, journal link %s%s)",
        meeting_id, plan.action, plan.blocks, journal, ", graph changed during the export" if changed else "",
    )
    return DbResult(plan, graph, after if changed else None, changed, journal)


def _link_from_journal(client: LogseqClient, day: date, page_uuid: str, page_name: str) -> str:
    """One link line to the page on the day's journal, unless the journal links it already. The page
    is written by now, so a failure here is reported and does not fail the export."""
    link = f"[[{page_name}]]"
    try:
        # Answers with the existing journal when the day has one.
        journal = _uuid_of(client.call("logseq.Editor.createJournalPage", day.isoformat()))
        if journal is None:
            return "failed"
        tree = client.call("logseq.Editor.getPageBlocksTree", journal)
        # Logseq may keep a link as the page's id instead of its name.
        if _mentions(tree, (link.casefold(), page_uuid.casefold())):
            return "there"
        if _uuid_of(client.call("logseq.Editor.appendBlockInPage", journal, link)) is None:
            return "failed"
    except LogseqError:
        log.warning("Logseq export: the journal link was not added")
        return "failed"
    return "added"


def _mentions(value: object, needles: tuple[str, ...]) -> bool:
    if isinstance(value, str):
        return any(n in value.casefold() for n in needles)
    if isinstance(value, dict):
        return any(_mentions(v, needles) for v in value.values())
    if isinstance(value, list):
        return any(_mentions(v, needles) for v in value)
    return False


def _plan(survey: _Survey, blocks: tuple[lb.Block, ...]) -> lb.Plan:
    return lb.make_plan(
        survey.page_name,
        blocks,
        page_exists=survey.page_uuid is not None,
        root_children=survey.old_count if survey.root_uuid is not None else None,
    )


def _confirms(inserted: object, blocks: tuple[lb.Block, ...]) -> bool:
    """The insert answered with the new blocks: as many as the top level sent, or as all of them."""
    if not isinstance(inserted, list) or not inserted:
        return False
    if len(inserted) not in (len(blocks), lb.count_blocks(blocks)):
        return False
    try:
        return all(_uuid_of(b) is not None for b in inserted)
    except LogseqError:
        return False


def _stored_page(client: LogseqClient, record) -> str | None:
    """The stored page's uuid when Logseq still has it, found by uuid or else by its stored name; a
    page with another uuid is not ours."""
    for ident in (record.page_uuid, record.page_name):
        if _uuid_of(client.call("logseq.Editor.getPage", ident)) == record.page_uuid:
            return record.page_uuid
    return None


def _survey(client: LogseqClient, record, wanted: str) -> _Survey:
    if record is not None:
        page_uuid = _stored_page(client, record)
        if page_uuid is not None:
            tree = client.call("logseq.Editor.getPageBlocksTree", page_uuid)
            if tree is not None and not isinstance(tree, list):
                raise LogseqError("Logseq sent the page's blocks in a form that could not be read.")
            root = _find(tree or [], record.root_uuid) if record.root_uuid else None
            if root is None:
                return _Survey(page_uuid, record.page_name, None, (), 0)
            children = _children(root)
            uuids = tuple(u for c in children if (u := _uuid_of(c)) is not None)
            if len(uuids) != len(children):
                raise LogseqError("Logseq sent the page's blocks in a form that could not be read.")
            return _Survey(page_uuid, record.page_name, record.root_uuid, uuids, _count(children))
    return _Survey(None, _free_name(client, wanted), None, (), 0)


def _free_name(client: LogseqClient, wanted: str) -> str:
    """The first of name, name (2), ... that no page has: a page the app did not make is never used."""
    for n, name in enumerate(export.candidate_stems(wanted)):
        if n >= MAX_NAME_TRIES:
            break
        if _uuid_of(client.call("logseq.Editor.getPage", name)) is None:
            return name
    raise LogseqError("No free page name was left for the meeting in the graph.")


def _uuid_of(value: object) -> str | None:
    """A block's or page's uuid. Children may come as ["uuid", "..."] pairs."""
    if value is None:
        return None
    uuid = value.get("uuid") if isinstance(value, dict) else None
    if isinstance(value, list) and len(value) == 2 and value[0] == "uuid":
        uuid = value[1]
    if not isinstance(uuid, str) or not _UUID.fullmatch(uuid):
        raise LogseqError("Logseq sent a page or block without a usable id.")
    return uuid


def _children(block: dict) -> list:
    children = block.get("children") or []
    if not isinstance(children, list):
        raise LogseqError("Logseq sent the page's blocks in a form that could not be read.")
    return children


def _find(blocks: list, uuid: str) -> dict | None:
    for block in blocks:
        if not isinstance(block, dict):
            continue
        if block.get("uuid") == uuid:
            return block
        found = _find(_children(block), uuid)
        if found is not None:
            return found
    return None


def _count(blocks: list) -> int:
    return sum(1 + (_count(_children(b)) if isinstance(b, dict) else 0) for b in blocks)


# Status


@dataclass(frozen=True)
class Status:
    token_stored: bool | None
    token_problem: str | None
    address: str
    chosen_graph: str
    chosen_problem: str | None
    address_problem: str | None = None
    answers: bool = False
    answer_problem: str | None = None
    graph: GraphInfo | None = None

    @property
    def open_graph(self) -> str | None:
        return self.graph.name if self.graph else None

    @property
    def ready(self) -> bool:
        matches = bool(self.chosen_graph) and self.open_graph == self.chosen_graph
        return bool(self.token_stored and self.answers and matches)


def status(settings: Settings, transport: httpx.BaseTransport | None = None) -> Status:
    """Read-only: whether a token is stored, whether Logseq answers, and which graph is open."""
    try:
        token = read_token()
        stored, token_problem = token is not None, None
    except LogseqError as exc:
        token, stored, token_problem = None, None, str(exc)
    chosen, chosen_problem = "", None
    if settings.logseq_db_graph.strip():
        try:
            chosen = chosen_graph(settings)
        except LogseqConfigError as exc:
            chosen_problem = str(exc)
    known = dict(
        token_stored=stored, token_problem=token_problem, chosen_graph=chosen, chosen_problem=chosen_problem
    )
    try:
        client = LogseqClient(settings.logseq_api_url, token, transport)
    except LogseqError as exc:
        return Status(address=shown(settings.logseq_api_url), address_problem=str(exc), **known)
    with client:
        try:
            info = current_graph(client)
        except LogseqError as exc:
            # A refusal is still an answer: the server runs, the token is missing or wrong.
            answers = isinstance(exc, LogseqConfigError)
            return Status(address=client.url, answers=answers, answer_problem=str(exc), **known)
    return Status(address=client.url, answers=True, graph=info, **known)
