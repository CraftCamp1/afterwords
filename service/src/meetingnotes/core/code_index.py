"""What goes into the local code index: which files, their symbols and their text chunks. Pure: the
caller reads the files."""
import ast
import re
from dataclasses import dataclass
from pathlib import PurePosixPath

MAX_FILE_BYTES = 512 * 1024
MAX_FILES_PER_REPO = 20_000
CHUNK_LINES = 40
# A chunk starts again at a symbol once it has this many lines, so chunks follow functions.
MIN_CHUNK_LINES = 12
MAX_CHUNK_CHARS = 4_000
# Longer lines (minified code, data) are cut in the index and not searched for symbols.
MAX_LINE_CHARS = 1_000

LANGUAGES = {
    ".py": "python", ".pyi": "python",
    ".ts": "typescript", ".tsx": "typescript", ".mts": "typescript", ".cts": "typescript",
    ".js": "javascript", ".jsx": "javascript", ".mjs": "javascript", ".cjs": "javascript",
    ".vue": "javascript", ".svelte": "javascript",
    ".rs": "rust",
    ".go": "go",
    ".java": "java", ".kt": "kotlin", ".kts": "kotlin", ".scala": "java",
    ".cs": "csharp",
    ".c": "c", ".h": "c", ".cpp": "c", ".hpp": "c", ".cc": "c",
    ".swift": "swift", ".rb": "ruby", ".php": "php",
    ".sql": "sql",
    ".ttl": "turtle", ".rq": "sparql", ".sparql": "sparql", ".shacl": "turtle",
    ".md": "markdown", ".markdown": "markdown", ".rst": "text", ".txt": "text", ".adoc": "text",
    ".toml": "config", ".yaml": "config", ".yml": "config", ".json": "config",
    ".html": "html", ".css": "css", ".scss": "css", ".less": "css",
    ".sh": "shell", ".bash": "shell", ".ps1": "shell", ".psm1": "shell", ".bat": "shell", ".cmd": "shell",
    ".gradle": "config", ".graphql": "graphql", ".proto": "proto",
}
NAMED_FILES = {"makefile": "shell", "dockerfile": "shell", "justfile": "shell", "jenkinsfile": "shell"}

