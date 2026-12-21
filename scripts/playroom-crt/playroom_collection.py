"""Read the Playroom NES collection and hand launches to the local Zaparoo service."""

import hashlib
import json
import re
import ssl
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen


MEDIA = Path("/media")
SD = MEDIA / "fat"
STATE = SD / "playroom-data/state.json"
CATALOG = SD / "remote/launchbox/nes.json"
CA_BUNDLE = SD / "linux/playroom-caddy/ca-bundle.pem"
ARTWORK_PREFIX = "/api/playroom/artwork/"
ZAPAROO_API = "http://127.0.0.1:7497/api/v0.1"
CONSOLE = "nes_ntsc"
REGIONS = ("North America", "United States", "Canada", "World")
PNG = bytes.fromhex("89504e470d0a1a0a")
MAX_COVER_BYTES = 2 * 1024 * 1024


def stored(values, key, default):
    try:
        return json.loads(values[key])
    except (KeyError, TypeError, ValueError):
        return default


def cover_sources(metadata, overrides, language):
    localized = overrides.get("artworkByLanguage", {}).get(language, {})
    sources = []
    for fields in (localized, overrides):
        sources.extend(fields.get(key) for key in ("boxFrontPreviewUrl", "boxFrontUrl"))
    images = metadata.get("images", {})
    for region in dict.fromkeys((*REGIONS, *images)):
        file = images.get(region, {}).get("front")
        if file:
            url = "https://images.launchbox-app.com/" + quote(file)
            sources.append("https://wsrv.nl/?url=" + quote(url, safe="") + "&w=185&h=245&fit=inside&output=png")
            break
    return tuple(dict.fromkeys(url.strip() for url in sources if isinstance(url, str) and url.strip()))


def read_collection():
    values = json.loads(STATE.read_text(encoding="utf-8"))["values"]
    ids = stored(values, f"collection_{CONSOLE}", [])
    games = {str(game["id"]): game for game in json.loads(CATALOG.read_text(encoding="utf-8"))}
    for game in stored(values, f"custom_games_{CONSOLE}", []):
        games[str(game["id"])] = game
    paths = stored(values, "rom_mappings", {})
    language = values.get("shelf_language_" + CONSOLE)
    result = []
    for game_id in dict.fromkeys(map(str, ids)):
        key = f"{game_id}_{CONSOLE}"
        metadata = games.get(game_id, {})
        overrides = stored(values, "game_overrides_" + key, {})
        versions = stored(values, "game_rom_versions_" + key, {})
        selected = next((
            item for item in versions.get("translations", [])
            if item.get("path") and isinstance(item.get("language"), str)
            and (item["path"] == versions.get("selected") if not language
                 else language != "original" and item["language"] == language)
        ), {})
        path = selected.get("path") or paths.get(key)
        title = selected.get("title") or overrides.get("title") or metadata.get("title") or (Path(path).stem if path else game_id)
        result.append({
            "Code": game_id, "Name": title, "Players": str(metadata.get("maxPlayers", "1")),
            "path": path, "covers": cover_sources(metadata, overrides, selected.get("language", "original")),
        })
    return result


def read_cover(source):
    if source.startswith(ARTWORK_PREFIX):
        name = source.removeprefix(ARTWORK_PREFIX)
        if not re.fullmatch(r"[a-f0-9]{64}\.webp", name):
            raise ValueError("Invalid Playroom artwork reference")
        return (STATE.parent / "artwork" / name).read_bytes()
    url = urlsplit(source)
    if url.scheme != "https" or not url.hostname or url.username or url.password:
        raise ValueError("Expected an HTTPS cover URL")
    context = ssl.create_default_context(cafile=str(CA_BUNDLE) if CA_BUNDLE.is_file() else None)
    with urlopen(source, context=context, timeout=3.0) as response:
        return response.read(MAX_COVER_BYTES + 1)


def load_cover(graphics, sources, cache):
    cache.mkdir(exist_ok=True)
    for source in sources:
        file = cache / hashlib.sha256(source.encode()).hexdigest()
        try:
            data = file.read_bytes() if file.is_file() else read_cover(source)
            if not 0 < len(data) <= MAX_COVER_BYTES:
                raise ValueError("Invalid cover size")
            image = graphics.decode_cover(data)
            if not file.exists():
                temporary = file.with_suffix(".new")
                temporary.write_bytes(data)
                temporary.replace(file)
            return image
        except (OSError, ValueError) as error:
            print(f"Cover unavailable: {error}", flush=True)
    return None


def launch_path(value):
    if not isinstance(value, str) or not value.strip() or any(ch in value for ch in "\0\r\n"):
        raise ValueError("No ROM linked to this game")
    path = Path(value.replace("\\", "/"))
    if not path.is_absolute():
        path = SD / path
    path = path.resolve()
    if not path.is_relative_to(MEDIA) or path.suffix.casefold() not in {".nes", ".unf", ".unif", ".zip"}:
        raise ValueError("Invalid NES ROM path")
    if not path.is_file() and not any(
        parent.suffix.casefold() == ".zip" and parent.is_file() for parent in path.parents
    ):
        raise ValueError("ROM file is missing")
    return str(path)


def zaparoo_request(method, params=None, timeout=2):
    payload = {"jsonrpc": "2.0", "id": 1, "method": method}
    if params is not None:
        payload["params"] = params
    request = Request(ZAPAROO_API, data=json.dumps(payload).encode(),
                      headers={"Content-Type": "application/json"}, method="POST")
    with urlopen(request, timeout=timeout) as response:
        reply = json.load(response)
    if reply.get("error"):
        raise RuntimeError(reply["error"].get("message", "Zaparoo rejected the request"))
    if reply.get("id") != 1 or "result" not in reply:
        raise RuntimeError("Unexpected response from Zaparoo")
    return reply["result"]


def active_rom():
    media = zaparoo_request("media.active")
    return media.get("mediaPath") if isinstance(media, dict) else None


def launch_game(path):
    # Match the NES NTSC MGL profile used by Playroom's collection launcher.
    mgl = ET.Element("mistergamedescription")
    ET.SubElement(mgl, "rbf").text = "_Console/NES"
    ET.SubElement(mgl, "option", name="System Type", value="NTSC")
    ET.SubElement(mgl, "file", delay="2", type="f", index="0", path=path)
    content = ET.tostring(mgl, encoding="unicode")
    escapes = {"\r": "r", "\n": "n", "\t": "t"}
    content = re.sub(r'[\^"|\[\]\r\n\t]', lambda match: "^" + escapes.get(match[0], match[0]), content)
    zaparoo_request("launch", {"text": f'**mister.mgl:"{content}"'}, timeout=10)
