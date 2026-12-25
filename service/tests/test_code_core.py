import pytest

from meetingnotes.core import code_index as ci
from meetingnotes.core import code_match as cm
from meetingnotes.core.code_index import Symbol


def test_topic_terms_stop_at_first_distinct_stems(monkeypatch):
    monkeypatch.setattr(cm, "MAX_TERMS", 2)
    assert cm.topic_terms("alpha alpha betaGamma delta") == ("alpha", "beta")


# Skip rules


@pytest.mark.parametrize(
    "path, reason",
    [
        (".env", "secret"),
        ("config/.env.production", "secret"),
        ("deploy/tokens.json", "secret"),
        ("certs/server.pem", "secret"),
        ("keys/id_rsa", "secret"),
        ("src/app/secrets.py", "secret"),
        ("App/appsettings.Production.json", "secret"),
        ("infra/main.tfvars", "secret"),
        ("ui/node_modules/react/index.js", "folder"),
        ("service/.venv/lib/x.py", "folder"),
        ("target/debug/build.rs", "folder"),
        ("vendor/lib/a.go", "folder"),
        ("ui/package-lock.json", "lock"),
        ("service/uv.lock", "lock"),
        ("Cargo.lock", "lock"),
        ("ui/dist2/app.min.js", "generated"),
        ("logo.png", "type"),
        ("archive.zip", "type"),
    ],
)
def test_files_left_out(path, reason):
    assert ci.skip_reason(path) == reason


@pytest.mark.parametrize(
    "path", ["src/tokenizer.py", "service/src/meetingnotes/store.py", "Makefile", "db/007_x.sql", "README.md"]
)
def test_files_kept(path):
    assert ci.skip_reason(path) is None


def test_content_rules():
    assert ci.content_skip_reason(b"abc\0def") == "binary"
    assert ci.content_skip_reason(b"x\n-----BEGIN RSA PRIVATE KEY-----\nMII") == "secret"
    assert ci.content_skip_reason(b"def ok():\n    pass\n") is None


def test_identifier_words():
    assert ci.identifier_words("exportMeetingFile") == ["export", "meeting", "file"]
    assert ci.identifier_words("export_meeting_file") == ["export", "meeting", "file"]
    assert ci.identifier_words("HTTPServer") == ["http", "server"]
    assert ci.identifier_words("src/job-queue.py") == ["src", "job", "queue", "py"]


# Symbols


def names(found):
    return [(s.name, s.kind, s.line) for s in found]


def test_python_symbols_from_the_syntax_tree():
    text = (
        "import os\n\nclass Store:\n    def load(self):\n        pass\n\n"
        "async def run_job(x):\n    return x\n"
    )
    assert names(ci.symbols(text, "python")) == [
        ("Store", "class", 3), ("load", "method", 4), ("run_job", "function", 7),
    ]


def test_python_with_a_syntax_error_falls_back_to_patterns():
    text = "def broken(:\n    pass\nclass Kept:\n"
    assert names(ci.symbols(text, "python")) == [("broken", "function", 1), ("Kept", "class", 3)]


@pytest.mark.parametrize(
    "language, text, expected",
    [
        (
            "typescript",
            "export function buildQuery(q: string) {\n}\nexport const useRepos = async (id) => {\n}\n"
            "export interface RepoRow {\n}\nclass Store {\n  async loadAll(): Promise<void> {\n  }\n}\n"
            "  if (x) {\n",
            [("buildQuery", "function", 1), ("useRepos", "function", 3), ("RepoRow", "interface", 5),
             ("Store", "class", 7), ("loadAll", "method", 8)],
        ),
        (
            "rust",
            "pub fn index_repo(x: u32) -> u32 {\nimpl Display for Repo {\npub struct Chunk {\nmod tests {\n",
            [("index_repo", "function", 1), ("Repo", "impl", 2), ("Chunk", "struct", 3), ("tests", "mod", 4)],
        ),
        (
            "go",
            "func (r *Repo) Index() error {\nfunc main() {\ntype Repo struct {\n",
            [("Index", "method", 1), ("main", "function", 2), ("Repo", "struct", 3)],
        ),
        (
            "csharp",
            "public sealed class MeetingService {\n    public async Task<int> RunJob(int id) {\n",
            [("MeetingService", "class", 1), ("RunJob", "method", 2)],
        ),
        (
            "java",
            "public interface Store {\n    private static List<String> loadNames(int x) {\n",
            [("Store", "interface", 1), ("loadNames", "method", 2)],
        ),
        (
            "sql",
            "CREATE TABLE IF NOT EXISTS code_files (\ncreate unique index files_by_path on x;\n"
            "CREATE TRIGGER t_ins AFTER INSERT ON x BEGIN\n",
            [("code_files", "table", 1), ("files_by_path", "index", 2), ("t_ins", "trigger", 3)],
        ),
        ("turtle", "ex:TrackShape a sh:NodeShape ;\n  sh:path ex:x .\n", [("ex:TrackShape", "resource", 1)]),
        (
            "markdown",
            "# Setup\ntext\n## Run the worker\n",
            [("Setup", "heading", 1), ("Run the worker", "heading", 3)],
        ),
    ],
)
def test_symbols_by_pattern(language, text, expected):
    assert names(ci.symbols(text, language)) == expected


