"""Pictures in a meeting's notes: what counts as one. Pure; the store keeps the bytes."""
import base64
import binascii

MAX_BYTES = 8 * 1024 * 1024
MAX_PER_MEETING = 30
# Base64 is four characters for every three bytes.
MAX_BASE64_CHARS = (MAX_BYTES // 3 + 1) * 4


def kind_of(data: bytes) -> str | None:
    """The image type by the file's own first bytes, never by what the sender calls it."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def decode(text: str) -> bytes:
    """ValueError when the text is not base64, or holds more than a picture may."""
    try:
        data = base64.b64decode(text, validate=True)
    except binascii.Error:
        raise ValueError("the picture is not valid base64") from None
    if not data:
        raise ValueError("the picture is empty")
    if len(data) > MAX_BYTES:
        raise ValueError(f"a picture holds at most {MAX_BYTES // (1024 * 1024)} MB")
    return data