# Folders that hold other people's code, generated output or tool state.
SKIP_DIRS = frozenset({
    ".git", ".hg", ".svn", "node_modules", "bower_components", "vendor", "third_party", "third-party",
    "venv", ".venv", "env", ".env", "__pycache__", ".mypy_cache", ".pytest_cache", ".ruff_cache",
    ".tox", ".nox", "site-packages", "dist", "build", "out", "target", "bin", "obj", ".next", ".nuxt",
    ".svelte-kit", ".turbo", ".parcel-cache", ".cache", "coverage", "htmlcov", ".gradle", ".idea",
    ".vs", ".vscode", ".terraform", ".claude",
})
LOCK_FILES = frozenset({
    "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb", "uv.lock", "poetry.lock",
    "pipfile.lock", "cargo.lock", "composer.lock", "gemfile.lock", "go.sum", "packages.lock.json",
    "flake.lock", "pdm.lock",
})
# Key, certificate and credential stores, and files that commonly hold secrets.
SECRET_SUFFIXES = (
    ".pem", ".key", ".p12", ".pfx", ".crt", ".cer", ".der", ".jks", ".keystore", ".kdbx", ".asc",
    ".gpg", ".ppk", ".tfstate", ".tfvars", ".env", ".ini", ".cfg", ".conf", ".properties",
)
SECRET_NAMES = frozenset({
    ".npmrc", ".pypirc", ".netrc", "_netrc", ".htpasswd", ".git-credentials", ".dockercfg", "kubeconfig",
    "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", "known_hosts", "authorized_keys", "local.settings.json",
})
# A file name word from this set marks a credential file, so tokenizer.py stays but tokens.json goes.
SECRET_WORDS = frozenset({
    "secret", "secrets", "credential", "credentials", "password", "passwords", "passwd", "apikey",
    "apikeys", "privatekey", "token", "tokens", "creds", "vault", "keystore", "serviceaccount",
})
MINIFIED_MARKS = (".min.", ".bundle.", ".chunk.")
_PRIVATE_KEY = re.compile(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----")


def language_of(rel_path: str) -> str | None:
    name = PurePosixPath(rel_path).name.lower()
    if name in NAMED_FILES:
        return NAMED_FILES[name]
    return LANGUAGES.get(PurePosixPath(name).suffix)


def skip_reason(rel_path: str) -> str | None:
    """Why a file is left out of the index, from its path alone; None when it may be indexed."""
    parts = PurePosixPath(rel_path).parts
    lowered = [p.lower() for p in parts]
    if any(p in SKIP_DIRS for p in lowered[:-1]):
        return "folder"
    name = lowered[-1]
    if name.startswith((".env", "appsettings")) or name in SECRET_NAMES or name.endswith(SECRET_SUFFIXES):
        return "secret"
    if SECRET_WORDS & set(re.split(r"[^a-z0-9]+", name)):
        return "secret"
    if name in LOCK_FILES or name.endswith(".lock"):
        return "lock"
    if any(mark in name for mark in MINIFIED_MARKS) or name.endswith(".map"):
        return "generated"
    if language_of(rel_path) is None:
        return "type"
    return None


def content_skip_reason(data: bytes) -> str | None:
    """Why a file's bytes are left out: binary, or holding a private key."""
    if b"\0" in data[:8192]:
        return "binary"
    if _PRIVATE_KEY.search(data):
        return "secret"
    return None


def decode(data: bytes) -> str:
    return data.decode("utf-8-sig", errors="replace")


# Identifier words


_CAMEL = re.compile(r"[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|\d+")
_NON_WORD = re.compile(r"[^\w]+|_+")


def identifier_words(name: str) -> list[str]:
    """Lowercase words of an identifier, path or heading: exportMeetingFile, export_meeting_file and
    export-meeting-file.py all give export, meeting, file (and py)."""
    found: list[str] = []
    for piece in _NON_WORD.split(name):
        if not piece:
            continue
        parts = _CAMEL.findall(piece) if piece.isascii() else [piece]
        found.extend(p.lower() for p in parts or [piece])
    return found


def path_words(rel_path: str) -> list[str]:
    return _unique(identifier_words(rel_path))


def _unique(items: list[str]) -> list[str]:
    return list(dict.fromkeys(items))


# Symbols


@dataclass(frozen=True)
class Symbol:
    name: str
    kind: str
    line: int


def symbols(text: str, language: str | None) -> list[Symbol]:
    """Functions, classes, types and the like, with their 1-based line, in line order."""
    if language == "python":
        found = _python_symbols(text)
        if found is not None:
            return found
    patterns = _PATTERNS.get(language or "", ())
    if not patterns:
        return []
    found: list[Symbol] = []
    for number, line in enumerate(text.splitlines(), start=1):
        if len(line) > MAX_LINE_CHARS or not line.strip():
            continue
        for pattern, kind in patterns:
            match = pattern.match(line)
            if match:
                name = match.group("name").strip().strip('"`[]')
                if name and name not in _KEYWORDS:
                    found.append(Symbol(name[:120], kind(match) if callable(kind) else kind, number))
                break
    return found


def _python_symbols(text: str) -> list[Symbol] | None:
    found: list[Symbol] = []

    def visit(node: ast.AST, in_class: bool) -> None:
        for child in ast.iter_child_nodes(node):
            if isinstance(child, ast.ClassDef):
                found.append(Symbol(child.name, "class", child.lineno))
                visit(child, True)
            elif isinstance(child, ast.FunctionDef | ast.AsyncFunctionDef):
                found.append(Symbol(child.name, "method" if in_class else "function", child.lineno))
                visit(child, False)
            elif not isinstance(child, ast.expr):
                visit(child, in_class)

    try:
        visit(ast.parse(text), False)
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return None
    return sorted(found, key=lambda s: s.line)


def _re(pattern: str, flags: int = 0) -> re.Pattern[str]:
    return re.compile(pattern, flags)


_KEYWORDS = frozenset({
    "if", "for", "while", "switch", "catch", "return", "function", "else", "new", "await", "do", "try",
    "using", "lock", "foreach", "sizeof", "typeof", "match", "loop", "with",
})
_ID = r"(?P<name>[A-Za-z_$][\w$]*)"
_MODIFIERS = r"(?:(?:public|private|protected|internal|static|final|abstract|virtual|override|async|"
_MODIFIERS += r"synchronized|sealed|extern|readonly|partial|unsafe|open|data|inline|suspend)\s+)"
_SCRIPT = (
    (_re(rf"^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*{_ID}"), "function"),
    (_re(rf"^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+{_ID}"), "class"),
    (_re(rf"^\s*(?:export\s+)?(?:declare\s+)?(?P<kind>interface|type|enum)\s+{_ID}"), lambda m: m["kind"]),
    (
        _re(rf"^\s*(?:export\s+)?(?:const|let|var)\s+{_ID}\s*(?::[^=]{{1,80}})?=\s*(?:async\s*)?"
            r"(?:function\b|\([^)]{0,200}\)\s*(?::[^=]{1,80})?=>|[A-Za-z_$][\w$]*\s*=>)"),
        "function",
    ),
    (
        _re(rf"^\s+(?:(?:public|private|protected|static|async|readonly|override|get|set)\s+)*{_ID}"
            r"\s*(?:<[^>]{0,80}>)?\([^)]{0,200}\)\s*(?::\s*[^{;]{1,80})?\{\s*$"),
        "method",
    ),
)
_RUST = (
    (_re(rf"^\s*(?:pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+\"[^\"]*\"\s+)?fn\s+{_ID}"),
     "function"),
    (_re(rf"^\s*(?:pub(?:\([^)]*\))?\s+)?(?P<kind>struct|enum|trait|union|type|mod)\s+{_ID}"),
     lambda m: m["kind"]),
    (_re(rf"^\s*impl(?:<[^>]{{0,80}}>)?\s+(?:[\w:<>, ]{{1,80}}\s+for\s+)?{_ID}"), "impl"),
    (_re(rf"^\s*macro_rules!\s*{_ID}"), "macro"),
)
_GO = (
    (_re(rf"^func\s+\([^)]*\)\s*{_ID}"), "method"),
    (_re(rf"^func\s+{_ID}"), "function"),
    (_re(rf"^type\s+{_ID}\s+(?P<kind>struct|interface)?"), lambda m: m["kind"] or "type"),
)
_JVM = (
    (
        _re(rf"^\s*{_MODIFIERS}*(?P<kind>class|interface|enum|record|struct|object)\s+{_ID}"),
        lambda m: m["kind"],
    ),
    (_re(rf"^\s*{_MODIFIERS}*fun\s+(?:<[^>]{{0,80}}>\s*)?(?:[\w.]+\.)?{_ID}\s*\("), "function"),
    (_re(rf"^\s*{_MODIFIERS}+[\w<>\[\],.? ]{{1,80}}?\s+{_ID}\s*\("), "method"),
)
_SQL = (
    (
        _re(r"^\s*create\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+)?(?:virtual\s+)?(?:unique\s+)?"
            r"(?P<kind>table|view|index|trigger|function|procedure|materialized\s+view|type|schema)\s+"
            r"(?:if\s+not\s+exists\s+)?(?P<name>[\w.\"`\[\]]+)", re.IGNORECASE),
        lambda m: m["kind"].lower().split()[-1],
    ),
)
_TURTLE = ((_re(r"^(?P<name>[A-Za-z][\w-]*:[A-Za-z_][\w.-]*)\s"), "resource"),)
_MARKDOWN = ((_re(r"^#{1,6}\s+(?P<name>\S.{0,118})"), "heading"),)
_SHELL = (
    (_re(r"^\s*(?:function\s+)?(?P<name>[A-Za-z_][\w-]*)\s*\(\)\s*\{"), "function"),
    (_re(r"^\s*function\s+(?P<name>[A-Za-z_][\w-]*)"), "function"),
)

_PATTERNS = {
    "python": ((_re(rf"^\s*(?:async\s+)?def\s+{_ID}"), "function"), (_re(rf"^\s*class\s+{_ID}"), "class")),
    "typescript": _SCRIPT,
    "javascript": _SCRIPT,
    "rust": _RUST,
    "go": _GO,
    "java": _JVM,
    "kotlin": _JVM,
    "csharp": _JVM,
    "swift": _JVM,
    "sql": _SQL,
    "turtle": _TURTLE,
    "markdown": _MARKDOWN,
    "shell": _SHELL,
}


# Chunks


@dataclass(frozen=True)
class Chunk:
    start_line: int
    end_line: int
    terms: str
    text: str


_CAMEL_IDENTIFIER = re.compile(r"\b[A-Za-z_$]*[a-z][A-Z][\w$]*\b")


def chunks(rel_path: str, text: str, found: list[Symbol]) -> list[Chunk]:
    """The file in pieces of about CHUNK_LINES lines, starting again at a symbol where that fits.
    Each piece carries the path's words, the words of the symbols in it or around it, and the words
    of camelCase names in it."""
    lines = [line[:MAX_LINE_CHARS] for line in text.splitlines()]
    starts = {s.line for s in found}
    base = path_words(rel_path)
    pieces: list[Chunk] = []
    start = 0
    size = 0
    for index, line in enumerate(lines):
        length = index - start
        at_symbol = (index + 1) in starts and length >= MIN_CHUNK_LINES
        if length and (length >= CHUNK_LINES or size + len(line) > MAX_CHUNK_CHARS or at_symbol):
            pieces.append(_chunk(lines, start, index, base, found))
            start, size = index, 0
        size += len(line) + 1
    if start < len(lines):
        pieces.append(_chunk(lines, start, len(lines), base, found))
    return pieces


def _chunk(lines: list[str], start: int, end: int, base: list[str], found: list[Symbol]) -> Chunk:
    first, last = start + 1, end
    text = "\n".join(lines[start:end])
    around = [s for s in found if first <= s.line <= last]
    before = [s for s in found if s.line < first]
    if before:
        around.append(before[-1])
    words = list(base)
    for s in around:
        words.extend(identifier_words(s.name))
    for name in _CAMEL_IDENTIFIER.findall(text):
        words.extend(identifier_words(name))
    return Chunk(first, last, " ".join(_unique(words)), text)
