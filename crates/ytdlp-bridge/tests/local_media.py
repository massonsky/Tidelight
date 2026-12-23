"""Run after cargo build --examples. Serves generated audio on loopback only."""
import functools
import http.server
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading

examples = Path(os.environ.get("CARGO_TARGET_DIR", "target")).resolve() / "debug" / "examples"


def run(*args, **kwargs):
    return subprocess.check_output(args, text=True, timeout=45, **kwargs).strip()


with tempfile.TemporaryDirectory() as temp:
    root = Path(temp)
    source = root / "tone.m4a"
    run("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=900:duration=2",
        "-c:a", "aac", source)
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=temp)
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/tone.m4a"
        try:
            print(run(examples / "probe", url, cwd=temp))
            original = Path(run(examples / "save_audio", url, cwd=temp))
            assert original.suffix == ".m4a" and original.read_bytes() == source.read_bytes()
            mp3 = Path(run(examples / "save_mp3", url, cwd=temp))
            assert mp3.suffix == ".mp3" and mp3.is_absolute()
            data = json.loads(run("ffprobe", "-v", "error", "-show_format", "-show_streams",
                                  "-of", "json", mp3))
            assert data["streams"][0]["codec_name"] == "mp3"
            assert abs(float(data["format"]["duration"]) - 2) < .2
            assert data["format"]["tags"]["title"] == "tone"
            assert set((root / "music").iterdir()) == {original, mp3}
            print("Audio, MP3, duration, tags and cleanup OK")
        finally:
            server.shutdown()
