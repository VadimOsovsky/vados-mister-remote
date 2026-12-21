"""Minimal SPA-aware HTTP server for MiSTer.

Serves static files normally. For paths that don't match a file,
serves index.html so the client-side router can handle them.
"""

import errno
import http.server
import fcntl
import hashlib
import json
import os
import re
import sys
import tempfile
import termios
import threading
import time
import zipfile
import zlib
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, urlopen


STATE_ROUTE = "/api/playroom/state"
NES_VIDEO_ROUTE = "/api/playroom/nes-video"
NES_CONFIG = Path("/media/fat/config/NES.CFG")
NES_VIDEO_LOCK = threading.Lock()
NES_FILTER_BITS = {"rgb": 0x00, "av": 0x02}
ARTWORK_ROUTE = "/api/playroom/artwork"
ARTWORK_PATH = re.compile(ARTWORK_ROUTE + r"/([a-f0-9]{64}\.webp)")
MAX_ARTWORK_BYTES = 12 * 1024 * 1024
PAGES_ORIGIN = "https://vadimosovsky.github.io"
STATE_LOCK = threading.Lock()
MAX_STATE_BYTES = 4 * 1024 * 1024
CHEATS_ROUTE = "/api/playroom/cheats"
CHEATS_LOCK = threading.Lock()
MEDIA_ROOT = Path("/media")
ACTIVE_GAME = Path("/tmp/ACTIVEGAME")
MAX_NES_BYTES = 64 * 1024 * 1024


def read_nes_config():
    with NES_CONFIG.open("rb") as stream:
        data = stream.read(17)
    if len(data) != 16:
        raise ValueError("Invalid NES.CFG size")
    return data


def write_verified(path, data, original=None):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temporary = Path(stream.name)
        try:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
            stream.close()
            if temporary.read_bytes() != data:
                raise OSError("Temporary file verification failed")
            # The core can also save its own settings while Playroom is running.
            if original is not None and read_nes_config() != original:
                raise OSError("NES.CFG changed during update")
            os.replace(temporary, path)
            if path.read_bytes() != data:
                raise OSError("File verification failed")
        finally:
            temporary.unlink(missing_ok=True)


def nes_video(mode=None):
    with NES_VIDEO_LOCK:
        original = read_nes_config()
        if mode is None:
            # Premium TV also appears as AV. Reading must never normalize it.
            return {0: "rgb", 2: "av", 4: "av"}[original[10] & 0x06]
        updated = bytearray(original)
        updated[10] = (updated[10] & 0xF9) | NES_FILTER_BITS[mode]
        if updated != original:
            backup = NES_CONFIG.with_suffix(".CFG.playroom.bak")
            if not backup.exists():
                write_verified(backup, original)
            elif backup.stat().st_size != 16:
                raise ValueError("Invalid NES backup")
            write_verified(NES_CONFIG, updated, original)
        return mode


def nes_rom_path(value):
    if not isinstance(value, str) or len(value) > 1024 or any(c in value for c in "\0\r\n\\"):
        raise ValueError("Invalid ROM path")
    path = Path(value)
    if ".." in path.parts or path.suffix.lower() != ".nes":
        raise ValueError("Choose a .nes ROM to use cheats.")
    if not path.is_absolute():
        path = MEDIA_ROOT / "fat" / path
    if not path.resolve().is_relative_to(MEDIA_ROOT):
        raise ValueError("Invalid ROM path")
    return path


def rom_checksum(rom):
    for parent in rom.parents:
        if parent.suffix.lower() == ".zip" and parent.is_file():
            with zipfile.ZipFile(parent) as archive:
                name = rom.relative_to(parent).as_posix()
                # MiSTer opens ZIP members with miniz's case-insensitive lookup.
                entry = next((item for item in archive.infolist() if item.filename.lower() == name.lower()), None)
                if entry is None:
                    raise FileNotFoundError(name)
                if entry.file_size > MAX_NES_BYTES:
                    raise ValueError("ROM is too large.")
                return checksum_stream(archive.open(entry), entry.file_size)
    return checksum_stream(rom.open("rb"), rom.stat().st_size)


def checksum_stream(stream, size):
    with stream:
        if size > MAX_NES_BYTES:
            raise ValueError("ROM is too large.")
        stream.read(size & 1023)
        crc = 0
        for chunk in iter(lambda: stream.read(65536), b""):
            crc = zlib.crc32(chunk, crc)
        return f"{crc:08X}"


