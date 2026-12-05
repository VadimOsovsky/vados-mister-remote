"""Compose the NES Classic carousel from assets read from the owner's console."""

import ctypes as c
import json
import struct
from pathlib import Path


BGRA = 0x16362004  # SDL ARGB8888 on little-endian MiSTer
ARGB_OPAQUE = 0xFF000000
PNG_BGRA = 0x13
BLEND = 1
NO_BLEND = 0
NES_ASSETS = Path("usr/share/clover-ui/resources")
GAME_ASSETS = Path("var/squashfs/usr/share/games/nes/kachikachi")
GAME_ENTRIES = Path("usr/share/games/nes/kachikachi")
PNG_SIGNATURE = bytes.fromhex("89504e470d0a1a0a")
CARD_WIDTH = 164
CARD_PITCH = 171
CRT_SAFE_SCALE = 0.88


class Rect(c.Structure):
    _fields_ = [(name, c.c_int) for name in ("x", "y", "w", "h")]


class PngImage(c.Structure):
    _fields_ = [
        ("opaque", c.c_void_p),
        *((name, c.c_uint32) for name in (
            "version", "width", "height", "format", "flags", "colormap_entries", "warning_or_error"
        )),
        ("message", c.c_char * 64),
    ]


def bind(library, name, result, *arguments):
    function = getattr(library, name)
    function.restype = result
    function.argtypes = arguments
    return function


class Graphics:
    def __init__(self):
        sdl = c.CDLL("libSDL2-2.0.so.0")
        png = c.CDLL("libpng16.so.16")
        ptr, integer, uint = c.c_void_p, c.c_int, c.c_uint32
        rect, image = c.POINTER(Rect), c.POINTER(PngImage)
        self.create = bind(sdl, "SDL_CreateRGBSurfaceWithFormatFrom", ptr, ptr, integer, integer, integer, integer, uint)
        self.free = bind(sdl, "SDL_FreeSurface", None, ptr)
        self.error = bind(sdl, "SDL_GetError", c.c_char_p)
        self.fill = bind(sdl, "SDL_FillRect", integer, ptr, rect, uint)
        self.clip = bind(sdl, "SDL_SetClipRect", integer, ptr, rect)
        self.blit = bind(sdl, "SDL_UpperBlitScaled", integer, ptr, rect, ptr, rect)
        self.copy = bind(sdl, "SDL_UpperBlit", integer, ptr, rect, ptr, rect)
        self.blend = bind(sdl, "SDL_SetSurfaceBlendMode", integer, ptr, integer)
        self.alpha = bind(sdl, "SDL_SetSurfaceAlphaMod", integer, ptr, c.c_uint8)
        self.tint = bind(sdl, "SDL_SetSurfaceColorMod", integer, ptr, c.c_uint8, c.c_uint8, c.c_uint8)
        self.begin_png = bind(png, "png_image_begin_read_from_memory", integer, image, ptr, c.c_size_t)
        self.read_png = bind(png, "png_image_finish_read", integer, image, ptr, ptr, c.c_int32, ptr)
        self.free_png = bind(png, "png_image_free", None, image)

    def check(self, result):
        if result < 0:
            raise RuntimeError(self.error().decode())

    def decode(self, data):
        image = PngImage(version=1)
        try:
            if not self.begin_png(c.byref(image), c.c_char_p(data), len(data)):
                raise ValueError(image.message.decode())
            if not (0 < image.width <= 4096 and 0 < image.height <= 4096):
                raise ValueError("Invalid PNG dimensions")
            image.format = PNG_BGRA
            surface = Surface(self, image.width, image.height)
            if not self.read_png(c.byref(image), None, surface.pixels, 0, None):
                raise ValueError(image.message.decode())
            return surface
        finally:
            self.free_png(c.byref(image))

    def decode_cover(self, data):
        if data.startswith(PNG_SIGNATURE):
            return self.decode(data)
        if not data.startswith(b"\xff\xd8"):
            raise ValueError("Cover is neither PNG nor JPEG")

        jpeg = c.CDLL("libturbojpeg.so.0")
        ptr, integer, size = c.c_void_p, c.c_int, c.c_ulong
        out = c.POINTER(integer)
        init = bind(jpeg, "tjInitDecompress", ptr)
        destroy = bind(jpeg, "tjDestroy", integer, ptr)
        header = bind(jpeg, "tjDecompressHeader3", integer, ptr, ptr, size, out, out, out, out)
        decompress = bind(jpeg, "tjDecompress2", integer, ptr, ptr, size, ptr,
                          integer, integer, integer, integer, integer)
        decoder = init()
        if not decoder:
            raise ValueError("Could not initialize JPEG decoder")
        try:
            width, height, sampling, colorspace = (integer() for _ in range(4))
            source = c.c_char_p(data)
            if header(decoder, source, len(data), width, height, sampling, colorspace):
                raise ValueError("Invalid JPEG cover")
            if not (0 < width.value <= 4096 and 0 < height.value <= 4096):
                raise ValueError("Invalid JPEG dimensions")
            surface = Surface(self, width.value, height.value)
            if decompress(decoder, source, len(data), surface.pixels, width.value, width.value * 4, height.value, 8, 0):
                raise ValueError("Could not decode JPEG cover")
            return surface
        finally:
            destroy(decoder)


