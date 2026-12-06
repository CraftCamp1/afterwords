import io
import re
import zipfile
from xml.dom import minidom

from meetingnotes.core.docx import render_docx

SAMPLE = """# Weekly sync

Intro with **bold**, *italic*, `code` and a [link](https://example.com/page).

## Decisions
- First point
  - Nested point
- [x] Done task
- [ ] Open task

1. Step one
2. Step two

Between the lists.

1. Another list

| Who | What |
| --- | --- |
| Team | Ship <it> & rest |
"""


def parts(markdown):
    with zipfile.ZipFile(io.BytesIO(render_docx(markdown))) as archive:
        return {name: archive.read(name).decode("utf-8") for name in archive.namelist()}


def text_of(document):
    return re.findall(r"<w:t[^>]*>([^<]*)</w:t>", document)


def test_the_file_is_a_zip_word_can_open_with_well_formed_parts():
    files = parts(SAMPLE)
    assert {"[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml"} <= set(files)
    for content in files.values():
        minidom.parseString(content)
    assert render_docx(SAMPLE) == render_docx(SAMPLE)


def test_headings_lists_tasks_and_tables_are_kept():
    document = parts(SAMPLE)["word/document.xml"]
    words = "".join(text_of(document))
    assert 'w:val="Heading1"' in document and 'w:val="Heading2"' in document
    for kept in ("Weekly sync", "First point", "Nested point", "Step two", "Between the lists."):
        assert kept in words
    assert "☑" in words and "☐" in words and "[x]" not in words
    assert "link (https://example.com/page)" in words
    assert document.count("<w:tbl>") == 1 and document.count("<w:tr>") == 2
    assert document.count("<w:gridCol ") == 2
    assert "Ship &lt;it&gt; &amp; rest" in document
    assert '<w:ilvl w:val="1"/>' in document
    assert "<w:b/>" in document and "<w:i/>" in document
    assert "**" not in words and "`" not in words and "|" not in words


def test_each_numbered_list_starts_again_at_one():
    document = parts(SAMPLE)["word/document.xml"]
    numbered = re.findall(r'<w:numId w:val="(\d+)"/>', document)
    assert len(set(numbered)) == 3


def test_control_characters_and_empty_text_do_not_break_the_file():
    for markdown in ("", "\n\n", "a\x00b\x0bc", "a￾b\ud800c", "#", "- ", "| only | one row |"):
        minidom.parseString(parts(markdown)["word/document.xml"])
    assert "ab" in "".join(text_of(parts("a\x00b")["word/document.xml"]))