def find_cheat_archive(rom):
    folder = MEDIA_ROOT / "fat" / "cheats" / "NES"
    candidates = [folder / rom.with_suffix(".zip").name]
    if ".zip" not in str(rom).lower():
        candidates.insert(0, rom.with_suffix(".zip"))
    for path in candidates:
        if path.is_file() and zipfile.is_zipfile(path):
            return path
    if not folder.is_dir():
        return None
    try:
        crc = rom_checksum(rom)
    except FileNotFoundError:
        return None
    if crc == "00000000":
        return None
    # Main uses the first regular file with this CRC in directory order.
    with os.scandir(folder) as archives:
        for archive in archives:
            if archive.name.upper().endswith(f"[{crc}].ZIP") and archive.is_file(follow_symlinks=False):
                path = Path(archive.path)
                return path if zipfile.is_zipfile(path) else None
    return None


def cheat_entries(rom):
    path = find_cheat_archive(rom)
    if path is None:
        return {}
    with zipfile.ZipFile(path) as archive:
        return {
            entry.filename: entry.file_size // 16
            for entry in archive.infolist()
            if entry.filename.lower().endswith(".gg")
            and len(entry.filename.encode()) < 256
            and entry.filename == entry.filename.strip()
            and not any(c in entry.filename for c in "\0\r\n")
            and 0 < entry.file_size <= 32 * 16 and entry.file_size % 16 == 0
        }


def supports_cheats():
    for executable in Path("/proc").glob("[0-9]*/exe"):
        try:
            if executable.readlink().name in {"MiSTer", "MiSTer_Zaparoo"}:
                if b"zaparoo_cheat" in executable.read_bytes():
                    return True
        except OSError:
            pass
    return False


def active_game_revision():
    try:
        return str(ACTIVE_GAME.stat().st_mtime_ns)
    except FileNotFoundError:
        return ""


def active_nes_rom():
    try:
        active = ACTIVE_GAME.read_text().strip()
        if not active.lower().endswith(".mgl"):
            return nes_rom_path(active).resolve() if active.lower().endswith(".nes") else None

        request = Request(
            "http://127.0.0.1:7497/api/v0.1",
            data=b'{"jsonrpc":"2.0","id":1,"method":"media.active"}',
            headers={"Content-Type": "application/json"},
        )
        with urlopen(request, timeout=1) as response:
            reply = json.load(response)
        if not isinstance(reply, dict):
            return None
        media = reply.get("result")
        if not isinstance(media, dict) or media.get("systemId") != "NES":
            return None
        return nes_rom_path(media.get("mediaPath")).resolve()
    except (OSError, ValueError, KeyError, TypeError):
        return None


