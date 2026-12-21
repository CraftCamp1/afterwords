"""Markdown links in one pass over the text. As a regex this takes quadratic time on a long line of
unmatched brackets, which pasted notes can hold."""
from collections.abc import Callable


def replace_links(text: str, replacement: Callable[[str, str], str]) -> str:
    """Each [label](target) replaced by replacement(label, target); everything else stays."""
    out: list[str] = []
    done = at = 0
    while (start := text.find("[", at)) != -1 and (close := text.find("]", start + 1)) != -1:
        # Every other "[" before this "]" ends at the same "]", so a miss skips past all of them.
        at = close + 1
        if text.startswith("(", at):
            end = text.find(")", at + 1)
            if end == -1:
                break
            out += [text[done:start], replacement(text[start + 1 : close], text[at + 1 : end])]
            done = at = end + 1
    out.append(text[done:])
    return "".join(out)
