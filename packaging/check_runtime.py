"""Checks the bundled runtime: no left-out package, every DLL it imports found, and where the size goes.

    runtime/python.exe -I -B check_runtime.py <runtime folder>

Exits 1 when a left-out package is in the tree or a binary imports a Visual C++ runtime DLL that is
neither bundled next to it nor next to python.exe (a clean Windows may not have it).
"""

import os
import struct
import sys
from collections import defaultdict
from pathlib import Path

FORBIDDEN = ("av", "ctranslate2", "faster_whisper", "torch", "torchaudio", "pyannote", "claude_agent_sdk")
FORBIDDEN_FILES = ("claude.exe",)
# Installed by the Visual C++ Redistributable, not by Windows itself.
VC_REDIST = ("msvcp140", "vcruntime140", "concrt140", "vcomp140", "vccorlib140", "mfc140")
BINARY = {".dll", ".pyd", ".exe"}
SYSTEM32 = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32"


def rva_to_offset(sections: list[tuple[int, int, int, int]], rva: int) -> int | None:
    for virtual_address, virtual_size, raw_pointer, raw_size in sections:
        if virtual_address <= rva < virtual_address + max(virtual_size, raw_size):
            return rva - virtual_address + raw_pointer
    return None


def read_cstring(data: bytes, offset: int) -> str:
    end = data.find(b"\0", offset)
    return data[offset:end].decode("ascii", "replace")


def imports(path: Path) -> set[str]:
    """Names of the DLLs a PE file imports, normal and delay-loaded."""
    data = path.read_bytes()
    if data[:2] != b"MZ":
        return set()
    pe = struct.unpack_from("<I", data, 0x3C)[0]
    if data[pe:pe + 4] != b"PE\0\0":
        return set()
    sections_count, optional_size = struct.unpack_from("<H12xH", data, pe + 6)
    optional = pe + 24
    magic = struct.unpack_from("<H", data, optional)[0]
    directories = optional + (112 if magic == 0x20B else 96)
    sections = []
    table = optional + optional_size
    for i in range(sections_count):
        vsize, vaddr, rsize, rptr = struct.unpack_from("<IIII", data, table + i * 40 + 8)
        sections.append((vaddr, vsize, rptr, rsize))
    names: set[str] = set()
    for index, size, name_at in ((1, 20, 12), (13, 32, 4)):
        rva = struct.unpack_from("<I", data, directories + index * 8)[0]
        offset = rva_to_offset(sections, rva) if rva else None
        while offset is not None and offset + size <= len(data):
            entry = data[offset:offset + size]
            if not any(entry):
                break
            name_rva = struct.unpack_from("<I", entry, name_at)[0]
            name_offset = rva_to_offset(sections, name_rva)
            if name_offset is not None:
                names.add(read_cstring(data, name_offset).lower())
            offset += size
    return names


def folder_sizes(root: Path) -> dict[Path, int]:
    sizes: dict[Path, int] = defaultdict(int)
    for path in root.rglob("*"):
        if path.is_file():
            sizes[path.relative_to(root).parts[0]] += path.stat().st_size
    return sizes


def main(runtime: Path) -> int:
    site = runtime / "Lib" / "site-packages"
    failed = False
    present = [name for name in FORBIDDEN if (site / name).exists()]
    files = [p for p in runtime.rglob("*") if p.name.lower() in FORBIDDEN_FILES]
    if present or files:
        print(f"Left-out parts found: {present + [str(p) for p in files]}", file=sys.stderr)
        failed = True

    binaries = [p for p in runtime.rglob("*") if p.suffix.lower() in BINARY and p.is_file()]
    bundled = defaultdict(list)
    for p in binaries:
        bundled[p.name.lower()].append(p)
    needs_redist: dict[str, list[str]] = defaultdict(list)
    from_system: set[str] = set()
    unresolved: dict[str, list[str]] = defaultdict(list)
    for binary in binaries:
        for dll in imports(binary):
            if dll.startswith(("api-ms-win-", "ext-ms-")):
                continue
            where = binary.relative_to(runtime).as_posix()
            if (binary.parent / dll).is_file() or (runtime / dll).is_file():
                continue
            if dll.startswith(VC_REDIST) and "-" not in dll:
                # Found elsewhere in the tree only works if that copy happens to be loaded first.
                needs_redist[dll].append(where)
            elif dll in bundled:
                continue
            elif (SYSTEM32 / dll).is_file():
                from_system.add(dll)
            else:
                unresolved[dll].append(where)

    print(f"{len(binaries)} binaries scanned")
    print("Windows DLLs used: " + ", ".join(sorted(from_system)))
    for dll, users in sorted(needs_redist.items()):
        elsewhere = ", ".join(p.relative_to(runtime).as_posix() for p in bundled.get(dll, [])) or "nowhere"
        print(f"NOT BESIDE {dll} (Visual C++ runtime; in the tree: {elsewhere}), imported by {len(users)}: "
              + ", ".join(users[:6]))
        failed = True
    for dll, users in sorted(unresolved.items()):
        print(f"not found anywhere: {dll}, imported by {', '.join(users[:4])}")

    sizes = sorted(folder_sizes(site).items(), key=lambda kv: kv[1], reverse=True)
    total = sum(p.stat().st_size for p in runtime.rglob("*") if p.is_file())
    print(f"runtime: {total / 1e6:.1f} MB, site-packages: {sum(s for _, s in sizes) / 1e6:.1f} MB")
    for name, size in sizes[:10]:
        print(f"  {size / 1e6:8.1f} MB  {name}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1])))
