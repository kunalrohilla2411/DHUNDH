"""Build locally with uv and Python 3.12. No AWS calls."""
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parents[1]
output = root / "dhundh-backend.zip"
sources = ("main.py", "accounts.py", "engine.py", "providers.py", "storage.py", "data/nh.json")

with TemporaryDirectory() as temp:
    deps = Path(temp) / "deps"
    run([
        "uv", "pip", "install", "--target", str(deps), "--link-mode", "copy",
        "--python-version", "3.12", "--python-platform", "x86_64-manylinux_2_34",
        "--only-binary", ":all:", "-r", str(root / "backend/requirements.txt"),
        "-c", str(root / "infrastructure/lambda-requirements.txt"),
    ], check=True)
    with ZipFile(output, "w", ZIP_DEFLATED) as archive:
        for name in sources:
            archive.write(root / "backend/app" / name, "app/" + name)
        for path in sorted(deps.rglob("*")):
            rel = path.relative_to(deps)
            if not path.is_file() or rel.parts[0] == "bin" or "__pycache__" in rel.parts:
                continue
            if path.name in {".lock", "uv_cache.json", "direct_url.json"}:
                continue
            if path.name.startswith(".env") or path.suffix in {".db", ".pyc", ".exe", ".pyd", ".key"}:
                raise ValueError(rel)
            archive.write(path, rel.as_posix())

with ZipFile(output) as archive:
    assert archive.testzip() is None
    assert sum(i.file_size for i in archive.infolist()) < 250 * 1024**2
    native = [n for n in archive.namelist() if ".so" in Path(n).suffixes]
    assert any("pydantic_core.cpython-312" in n for n in native)
    for name in native:
        header = archive.read(name)[:20]
        assert header.startswith(b"\x7fELF\x02\x01") and header[18:] == b"\x3e\x00", name
    print(output, output.stat().st_size, "bytes;", len(native), "Linux x86_64 libraries")