def read_state():
    try:
        return json.loads(state_path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {"revision": 0, "values": {}}


class SPAHandler(http.server.SimpleHTTPRequestHandler):
    def do_POST(self):
        if self.path == ARTWORK_ROUTE:
            return self.upload_artwork()
        if self.path != CHEATS_ROUTE:
            return self.send_error(404)
        if self.headers.get("Origin") not in {"http://" + self.headers.get("Host", ""), PAGES_ORIGIN}:
            return self.send_error(403)
        if self.headers.get_content_type() != "application/json":
            return self.send_error(415)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 16384:
                return self.send_error(413)
            request = json.loads(self.rfile.read(length))
            rom = nes_rom_path(request["rom"])
            names = request["names"]
            previous = request["previous"]
            if not isinstance(previous, str):
                raise ValueError("Invalid launch revision.")
            if not isinstance(names, list) or not 0 < len(names) <= 32 or not all(isinstance(n, str) for n in names):
                raise ValueError("Invalid cheat selection.")
            with CHEATS_LOCK:
                revision = active_game_revision()
                if (not revision or revision == previous or active_nes_rom() != rom.resolve()
                        or active_game_revision() != revision):
                    return self.send_json(425, {"error": "The selected ROM is not active on MiSTer."})
                entries = cheat_entries(rom)
                if len(set(names)) != len(names) or any(n not in entries for n in names):
                    raise ValueError("Cheat list changed. Reopen the Cheats tab.")
                if sum(entries[n] for n in names) > 32:
                    raise ValueError("The NES core supports up to 32 codes.")
                if not supports_cheats():
                    return self.send_json(409, {"error": "Start MiSTer with Zaparoo Main to apply cheats."})
                try:
                    fd = os.open("/dev/MiSTer_cmd", os.O_WRONLY | os.O_NONBLOCK)
                except OSError as error:
                    if error.errno in {errno.ENOENT, errno.ENXIO}:
                        return self.send_json(425, {"error": "MiSTer is still opening its command interface."})
                    raise
                try:
                    for name in names:
                        # MiSTer can read adjacent FIFO writes as one command.
                        pending = bytearray(4)
                        deadline = time.monotonic() + 1
                        while True:
                            fcntl.ioctl(fd, termios.FIONREAD, pending)
                            if int.from_bytes(pending, sys.byteorder) == 0:
                                break
                            if time.monotonic() >= deadline:
                                raise TimeoutError("MiSTer command queue did not drain")
                            time.sleep(0.01)
                        if active_game_revision() != revision:
                            return self.send_json(409, {"error": "The active ROM changed before cheats could be applied."})
                        os.write(fd, f"zaparoo_cheat on {name}\n".encode())
                finally:
                    os.close(fd)
        except (ValueError, KeyError, TypeError) as error:
            return self.send_json(400, {"error": str(error)})
        except (OSError, zipfile.BadZipFile) as error:
            self.log_error("Could not send cheats: %s", error)
            return self.send_json(503, {"error": "MiSTer could not receive the selected cheats."})
        return self.send_json(200, {"queued": True})

    def upload_artwork(self):
        if self.headers.get("Origin") not in {"http://" + self.headers.get("Host", ""), PAGES_ORIGIN}:
            return self.send_error(403)
        if self.headers.get_content_type() != "image/webp":
            return self.send_error(415)
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self.send_error(400)
        if not 20 <= length <= MAX_ARTWORK_BYTES:
            return self.send_error(413)

        try:
            self.connection.settimeout(20)
            image = self.rfile.read(length)
            if (len(image) != length or image[:4] != b"RIFF"
                    or int.from_bytes(image[4:8], "little") != length - 8
                    or image[8:16] not in {b"WEBPVP8 ", b"WEBPVP8L", b"WEBPVP8X"}):
                return self.send_error(400)
            name = hashlib.sha256(image).hexdigest() + ".webp"
            artwork_dir = state_path.parent / "artwork"
            artwork_dir.mkdir(parents=True, exist_ok=True)
            path = artwork_dir / name
            if not path.is_file():
                with tempfile.NamedTemporaryFile(dir=artwork_dir, delete=False) as stream:
                    temporary = Path(stream.name)
                    try:
                        stream.write(image)
                        stream.flush()
                        os.fsync(stream.fileno())
                        stream.close()
                        os.replace(temporary, path)
                    finally:
                        temporary.unlink(missing_ok=True)
        except OSError as error:
            self.log_error("Could not save cover: %s", error)
            return self.send_error(503)
        return self.send_json(200, {"path": f"{ARTWORK_ROUTE}/{name}"})

    def is_versioned_asset(self):
        return bool(re.fullmatch(r"/assets/[^/]+-[A-Za-z0-9_-]{8,}\.[^/]+", urlsplit(self.path).path))

    def end_headers(self, *, cache_artwork_preview=False):
        # HTML, metadata and worker scripts keep stable URLs across releases.
        policy = "public, max-age=31536000, immutable" if self.is_versioned_asset() else "no-store"
        if cache_artwork_preview:
            policy = "private, max-age=31536000, immutable"
        self.send_header("Cache-Control", policy)
        path = urlsplit(self.path).path
        if path in (STATE_ROUTE, NES_VIDEO_ROUTE, ARTWORK_ROUTE) or ARTWORK_PATH.fullmatch(path):
            self.send_header("Vary", "Origin")
            if self.headers.get("Origin") == PAGES_ORIGIN:
                self.send_header("Access-Control-Allow-Origin", PAGES_ORIGIN)
        if ARTWORK_PATH.fullmatch(path):
            self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def send_head(self):
        request = urlsplit(self.path)
        path = request.path
        match = ARTWORK_PATH.fullmatch(path)
        if match:
            try:
                stream = (state_path.parent / "artwork" / match[1]).open("rb")
            except OSError:
                self.send_error(404)
                return None
            self.send_response(200)
            self.send_header("Content-Type", "image/webp")
            self.send_header("Content-Length", str(os.fstat(stream.fileno()).st_size))
            self.end_headers(cache_artwork_preview=request.query == "collection-cover=1")
            return stream
        if path == ARTWORK_ROUTE or path.startswith(ARTWORK_ROUTE + "/"):
            self.send_error(404)
            return None
        if not self.is_versioned_asset():
            # Old clients may still send validators for a previously cached shell.
            for header in ("If-Modified-Since", "If-None-Match"):
                if header in self.headers:
                    del self.headers[header]
        return super().send_head()

    def send_json(self, status, data):
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        methods = {STATE_ROUTE: {"GET", "PUT"}, NES_VIDEO_ROUTE: {"GET", "PUT"}, ARTWORK_ROUTE: {"POST"}}
        if self.path not in methods:
            return self.send_error(404)
        if self.headers.get("Origin") != PAGES_ORIGIN:
            return self.send_error(403)
        if self.headers.get("Access-Control-Request-Method") not in methods[self.path]:
            return self.send_error(405)
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", ", ".join(sorted(methods[self.path])))
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def handle_nes_video(self, mode=None):
        try:
            current = nes_video(mode)
        except (OSError, ValueError, KeyError) as error:
            self.log_error("NES video unavailable: %s", error)
            return self.send_json(503, {"error": "NES video unavailable"})
        return self.send_json(200, {"mode": current})

    def do_PUT(self):
        if self.path not in (STATE_ROUTE, NES_VIDEO_ROUTE):
            return self.send_error(404)

        origin = self.headers.get("Origin")
        local_origin = "http://" + self.headers.get("Host", "")
        if origin and origin not in {local_origin, PAGES_ORIGIN}:
            return self.send_error(403)
        if self.headers.get_content_type() != "application/json":
            return self.send_error(415)

        try:
            length = int(self.headers.get("Content-Length", "0"))
            limit = 128 if self.path == NES_VIDEO_ROUTE else MAX_STATE_BYTES
            if not 0 < length <= limit:
                return self.send_error(413)
            update = json.loads(self.rfile.read(length))
            if self.path == NES_VIDEO_ROUTE:
                if not isinstance(update, dict) or set(update) != {"mode"} or update["mode"] not in NES_FILTER_BITS:
                    return self.send_error(400)
                return self.handle_nes_video(update["mode"])
            revision = update["revision"]
            values = update["values"]
            if type(revision) is not int or not isinstance(values, dict):
                raise ValueError()
            if not all(isinstance(value, str) for value in values.values()):
                raise ValueError()
        except (ValueError, KeyError, TypeError):
            return self.send_error(400)

        try:
            with STATE_LOCK:
                current = read_state()
                if values == current["values"] and current["revision"] > 0:
                    result = current
                elif revision != current["revision"]:
                    result = None
                else:
                    result = {"revision": revision + 1, "values": values}
                    state_path.parent.mkdir(parents=True, exist_ok=True)
                    temporary = state_path.with_suffix(".tmp")
                    with temporary.open("w", encoding="utf-8") as stream:
                        json.dump(result, stream)
                        stream.flush()
                        os.fsync(stream.fileno())
                    os.replace(temporary, state_path)
        except (OSError, ValueError):
            return self.send_error(500)
        if result is None:
            return self.send_json(409, {"error": "Shared data has changed"})
        return self.send_json(200, result)

    def do_GET(self):
        request = urlsplit(self.path)
        if request.path == NES_VIDEO_ROUTE:
            return self.handle_nes_video()
        if request.path == ARTWORK_ROUTE or request.path.startswith(ARTWORK_ROUTE + "/"):
            return super().do_GET()
        if request.path == CHEATS_ROUTE:
            query = parse_qs(request.query)
            try:
                rom = nes_rom_path(query.get("rom", [""])[0])
                entries = cheat_entries(rom)
                return self.send_json(200, {
                    "supported": supports_cheats(),
                    "revision": active_game_revision(),
                    "entries": [{"id": name, "codes": entries[name]} for name in sorted(entries, key=str.casefold)],
                })
            except ValueError as error:
                return self.send_json(400, {"error": str(error)})
            except (OSError, zipfile.BadZipFile):
                return self.send_json(503, {"error": "Could not read the MiSTer cheat archive."})
        if request.path == "/api/playroom/save-state":
            query = parse_qs(request.query)
            core = query.get("core", [""])[0]
            game = query.get("game", [""])[0]
            slot = query.get("slot", [""])[0]
            if core not in {"NES", "FDS", "PSX"} or slot not in {"1", "2", "3", "4"}:
                return self.send_error(400)
            if not game or game in {".", ".."} or any(c in game for c in "/\\\0"):
                return self.send_error(400)
            path = Path("/media/fat/savestates") / core / f"{game}_{slot}.ss"
            try:
                info = path.stat()
                version = str(info.st_mtime_ns) if info.st_size > 0 else None
            except FileNotFoundError:
                version = None
            except OSError:
                return self.send_error(500)
            return self.send_json(200, {"version": version})

        if request.path == STATE_ROUTE:
            try:
                with STATE_LOCK:
                    state = read_state()
            except (OSError, ValueError):
                return self.send_error(500)
            return self.send_json(200, state)

        # Build the filesystem path for the request
        path = self.translate_path(self.path)

        # If the path exists as a file, serve it normally
        if os.path.isfile(path):
            return super().do_GET()

        # If it's a directory with index.html, serve normally
        if os.path.isdir(path) and os.path.isfile(os.path.join(path, "index.html")):
            return super().do_GET()

        # Missing assets should still return 404.
        if os.path.splitext(path)[1]:
            return super().do_GET()

        self.path = "/index.html"
        return super().do_GET()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8183
    directory = sys.argv[2] if len(sys.argv) > 2 else "."
    # Keep the data next to the deployment directory so uploads never erase it.
    state_path = Path(directory).resolve().parent / "playroom-data" / "state.json"

    os.chdir(directory)
    server = http.server.ThreadingHTTPServer(("", port), SPAHandler)
    print(f"SPA server on port {port}, serving {directory}")
    server.serve_forever()
