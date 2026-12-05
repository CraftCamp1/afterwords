from datetime import UTC, datetime

import pytest

from logseq_standin import refused
from meetingnotes.core import export
from meetingnotes.core import logseq_blocks as lb
from meetingnotes.models import Segment

Block = lb.Block
WJ = export.WORD_JOINER


def meeting(**changes):
    values = dict(
        title="Planning",
        started_at=datetime(2026, 3, 2, 9, 0, tzinfo=UTC),
        duration_ms=30 * 60_000,
        space="Work",
        tags=("Team",),
        summary="# Decisions\n- [ ] Book the room\n- Ship it\n  - next week",
        notes="```python\nkey:: value\n```\nplain line",
        transcript=(Segment(0, 1000, "hello", "mic", "me"),),
    )
    values.update(changes)
    return export.MeetingExport(**values)


def test_outline_lines_become_a_tree_with_code_kept_in_one_block():
    lines = ["- a", "\t- b", "\t\t- c", "\t- ```py", "\t  x = 1", "\t  ```", "- d"]
    assert lb.outline_to_blocks(lines) == (
        Block("a", (Block("b", (Block("c"),)), Block("```py\nx = 1\n```"))),
        Block("d"),
    )


def test_a_jump_of_more_than_one_level_hangs_under_the_deepest_block():
    assert lb.outline_to_blocks(["- a", "\t\t\t- b"]) == (Block("a", (Block("b"),)),)


def test_page_blocks_reuse_the_folder_outline_without_tags():
    m = meeting()
    blocks = lb.page_blocks(m)
    page = export.render_logseq_page(m, "x")
    assert "Tags: [[Team]]" in page
    flat = [b.content for b in blocks]
    assert flat[:2] == ["2026-03-02 09:00, 30 min", "Space: Work"]
    assert not any(c.startswith("Tags:") for c in flat)
    summary = next(b for b in blocks if b.content == "## Summary")
    decisions = summary.children[0]
    assert decisions.content == "**Decisions**"
    assert [c.content for c in decisions.children] == ["TODO Book the room", "Ship it"]
    assert decisions.children[1].children == (Block("next week"),)
    notes = next(b for b in blocks if b.content == "## My notes")
    # One block per code line; the property marks inside code are broken as in the folder export.
    assert notes.children[0] == Block("Code (python)", (Block(f"`key:{export._WJ}: value`"),))
    assert notes.children[1] == Block("plain line")


def test_the_folder_page_is_unchanged_by_the_shared_outline():
    m = meeting()
    page = export.render_logseq_page(m, "2026-03-02 Planning")
    assert page.startswith("title:: 2026-03-02 Planning\n\n- ")
    assert page.endswith("\n") and "\n".join(export.logseq_outline(m)) + "\n" in page


def test_batch_shape_and_block_count():
    blocks = (Block("a", (Block("b"),)), Block("c"))
    assert lb.to_batch(blocks) == [{"content": "a", "children": [{"content": "b"}]}, {"content": "c"}]
    assert lb.count_blocks(blocks) == 3


def test_plans_say_create_replace_or_restore_and_hide_the_title_unless_asked():
    blocks = (Block("a"), Block("b"))
    create = lb.make_plan("2026-03-02 Planning", blocks, page_exists=False, root_children=None)
    assert create == lb.Plan("create", "2026-03-02 Planning", 2)
    assert create.describe() == "create the page (title 19 characters) with 2 blocks"
    assert create.describe(show_title=True) == 'create the page "2026-03-02 Planning" with 2 blocks'
    replace = lb.make_plan("p", blocks, page_exists=True, root_children=7)
    assert replace.describe() == "replace 7 blocks on the page (title 1 characters) with 2 blocks"
    assert lb.make_plan("p", blocks, page_exists=True, root_children=None).action == "restore"


@pytest.mark.parametrize(
    ("text", "sent"),
    [
        ("issue #95", r"issue \#95"),
        ("#tag", r"\#tag"),
        ("a#b", r"a\#b"),
        ("##x and ###", r"\#\#x and ###"),
        ("C# and # tag and #", "C# and # tag and #"),
        (r"\#tag", r"\#tag"),
        ("&#39;", r"&\#39;"),
        ("#\u2060tag", "\\#\u2060tag"),
        ("#[[a b]]", f"\\#[{WJ}[a b]{WJ}]"),
        ("see [[Page]]", f"see [{WJ}[Page]{WJ}]"),
        ("inline `#tag [[x]]` stays, #out", r"inline `#tag [[x]]` stays, \#out"),
        ("two\rlines\u2028here", "two lines here"),
    ],
)
def test_meeting_text_is_sent_so_logseq_accepts_it_and_makes_no_pages_or_tags(text, sent):
    assert lb.no_refs(text) == sent
    assert not refused(sent)


def test_headings_stay_and_every_block_is_one_line_that_logseq_accepts():
    notes = "# Plan\nSee issue #95 and [[Page]]\n- #[[a b]]\n```\n[[code]] #x\n\n`tick`\n```"
    blocks = lb.page_blocks(meeting(notes=notes, summary="Done #1"))
    mine = next(b for b in blocks if b.content == "## My notes")
    assert mine.children[0].content == "**Plan**"
    plan = mine.children[0].children
    assert plan[2] == Block("Code", (Block("`[[code]] #x`"), Block("`` `tick` ``")))
    assert {"## Summary", "## My notes", "## Transcript"} <= {b.content for b in blocks}

    def walk(items):
        for b in items:
            yield b.content
            yield from walk(b.children)

    contents = list(walk(blocks))
    assert all("\n" not in c and not refused(c) for c in contents)
    assert any(r"Done \#1" in c for c in contents)


def test_the_folder_export_keeps_links_and_tags_as_written():
    page = export.render_logseq_page(meeting(notes="See issue #95 and [[Page]]\n- #[[a b]]"), "x")
    assert "\t- See issue #95 and [[Page]]\n\t- #[[a b]]\n" in page
    assert export.WORD_JOINER not in page
