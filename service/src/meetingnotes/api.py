"""Local HTTP API for the desktop interface. Loopback only, every request needs the bearer token."""
import hmac
import json
import logging
import os
import secrets
import socket
import sqlite3
import sys
from collections.abc import Callable, Iterable
from contextlib import asynccontextmanager
from dataclasses import asdict, dataclass
from typing import IO, Literal, Protocol

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from starlette.types import ASGIApp, Receive, Scope, Send

from meetingnotes import jobqueue, store
from meetingnotes.app import AudioUnavailableError, Deps, RecordingBusyError, RecordingSession
from meetingnotes.core.merge import format_transcript
from meetingnotes.engines import ENGINE_NAMES
from meetingnotes.recorder import RecorderStateError
from meetingnotes.worker_process import WorkerProcess

log = logging.getLogger(__name__)

TOKEN_ENV = "MEETINGNOTES_TOKEN"
LOOPBACK = "127.0.0.1"
MIN_TOKEN_CHARS = 16
MAX_NOTE_CHARS = 1_000_000

SpaceName = Literal["work", "personal"]
EngineName = Literal[ENGINE_NAMES]  # type: ignore[valid-type]

# FastAPI's built-in OpenTelemetry hooks: off, so nothing about requests is recorded or exported.
_NO_TELEMETRY = {
    "tracing": False,
    "metrics": False,
    "logs": False,
    "operation_spans": False,
    "auto_configure": False,
}


class BearerAuth:
    """Checks the token before routing, so unknown paths answer 401 too and reveal nothing."""

    def __init__(self, app: ASGIApp, token: str) -> None:
        self.app = app
        self._expected = f"Bearer {token}".encode()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] in ("http", "websocket"):
            given = b""
            for name, value in scope["headers"]:
                if name == b"authorization":
                    given = value
            if not hmac.compare_digest(given, self._expected):
                if scope["type"] == "websocket":
                    await send({"type": "websocket.close", "code": 1008})
                    return
                response = JSONResponse(
                    {"detail": "unauthorized"}, status_code=401, headers={"WWW-Authenticate": "Bearer"}
                )
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


class StartRecording(BaseModel):
    title: str | None = Field(default=None, max_length=300)
    space: SpaceName | None = None
    engine: EngineName | None = None


class NoteBody(BaseModel):
    body_markdown: str = Field(max_length=MAX_NOTE_CHARS)


class Worker(Protocol):
    def start(self) -> None: ...

    def stop(self) -> None: ...

    def is_alive(self) -> bool: ...


@dataclass
class _State:
    conn: sqlite3.Connection | None = None
    session: RecordingSession | None = None
    worker: Worker | None = None