def test_very_long_lines_are_not_searched_for_symbols():
    text = "function " + "a" * (ci.MAX_LINE_CHARS + 10) + "() {}\n"
    assert ci.symbols(text, "javascript") == []


# Chunks


def test_chunks_cover_the_file_and_start_again_at_symbols():
    lines = [f"x = {i}" for i in range(1, 101)]
    lines[59] = "def later_function():"
    text = "\n".join(lines)
    found = ci.symbols(text, "python")
    pieces = ci.chunks("src/app/jobQueue.py", text, found)
    assert pieces[0].start_line == 1 and pieces[-1].end_line == 100
    assert all(a.end_line + 1 == b.start_line for a, b in zip(pieces, pieces[1:], strict=False))
    assert any(p.start_line == 60 for p in pieces)
    later = next(p for p in pieces if p.start_line == 60)
    assert "later" in later.terms.split() and "queue" in later.terms.split()
    # A chunk inside a function carries that function's name.
    assert all(len(p.text.splitlines()) <= ci.CHUNK_LINES for p in pieces)


def test_chunk_terms_split_camel_case_names_in_the_text():
    piece = ci.chunks("a.ts", "const x = loadMeetingRows(db)\n", [])[0]
    assert {"load", "meeting", "rows"} <= set(piece.terms.split())


# Topics


SUMMARY_EN = """## Summary
We went through invoices and `send_invoice_email` in billing/invoice.py.

## Decisions
- Search queries are built in buildSearchQuery

## Action items
- Fix retry of failed jobs - Kari - Friday
- Follow up next week - Ola - not stated
- Add a "batch export" button - not stated - not stated

## Open questions
- Should InvoiceBuilder round the total?

## Topics
**Budget:** the budget for next quarter was discussed.
"""

SUMMARY_NB = """## Sammendrag
Vi gikk gjennom fakturaer og search/query.ts.

## Tiltak
- Rette «retry» for feilede jobber - Kari - fredag
- Følge opp neste uke - ikke oppgitt - ikke oppgitt

## Beslutninger
- Fakturaen sendes med `send_invoice_email`

## Åpne spørsmål
- Skal InvoiceBuilder runde av totalen?
"""


def topics_by_text(summary):
    return {t.text: t for t in cm.extract_topics(summary)}


def test_topics_from_an_english_summary():
    topics = topics_by_text(SUMMARY_EN)
    retry = topics["Fix retry of failed jobs"]
    assert retry.kind == "action" and retry.terms == ("retry", "fail", "job")
    assert topics["Search queries are built in buildSearchQuery"].kind == "decision"
    assert topics["Should InvoiceBuilder round the total?"].names == ("invoicebuilder",)
    assert topics["send_invoice_email"].kind == "identifier"
    assert topics["send_invoice_email"].names == ("send_invoice_email",)
    assert topics["billing/invoice.py"].kind == "file"
    assert topics["batch export"].kind == "term"
    # Owners, deadlines and filler lines are not topics; the summary section gives no bullets.
    assert not any("Kari" in t or "Friday" in t for t in topics)
    assert "Follow up next week" not in topics
    assert "We went through invoices and send_invoice_email in billing/invoice.py" not in topics


def test_topics_from_a_norwegian_summary():
    topics = topics_by_text(SUMMARY_NB)
    assert topics["retry"].kind == "term"
    assert topics["send_invoice_email"].kind == "identifier"
    assert topics["search/query.ts"].kind == "file"
    assert topics["Skal InvoiceBuilder runde av totalen?"].kind == "question"
    assert not any(t.startswith("Følge opp") for t in topics)


def test_topics_are_deterministic_and_bounded():
    colours = ("red", "blue", "green", "pink", "grey", "teal", "cyan")
    words = [f"{a}{b}" for a in ("alpha", "beta", "gamma", "delta", "omega") for b in colours]
    many = "## Topics\n" + "\n".join(f"- {w} widget" for w in words)
    first = cm.extract_topics(many)
    assert first == cm.extract_topics(many)
    assert len(first) == cm.MAX_TOPICS


def test_a_sub_heading_starts_a_section_of_its_own_and_a_note_in_brackets_is_part_of_the_name():
    summary = (
        "## Decisions\n### Billing\n- Rework the invoice widget\n"
        "## Summary (short)\n- Tidy the ledger widget\n"
        "## Action items\n### Speaker 1\n- Fix the retry widget - Speaker 1 - Friday\n"
    )
    topics = topics_by_text(summary)
    # "Billing" is not a known section, so its bullets are topics; "Summary (short)" is not the
    # skipped summary section; bullets under a sub-heading keep their owner and deadline.
    assert topics["Rework the invoice widget"].kind == "topic"
    assert topics["Tidy the ledger widget"].kind == "topic"
    assert topics["Fix the retry widget - Speaker 1 - Friday"].kind == "topic"