class Surface:
    def __init__(self, graphics, width, height):
        self.graphics = graphics
        self.width = width
        self.height = height
        self.pixels = c.create_string_buffer(width * height * 4)
        self.handle = graphics.create(self.pixels, width, height, 32, width * 4, BGRA)
        if not self.handle:
            raise RuntimeError(graphics.error().decode())

    def __del__(self):
        if self.handle:
            self.graphics.free(self.handle)


class Font:
    def __init__(self, graphics, path):
        data = path.read_bytes()
        start = data.index(b"BMF\x03") + 4
        end = data.index(PNG_SIGNATURE, start)
        self.surface = graphics.decode(data[end:])
        self.glyphs = {}
        while start + 5 <= end:
            kind, length = struct.unpack_from("<BI", data, start)
            start += 5
            if start + length > end:
                break
            if kind == 4:
                for code, x, y, w, h, dx, dy, advance, _, _ in struct.iter_unpack(
                    "<IHHHHhhhBB", data[start:start + length]
                ):
                    self.glyphs[chr(code)] = (x, y, w, h, dx, dy, advance)
            start += length
        if not self.glyphs:
            raise ValueError(f"No glyphs in {path}")

    def measure(self, text):
        fallback = self.glyphs["?"]
        return sum(self.glyphs.get(letter, fallback)[-1] for letter in text)


def desktop_entries(root):
    games = []
    for path in (root / GAME_ENTRIES).glob("*/*.desktop"):
        # Cover paths are derived from the bundled ID. Exec and Path in
        # the console's .desktop entries never drive the carousel.
        fields = {}
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            key, _, value = line.partition("=")
            if key in {"Code", "Name", "Players", "Simultaneous", "SortRawTitle"}:
                fields[key] = value
        if "Name" in fields and fields.get("Code") == path.stem:
            games.append(fields)
    return sorted(games, key=lambda game: game.get("SortRawTitle", game["Name"]).casefold())


