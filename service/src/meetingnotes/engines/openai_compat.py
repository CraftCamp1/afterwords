"""Summaries through any OpenAI-compatible chat completions API: a hosted service or a local server."""
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx

from meetingnotes.engines import AnswerCutOff, EngineConfigError, EngineError
from meetingnotes.engines.httpcall import is_too_long, post_json, status_text, wants_completion_tokens
from meetingnotes.engines.ollama import MIN_NUM_CTX, input_chars, is_loopback_host

log = logging.getLogger(__name__)

# Hosts whose models refuse max_tokens and want max_completion_tokens, learnt from a 400 this run.
COMPLETION_TOKEN_HOSTS: set[str] = set()


@dataclass(frozen=True)
class Endpoint:
    url: str
    host: str
    is_local: bool
    # scheme://host:port, what a stored key and a queued job are tied to.
    origin: str


def check_base_url(url: str) -> Endpoint:
    """The service's base URL, such as https://api.example.com/v1. Errors name the host at most: a
    URL can hold a key."""
    parts = urlsplit(url.strip())
    if parts.scheme not in ("http", "https"):
        raise EngineConfigError("The service address must start with https:// (or http:// on this PC)")
    if parts.username is not None or parts.password is not None or "@" in parts.netloc:
        raise EngineConfigError("The service address must not contain a user name, password or key")
    if parts.query or parts.fragment:
        raise EngineConfigError("The service address must not have a query (?...) or a fragment (#...)")
    host = (parts.hostname or "").lower()
    if not host:
        raise EngineConfigError("The service address has no host name")
    try:
        port = parts.port
    except ValueError:
        raise EngineConfigError(f"The service address for {host} has an invalid port") from None
    local = is_loopback_host(host)
    if parts.scheme != "https" and not local:
        raise EngineConfigError(
            f"The service address for {host} must use https://; plain http is only allowed on this PC"
        )
    origin = origin_of(parts.scheme, host, port)
    return Endpoint(f"{parts.scheme}://{parts.netloc}{parts.path}".rstrip("/"), host, local, origin)


def origin_of(scheme: str, host: str, port: int | None) -> str:
    if port is None:
        port = 443 if scheme == "https" else 80
    return f"{scheme}://{f'[{host}]' if ':' in host else host}:{port}"


class OpenAICompatibleEngine:
    name = "openai"

    def __init__(
        self,
        base_url: str,
        model: str,
        api_key: str | None,
        *,
        display_name: str = "",
        context_tokens: int = 32768,
        timeout_s: float = 600.0,
        client: httpx.Client | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        if not base_url.strip():
            raise EngineConfigError("No address is set for the OpenAI-compatible engine (openai_base_url)")
        if context_tokens < MIN_NUM_CTX:
            raise EngineConfigError(f"openai_context_tokens must be at least {MIN_NUM_CTX}")
        endpoint = check_base_url(base_url)
        self.base_url = endpoint.url
        self.host = endpoint.host
        self.is_local = endpoint.is_local
        self.provider = display_name.strip() or self.host
        self.model = model.strip()
        self.context_tokens = context_tokens
        self.max_input_chars = input_chars(context_tokens)
        self._key = (api_key or "").strip() or None
        self._timeout = httpx.Timeout(timeout_s, connect=10.0)
        self._sleep = sleep
        # A local server is never reached through a proxy; a hosted one may need the PC's proxy.
        self._client = client or httpx.Client(timeout=self._timeout, trust_env=not self.is_local)

    def input_limit(self, max_output_tokens: int | None = None) -> int:
        return input_chars(self.context_tokens, max_output_tokens)

    def complete(self, system: str, user: str, *, max_output_tokens: int | None = None) -> str:
        if not self.model:
            raise EngineError(f"No model is set for {self.provider} (openai_model).")
        if self._key is None and not self.is_local:
            raise EngineError(f"No API key is set for {self.provider}. Add it in settings.")
        size = len(system) + len(user)
        limit = self.input_limit(max_output_tokens)
        if size > limit:
            raise EngineError(f"Input is {size} chars, over this engine's limit of {limit}")
        body: dict = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "stream": False,
        }
        if max_output_tokens is not None:
            field = "max_completion_tokens" if self.host in COMPLETION_TOKEN_HOSTS else "max_tokens"
            body[field] = max_output_tokens
        headers = {"Accept": "application/json"}
        if self._key:
            headers["Authorization"] = f"Bearer {self._key}"
        started = time.monotonic()
        response = self._post(headers, body)
        if response.status_code == 400 and "max_tokens" in body and wants_completion_tokens(response):
            log.info("%s wants max_completion_tokens; retrying once with it", self.host)
            COMPLETION_TOKEN_HOSTS.add(self.host)
            body["max_completion_tokens"] = body.pop("max_tokens")
            response = self._post(headers, body)
        self._check_status(response)
        text = self._parse(response)
        log.info(
            "openai-compatible call to %s done: %d chars in, %d chars out, %.1f s",
            self.host, size, len(text), time.monotonic() - started,
        )
        return text

    def _post(self, headers: dict[str, str], body: dict) -> httpx.Response:
        return post_json(
            self._client,
            f"{self.base_url}/chat/completions",
            headers=headers,
            body=body,
            timeout=self._timeout,
            provider=self.provider,
            sleep=self._sleep,
        )

    def _check_status(self, response: httpx.Response) -> None:
        status = response.status_code
        if status == 200:
            return
        shown = status_text(response, self._key)
        log.warning("openai-compatible call to %s failed: %s", self.host, shown)
        if status in (401, 403):
            raise EngineError(
                f"{self.provider}: the key was refused ({shown}). Check the key in settings."
            )
        if status == 404:
            raise EngineError(
                f"{self.provider} does not know the model {self.model!r}, or the address is wrong (HTTP 404)."
            )
        if status == 429:
            raise EngineError(
                f"{self.provider}: rate limit or quota reached ({shown}). Try again later."
            )
        if status == 413 or (status == 400 and is_too_long(response)):
            raise EngineError(
                f"The text is too long for this model at {self.provider}. Lower openai_context_tokens to"
                " the model's real context size."
            )
        raise EngineError(f"{self.provider} returned {shown}")

    def _parse(self, response: httpx.Response) -> str:
        try:
            data = response.json()
        except ValueError:
            raise EngineError(f"{self.provider} sent a response that is not JSON") from None
        choices = data.get("choices") if isinstance(data, dict) else None
        choice = choices[0] if isinstance(choices, list) and choices else None
        if not isinstance(choice, dict):
            raise EngineError(f"{self.provider} sent an unexpected response")
        finish = choice.get("finish_reason")
        if finish == "length":
            raise AnswerCutOff(f"{self.provider} stopped at its answer length limit; the answer was cut off")
        if finish == "content_filter":
            raise EngineError(f"{self.provider} withheld the answer (content filter)")
        message = choice.get("message")
        message = message if isinstance(message, dict) else {}
        refusal = message.get("refusal")
        if isinstance(refusal, str) and refusal.strip():
            # Its text is not passed on: it can quote the request.
            raise EngineError(f"{self.provider} declined to answer this request (refusal)")
        text = _text(message.get("content"))
        if not text:
            raise EngineError(f"{self.provider} returned an empty answer")
        return text


def _text(content: object) -> str:
    # Some servers send the content as a list of parts.
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        parts = [p.get("text", "") for p in content if isinstance(p, dict) and p.get("type") == "text"]
        return "\n\n".join(p.strip() for p in parts if isinstance(p, str) and p.strip())
    return ""