def test_abbreviations_with_dots_are_not_code_names():
    found = topics_by_text("## Decisions\n- Vi bruker parse_config, f.eks. i importen, bl.a. der.\n")
    assert "parse_config" in found
    assert not {"f.eks", "bl.a"} & set(found)


def test_code_blocks_in_a_summary_are_not_topics():
    assert cm.extract_topics("## Topics\n```\n- not_a_topic here\n```\n") == []


def test_match_expression_quotes_every_term():
    topic = cm.Topic("x", "topic", ("retry", "job"))
    assert cm.match_expression(topic) == '"retry"* OR "job"*'


# Scoring


def candidate(path, text, symbols=(), start=1):
    return cm.Candidate(1, "shop", path, start, start + len(text.splitlines()) - 1, text, tuple(symbols))


def test_a_symbol_name_hit_matches_and_points_at_the_symbol():
    topic = cm.make_topic("Fix retry of failed jobs", "action")
    symbols = [Symbol("retry_failed_jobs", "function", 1)]
    c = candidate("src/jobs/runner.rs", "pub fn retry_failed_jobs() {\n}\n", symbols)
    [match] = cm.best_matches(topic, [c], {"retry": 1, "fail": 1, "job": 1}, total_chunks=40)
    assert (match.symbol, match.kind, match.line, match.score) == ("retry_failed_jobs", "function", 1, 1.0)


def test_text_hits_alone_never_match():
    topic = cm.make_topic("retry failed jobs", "topic")
    c = candidate("src/other.py", "# we retry failed jobs here\nx = 1\n")
    assert cm.best_matches(topic, [c], {"retry": 1, "fail": 1, "job": 1}, total_chunks=40) == []


def test_a_word_in_most_chunks_does_not_make_a_match_on_its_own():
    topic = cm.make_topic("api", "topic")
    c = candidate("src/api/routes.py", "x = 1\n")
    assert cm.best_matches(topic, [c], {"api": 30}, total_chunks=40) == []
    assert cm.best_matches(topic, [c], {"api": 2}, total_chunks=40)


def test_an_exact_identifier_matches_even_with_common_words():
    topic = cm.Topic("update_meeting", "identifier", ("update", "meeting"), ("update_meeting",))
    c = candidate("store.py", "def update_meeting():\n", [Symbol("update_meeting", "function", 1)])
    [match] = cm.best_matches(topic, [c], {"update": 35, "meeting": 39}, total_chunks=40)
    assert match.symbol == "update_meeting" and match.score >= cm.EXACT_SYMBOL


def test_a_file_name_matches_its_file():
    topic = cm.Topic("billing/invoice.py", "file", ("billing", "invoice"), ("billing/invoice.py",))
    c = candidate("src/billing/invoice.py", "x = 1\n")
    [match] = cm.best_matches(topic, [c], {"billing": 30, "invoice": 30}, total_chunks=40)
    assert match.path == "src/billing/invoice.py" and match.symbol is None


def test_threshold_is_between_text_and_name_hits():
    assert cm.IN_TEXT < cm.MATCH_THRESHOLD <= cm.IN_PATH < cm.IN_SYMBOL


def test_code_ranks_before_its_tests_and_exact_names_first():
    topic = cm.Topic("export_logseq", "identifier", ("export", "logseq"), ("export_logseq",))
    def one(path, name):
        return candidate(path, f"def {name}():\n", [Symbol(name, "function", 1)])

    code = one("src/exporter.py", "export_logseq")
    longer = one("src/api.py", "export_meeting_logseq")
    test = one("tests/test_x.py", "test_export_logseq")
    found = cm.best_matches(topic, [test, longer, code], {"export": 3, "logseq": 3}, total_chunks=40)
    assert [m.path for m in found] == ["src/exporter.py", "src/api.py", "tests/test_x.py"]
    assert found[0].exact and found[2].score == pytest.approx(cm.IN_TESTS)


def test_a_symbol_named_by_the_topic_matches_without_every_topic_word():
    # The real case: the retry function lives in jobqueue.py and says nothing about the worker.
    topic = cm.make_topic("Fix retry of failed jobs in the worker", "action")
    counts = {"retry": 55, "fail": 209, "job": 288, "worker": 96}
    code = candidate(
        "src/jobqueue.py", "def retry(conn, job_id):\n    # only a failed one\n",
        [Symbol("retry", "function", 1)],
    )
    test = candidate(
        "tests/test_api.py",
        "def test_retry_requeues_a_failed_job_once():\n    worker.run()\n",
        [Symbol("test_retry_requeues_a_failed_job_once", "function", 1)],
    )
    found = cm.best_matches(topic, [test, code], counts, total_chunks=1453)
    assert [m.path for m in found] == ["src/jobqueue.py", "tests/test_api.py"]
    assert found[0].symbol == "retry" and found[0].score < found[1].score
    # A longer name missing the same words gets no such help.
    other = candidate(
        "src/jobqueue.py", "def retry_later(conn, job_id):\n    # only a failed one\n",
        [Symbol("retry_later", "function", 1)],
    )
    assert cm.best_matches(topic, [other], counts, total_chunks=1453) == []