class NesClassicCarousel:
    def __init__(self, root, width, height, collection=None):
        self.graphics = Graphics()
        self.width, self.height = width, height
        self.screen = Surface(self.graphics, width, height)
        self.filtered = Surface(self.graphics, width, height)
        assets = root / NES_ASSETS
        self.atlas = self.graphics.decode((assets / "sprites/nes.png").read_bytes())
        self.sprites = json.loads((assets / "sprites/nes.json").read_text())["sprites"]
        self.title_font = Font(self.graphics, assets / "fonts/nes/m.fnt")
        self.hud_font = Font(self.graphics, assets / "fonts/nes/s.fnt")
        self.games = desktop_entries(root) if collection is None else collection
        if not self.games:
            raise ValueError(f"No NES Classic game entries in {root}")
        self.covers = []
        self.thumbnails = []
        if collection is not None:
            from playroom_collection import load_cover

            self.initial = 0
            cache = root.parent / "playroom-cover-cache"
            for game in self.games:
                cover = load_cover(self.graphics, game["covers"], cache)
                self.covers.append(cover)
                self.thumbnails.append(cover)
            return
        self.initial = next((i for i, game in enumerate(self.games) if game["Name"] == "Excitebike"), 0)
        for game in self.games:
            code = game["Code"]
            folder = root / GAME_ASSETS / code
            self.covers.append(self.graphics.decode((folder / f"{code}.png").read_bytes()))
            self.thumbnails.append(self.graphics.decode((folder / f"{code}_small.png").read_bytes()))

    def rect(self, x, y, w, h):
        # Fit the 640×480 layout inside the CRT's visible area using the
        # same scale on both axes, then map it to the native raster.
        inset = (1 - CRT_SAFE_SCALE) / 2
        hx = lambda value: round((inset + value * CRT_SAFE_SCALE / 640) * self.width)
        hy = lambda value: round((inset + value * CRT_SAFE_SCALE / 480) * self.height)
        return Rect(hx(x), hy(y), hx(x + w) - hx(x), hy(y + h) - hy(y))

    def fill(self, x, y, w, h, rgb):
        self.graphics.check(self.graphics.fill(
            self.screen.handle, c.byref(self.rect(x, y, w, h)), ARGB_OPAQUE | rgb
        ))

    def blit(self, source, area, x, y, w, h):
        self.graphics.check(self.graphics.blit(
            source.handle, c.byref(Rect(*area)), self.screen.handle, c.byref(self.rect(x, y, w, h))
        ))

    def sprite_height(self, name, width):
        _, _, source_width, source_height = self.sprites[name + ".png"]["textureFrame"]
        return width * source_height / source_width

    def sprite(self, name, x, y, width):
        area = self.sprites[name + ".png"]["textureFrame"]
        self.blit(self.atlas, area, x, y, width, self.sprite_height(name, width))

    def cover(self, image, x, y, w, h):
        if image is None:
            return
        factor = min(w / image.width, h / image.height)
        sw, sh = image.width * factor, image.height * factor
        self.blit(image, (0, 0, image.width, image.height), x + (w - sw) / 2, y + (h - sh) / 2, sw, sh)

    def text(self, font, text, x, center_y, scale=1, rgb=(255, 255, 255)):
        self.graphics.check(self.graphics.tint(font.surface.handle, *rgb))
        fallback = font.glyphs["?"]
        glyphs = [font.glyphs.get(letter, fallback) for letter in text]
        top = min(dy for _, _, w, h, _, dy, _ in glyphs if w and h)
        bottom = max(dy + h for _, _, w, h, _, dy, _ in glyphs if w and h)
        y = center_y - (top + bottom) * scale / 2
        for sx, sy, w, h, dx, dy, advance in glyphs:
            if w and h:
                self.blit(font.surface, (sx, sy, w, h), x + dx * scale, y + dy * scale, w * scale, h * scale)
            x += advance * scale

    def panel(self, name, y):
        x, source_y, width, height = self.sprites[name + ".png"]["textureFrame"]
        # Keep both ends at 2× and remove only the plain middle of the
        # widescreen strip. The logo, vents and black stripe retain their shape.
        left, right = 190, 130
        self.blit(self.atlas, (x, source_y, left, height), 0, y, left * 2, height * 2)
        self.blit(self.atlas, (x + width - right, source_y, right, height), left * 2, y, right * 2, height * 2)

    def game_card(self, index, active, x):
        y = 151
        card = "game_card_active" if active else "game_card"
        height = self.sprite_height(card, CARD_WIDTH)
        if active:
            self.fill(x - 3, y - 1, CARD_WIDTH + 6, height + 2, 0x0BFFFF)
            self.fill(x - 1, y - 3, CARD_WIDTH + 2, height + 6, 0x0BFFFF)
        self.sprite(card, x, y, CARD_WIDTH)
        self.cover(self.covers[index], x + 7, y + 5, CARD_WIDTH - 14, height * 0.75)
        variant = "_active" if active else ""
        badge_center = y + height - 23
        for slot in range(4):
            self.sprite("icon_Resume_off" + variant, x + 16 + slot * 16, badge_center - 6, 12)
        game = self.games[index]
        icon = "icon_1P"
        if game.get("Players") == "2":
            icon = "icon_2P_simultaneous" if game.get("Simultaneous") == "1" else "icon_1P-2P"
        self.sprite(icon + variant, x + CARD_WIDTH - 48, badge_center - 11, 38)

    def hud(self):
        items = (
            ("icon_direction_up_light", 18, "Меню"),
            ("icon_direction_down_light", 18, "Точки приостановки"),
            ("icon_select_light", 54, "Сортировать"),
            ("icon_start_light", 47, "Начать игру"),
        )
        scale, gap, padding, center_y = 0.91, 15, 5, 407
        widths = [width + padding + self.hud_font.measure(label) * scale for _, width, label in items]
        line_width = sum(widths) + gap * (len(items) - 1)
        fit = min(1.0, 568 / line_width)
        x = (640 - line_width * fit) / 2
        for (icon, width, label), item_width in zip(items, widths):
            width *= fit
            self.sprite(icon, x, center_y - self.sprite_height(icon, width) / 2, width)
            self.text(self.hud_font, label, x + width + padding * fit, center_y, scale * fit, (255, 56, 20))
            x += (item_width + gap) * fit

    def filter_fields(self):
        # 1/4 previous row, 1/2 current row, 1/4 next row. SDL blends
        # whole rows in native code. Keep the two edge rows as drawn.
        graphics = self.graphics
        scene, target = self.screen.handle, self.filtered.handle
        graphics.check(graphics.blend(scene, NO_BLEND))
        graphics.check(graphics.copy(scene, None, target, None))
        graphics.check(graphics.blend(scene, BLEND))
        for row, alpha in ((0, 85), (2, 64)):
            graphics.check(graphics.alpha(scene, alpha))
            graphics.check(graphics.copy(
                scene, c.byref(Rect(0, row, self.width, self.height - 2)),
                target, c.byref(Rect(0, 1, self.width, self.height - 2))
            ))
        graphics.check(graphics.alpha(scene, 255))
        return self.filtered.pixels.raw

    def render(self, selected, status=None):
        screen = self.screen.handle
        self.graphics.clip(screen, None)
        self.graphics.check(self.graphics.fill(screen, None, ARGB_OPAQUE))
        self.graphics.clip(screen, c.byref(self.rect(0, 0, 640, 480)))
        self.fill(0, 0, 640, 480, 0x00153D)
        self.panel("menubar_U", -18)
        self.panel("menubar_L", 420)
        icons = ("btn_display", "btn_option", "btn_language", "btn_copyright", "manual")
        for index, icon in enumerate(icons):
            self.sprite(icon, 320 + (index - 2) * 64 - 24, 13, 48)

        self.sprite("caption_title", 24, 100, 592)
        title = self.games[selected]["Name"]
        title_width = self.title_font.measure(title)
        scale = min(1.0, 554 / max(1, title_width))
        self.text(self.title_font, title, (640 - title_width * scale) / 2, 119, scale)

        anchor = min(max(selected, 1), len(self.games) - 2) if len(self.games) > 2 else selected
        for index in range(max(0, anchor - 2), min(len(self.games), anchor + 3)):
            self.game_card(index, index == selected, (640 - CARD_WIDTH) / 2 + (index - anchor) * CARD_PITCH)

        step = min(18, 540 / len(self.thumbnails))
        first_x = (640 - step * len(self.thumbnails)) / 2
        marker = min(step, 18)
        self.sprite("curor_thumbnail_1", first_x + step * selected + (step - marker) / 2, 337, marker)
        for index, image in enumerate(self.thumbnails):
            self.cover(image, first_x + step * index, 351, step - 1, 27)
        if status:
            width = self.hud_font.measure(status)
            self.text(self.hud_font, status, (640 - width) / 2, 407, rgb=(255, 85, 44))
        else:
            self.hud()
        return self.filter_fields() if self.height == 480 else self.screen.pixels.raw