def create_app(
    deps: Deps,
    token: str,
    *,
    allowed_origins: Iterable[str] = (),
    run_jobs: bool = True,
    worker: Worker | None = None,
) -> FastAPI:
    """run_jobs starts the job worker as a child process; tests pass their own worker or run_jobs=False."""
    if len(token) < MIN_TOKEN_CHARS:
        raise ValueError(f"token must be at least {MIN_TOKEN_CHARS} characters")
    origins = list(allowed_origins)
    if "*" in origins:
        raise ValueError("a wildcard origin is not allowed")
    state = _State()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # Handlers are async and never await, so they run one at a time on the loop thread and can
        # share this connection.
        state.conn = deps.connect()
        if worker is not None or run_jobs:
            state.worker = worker or WorkerProcess(deps.data_dir, drop_env=(TOKEN_ENV,))
            state.worker.start()
        try:
            yield
        finally:
            if state.session is not None:
                try:
                    meeting, _ = state.session.stop()
                    log.info("meeting %d stopped at shutdown and queued", meeting.id)
                except Exception as exc:
                    log.error("recording not stopped at shutdown: %s", type(exc).__name__)
                state.session = None
            if state.worker is not None:
                state.worker.stop()
            state.conn.close()

    app = FastAPI(
        title="meetingnotes",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
        telemetry=_NO_TELEMETRY,
    )
    app.add_middleware(BearerAuth, token=token)
    if origins:
        # Added last, so it is outermost: preflight requests carry no token.
        app.add_middleware(
            CORSMiddleware,
            allow_origins=origins,
            allow_methods=["GET", "POST", "PUT"],
            allow_headers=["Authorization", "Content-Type"],
        )

    def meeting_or_404(meeting_id: int):
        try:
            return store.get_meeting(state.conn, meeting_id)
        except KeyError:
            raise HTTPException(404, f"meeting {meeting_id} not found") from None

    def session_or_409() -> RecordingSession:
        if state.session is None:
            raise HTTPException(409, "no recording is running")
        return state.session

    def recording_status() -> dict:
        session = state.session
        if session is None:
            idle = {"state": "idle", "elapsed_ms": 0, "mic_active": False, "system_active": False}
            return {"active": False, "meeting_id": None} | idle
        return {"active": True, "meeting_id": session.meeting_id} | asdict(session.status())

    @app.get("/health")
    async def health() -> dict:
        worker = state.worker is not None and state.worker.is_alive()
        return {"status": "ok", "recording": state.session is not None, "worker": worker}

    @app.get("/meetings")
    async def meetings(space: SpaceName | None = None) -> list[dict]:
        return [asdict(m) for m in store.list_meetings(state.conn, space=space)]

    @app.get("/meetings/{meeting_id}")
    async def meeting(meeting_id: int) -> dict:
        found = meeting_or_404(meeting_id)
        summary = store.latest_summary(state.conn, meeting_id)
        job = store.latest_job(state.conn, meeting_id)
        timings = store.step_timings(state.conn, meeting_id)
        return {
            "meeting": asdict(found),
            "summary": asdict(summary) if summary else None,
            "note": store.get_note(state.conn, meeting_id),
            "job": asdict(job) if job else None,
            "timings": [{"step": step, "seconds": seconds} for step, seconds in timings],
            "total_seconds": sum(seconds for _, seconds in timings),
        }

    @app.get("/meetings/{meeting_id}/transcript")
    async def transcript(meeting_id: int) -> dict:
        meeting_or_404(meeting_id)
        segments = store.get_segments(state.conn, meeting_id)
        return {"segments": [asdict(s) for s in segments], "text": format_transcript(segments)}

    @app.put("/meetings/{meeting_id}/note")
    async def save_note(meeting_id: int, body: NoteBody) -> dict:
        meeting_or_404(meeting_id)
        store.save_note(state.conn, meeting_id, body.body_markdown)
        return {"meeting_id": meeting_id, "saved": True}

    @app.post("/meetings/{meeting_id}/retry")
    async def retry(meeting_id: int) -> dict:
        meeting_or_404(meeting_id)
        try:
            job = jobqueue.retry(state.conn, meeting_id)
        except ValueError as exc:
            raise HTTPException(409, str(exc)) from None
        return asdict(job)

    @app.post("/recording/start")
    async def start(body: StartRecording | None = None) -> dict:
        if state.session is not None:
            raise HTTPException(409, f"meeting {state.session.meeting_id} is already recording")
        body = body or StartRecording()
        try:
            state.session = RecordingSession(
                deps, state.conn, title=body.title, space=body.space, engine=body.engine
            )
        except AudioUnavailableError as exc:
            raise HTTPException(503, str(exc)) from None
        except RecordingBusyError as exc:
            raise HTTPException(409, str(exc)) from None
        return recording_status()

    @app.post("/recording/pause")
    async def pause() -> dict:
        _transition(session_or_409().pause)
        return recording_status()

    @app.post("/recording/resume")
    async def resume() -> dict:
        _transition(session_or_409().resume)
        return recording_status()

    @app.post("/recording/stop")
    async def stop() -> dict:
        session = session_or_409()
        stopped, job = session.stop()
        state.session = None
        return {"meeting": asdict(stopped), "job": asdict(job)}

    @app.get("/recording/status")
    async def status() -> dict:
        return recording_status()

    return app


def _transition(action: Callable[[], None]) -> None:
    try:
        action()
    except RecorderStateError as exc:
        raise HTTPException(409, str(exc)) from None


def resolve_token() -> str:
    token = os.environ.get(TOKEN_ENV) or secrets.token_urlsafe(32)
    if len(token) < MIN_TOKEN_CHARS:
        raise ValueError(f"{TOKEN_ENV} must be at least {MIN_TOKEN_CHARS} characters")
    return token


def bind_loopback(host: str, port: int) -> socket.socket:
    if host != LOOPBACK:
        raise ValueError(f"the service listens on {LOOPBACK} only, not {host!r}")
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    if sys.platform == "win32":
        # Stops another program from binding the same port and taking over the traffic.
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
    try:
        sock.bind((host, port))
    except OSError:
        sock.close()
        raise
    return sock


def _run_uvicorn(server, sock: socket.socket) -> None:
    server.run(sockets=[sock])


def serve(
    deps: Deps,
    *,
    host: str = LOOPBACK,
    port: int = 0,
    out: IO[str] | None = None,
    allowed_origins: Iterable[str] = (),
    run: Callable[[object, socket.socket], None] = _run_uvicorn,
) -> None:
    """Bind, print {"port", "token"} as the first stdout line for the shell that started us, then serve."""
    import uvicorn

    sock = bind_loopback(host, port)
    try:
        token = resolve_token()
        app = create_app(deps, token, allowed_origins=allowed_origins)
        out = out or sys.stdout
        out.write(json.dumps({"port": sock.getsockname()[1], "token": token}) + "\n")
        out.flush()
        # log_config=None: our logging setup (stderr) is used. The access log has method, path and
        # status only, never bodies.
        config = uvicorn.Config(
            app,
            log_config=None,
            access_log=True,
            lifespan="on",
            proxy_headers=False,
            server_header=False,
            timeout_graceful_shutdown=5,
        )
        run(uvicorn.Server(config), sock)
    finally:
        sock.close()
