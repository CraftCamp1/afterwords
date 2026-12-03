"""One meeting as a block tree for a Logseq database graph, and the plan for writing it. Pure: the
caller talks to Logseq.

The app's blocks sit under one root block that the app owns. A re-export replaces only that root
block's children, so blocks the person adds elsewhere on the page are never touched."""
import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Literal

from meetingnotes.core import export

ROOT_CONTENT = "From Meeting notes (replaced on each export)"

PlanAction = Literal["create", "replace", "restore"]

# Logseq's API refuses a block with a # followed by anything but a space or another # (HTTP 500), and
# a [[link]] would make a page, so meeting text gets a backslash before such a # and a word joiner
# between doubled brackets. Inline code is left as written: Logseq accepts it there and makes no
# links. A heading's own marks (## Summary) are followed by # or a space, so they stay.
# Every # of a run such as ##x: after one backslash the first would be followed by a backslash.
_HASH = re.compile(r"(?<!\\)#(?=#*[^\s#])")
_LINK = re.compile(r"\[(?=\[)|\](?=\])")
_CODE_SPAN = re.compile(r"(`+)(?!`).*?(?<!`)\1(?!`)")
# A block's content is sent as one line: a probe showed only the first line kept.
_LINE_BREAKS = re.compile(r"[\r\n\v\f\x85\u2028\u2029]+")
_TICKS = re.compile(r"`+")


@dataclass(frozen=True)
class Block:
    content: str
    children: tuple["Block", ...] = ()


def page_title(meeting: export.MeetingExport) -> str:
    return export.page_name(meeting)


def page_blocks(meeting: export.MeetingExport, parts: Iterable[str] | None = None) -> tuple[Block, ...]:
    """The same outline as the folder export's page, without tags, as one-line blocks that make no
    page or tag and that Logseq accepts."""
    return _for_database(outline_to_blocks(export.logseq_outline(meeting, parts, tags=False)))


def no_refs(text: str) -> str:
    """One line of meeting text, with nothing that makes a page or a tag, outside inline code."""
    text = _LINE_BREAKS.sub(" ", text)
    out, pos = [], 0
    for span in _CODE_SPAN.finditer(text):
        out.append(_escape(text[pos:span.start()]))
        out.append(span.group(0))
        pos = span.end()
    out.append(_escape(text[pos:]))
    return "".join(out)


def _escape(text: str) -> str:
    text = _HASH.sub(lambda m: "\\" + m.group(0), text)
    return _LINK.sub(lambda m: m.group(0) + export.WORD_JOINER, text)


def inline_code(line: str) -> str:
    """A line as an inline code span, fenced by more backticks than it holds."""
    longest = max((len(t) for t in _TICKS.findall(line)), default=0)
    fence = "`" * (longest + 1)
    pad = " " if line.startswith("`") or line.endswith("`") else ""
    return f"{fence}{pad}{line}{pad}{fence}"


def _for_database(blocks: tuple[Block, ...]) -> tuple[Block, ...]:
    return tuple(
        _code_block(b.content) if _is_fence(b.content)
        else Block(no_refs(b.content), _for_database(b.children))
        for b in blocks
    )


def _is_fence(content: str) -> bool:
    return content.startswith(("```", "~~~"))


def _code_block(content: str) -> Block:
    """A fenced code block as a "Code" block with one inline-code child per line, since a block keeps
    one line only. Blank lines are left out."""
    lines = _LINE_BREAKS.split(content)
    fence, language = lines[0][:3], lines[0][3:].strip()
    body = lines[1:]
    if body and body[-1].strip().startswith(fence):
        body = body[:-1]
    title = f"Code ({no_refs(language)})" if language else "Code"
    return Block(title, tuple(Block(inline_code(line.rstrip())) for line in body if line.strip()))


def outline_to_blocks(lines: Sequence[str]) -> tuple[Block, ...]:
    """Tab-indented "- " bullets as a tree. A line that is not a bullet continues the bullet above it
    (the further lines of a code block)."""
    # Each entry: (content lines, children) of an open block, by depth.
    roots: list[tuple[list[str], list]] = []
    stack: list[tuple[list[str], list]] = []
    for line in lines:
        depth = len(line) - len(line.lstrip("\t"))
        rest = line[depth:]
        if not rest.startswith("- "):
            if stack:
                stack[-1][0].append(rest[2:] if rest.startswith("  ") else rest)
            continue
        node: tuple[list[str], list] = ([rest[2:]], [])
        del stack[min(depth, len(stack)):]
        (stack[-1][1] if stack else roots).append(node)
        stack.append(node)
    return tuple(_freeze(n) for n in roots)


def _freeze(node: tuple[list[str], list]) -> Block:
    return Block("\n".join(node[0]), tuple(_freeze(c) for c in node[1]))


def count_blocks(blocks: Iterable[Block]) -> int:
    return sum(1 + count_blocks(b.children) for b in blocks)


def to_batch(blocks: Iterable[Block]) -> list[dict]:
    """Blocks in the shape logseq.Editor.insertBatchBlock takes."""
    out = []
    for block in blocks:
        item: dict = {"content": block.content}
        if block.children:
            item["children"] = to_batch(block.children)
        out.append(item)
    return out


@dataclass(frozen=True)
class Plan:
    action: PlanAction
    page: str
    blocks: int
    # Blocks under the app's root block that the export removes.
    replaced: int = 0

    def describe(self, show_title: bool = False) -> str:
        page = f'the page "{self.page}"' if show_title else f"the page (title {len(self.page)} characters)"
        if self.action == "create":
            return f"create {page} with {self.blocks} blocks"
        if self.action == "replace":
            return f"replace {self.replaced} blocks on {page} with {self.blocks} blocks"
        return f"add the app's block again to {page}, with {self.blocks} blocks"


def make_plan(page: str, blocks: Sequence[Block], *, page_exists: bool, root_children: int | None) -> Plan:
    """root_children counts the blocks under the app's root block on the page; None when the root
    block is gone (or the page is)."""
    count = count_blocks(blocks)
    if not page_exists:
        return Plan("create", page, count)
    if root_children is None:
        return Plan("restore", page, count)
    return Plan("replace", page, count, root_children)
