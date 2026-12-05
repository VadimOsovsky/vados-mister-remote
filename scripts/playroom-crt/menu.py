#!/usr/bin/env python3
"""Playroom's static carousel on the Zaparoo Menu core's native NTSC output."""

import argparse
import ctypes
import errno
import fcntl
import mmap
import os
import select
import signal
import stat
import struct
import subprocess
import tempfile
import time
from contextlib import ExitStack, contextmanager
from pathlib import Path
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parent
CORE_NAME = Path("/tmp/CORENAME")
ZAPAROO_MAIN = b"/media/fat/zaparoo/MiSTer_Zaparoo"
ZAPAROO_MENU = b"zaparoo/menu_zaparoo.rbf"
MISTER_COMMAND = Path("/dev/MiSTer_cmd")
KIOSK_SETTINGS = Path("/media/fat/config/zaparoo_settings.bin")
PAD_NAMES = {"Famicom Mini Pad 1", "Famicom Mini Pad 2"}
EVENT = struct.Struct("@llHHi")
EVIOCGRAB = 0x40044590
EV_KEY, EV_ABS = 1, 3
ABS_HAT0X = 16
# Famicom_USB.sh swaps the two raw Clovercon face button codes.
NES_A, NES_B = 305, 304
SELECT, START = 314, 315
CLOVER_HORIZONTAL = {704: "left", 705: "right"}

# Public Zaparoo Menu DDR v2 contract (rtl/native_video_reader.sv).
NATIVE_BASE = 0x3A000000
NATIVE_SIZE = 0x00300000
FRAME_SLOTS = (0x1000, 0x180000)
NATIVE_MAGIC = 0x5A500000
VIDEO_MODES = {"240p": (352, 240, 0), "480i": (720, 480, 1)}
# Give the FPGA at least one 60 Hz field to latch the previously published slot.
SLOT_REUSE_DELAY = 0.020
GAME_COUNT = 3


def menu_is_loaded(cmdline):
    try:
        args = cmdline.read_bytes().strip(b"\0").split(b"\0")
        return (
            len(args) >= 2 and args[0] == ZAPAROO_MAIN
            and args[1].removeprefix(b"/media/fat/") == ZAPAROO_MENU
            and CORE_NAME.read_text().strip() == "MENU"
        )
    except (FileNotFoundError, ProcessLookupError):
        return False


def loaded_menu():
    return next((p for p in Path("/proc").glob("[0-9]*/cmdline") if menu_is_loaded(p)), None)


def core_name():
    try:
        return CORE_NAME.read_text().strip()
    except FileNotFoundError:
        return ""


def open_pads(stack):
    pads = {}
    for path in sorted(Path("/sys/class/input").glob("event*/device/name")):
        name = path.read_text().strip()
        if name in PAD_NAMES:
            device = "/dev/input/" + path.parent.parent.name
            fd = os.open(device, os.O_RDONLY | os.O_NONBLOCK)
            stack.callback(os.close, fd)
            fcntl.ioctl(fd, EVIOCGRAB, 1)
            pads[fd] = Pad()
            print(f"Input: {name} ({device})", flush=True)
    if not pads:
        raise RuntimeError("The Famicom USB bridge has no registered pad")
    return pads


def wizzo_post(path):
    with urlopen(Request("http://127.0.0.1:8182/api" + path, method="POST"), timeout=4):
        pass


@contextmanager
def claim_pads(cmdline, launching):
    restore_menu = False
    try:
        deadline = time.monotonic() + 3
        while menu_is_loaded(cmdline):
            with ExitStack() as pads_stack:
                try:
                    pads = open_pads(pads_stack)
                except OSError as error:
                    if error.errno != errno.EBUSY or time.monotonic() >= deadline:
                        raise
                else:
                    yield pads, restore_menu
                    return
            if not restore_menu:
                # Main releases evdev when its framebuffer console opens.
                wizzo_post("/scripts/console")
                restore_menu = True
            time.sleep(0.1)
        raise RuntimeError("The Zaparoo Menu core changed while acquiring the pads")
    finally:
        if restore_menu and not launching() and menu_is_loaded(cmdline):
            wizzo_post("/controls/keyboard-raw/88")  # F12 returns to MiSTer OSD.


class Pad:
    def __init__(self):
        self.horizontal = 0
        self.held = set()

    def action(self, event_type, code, value):
        if event_type == EV_ABS and code == ABS_HAT0X and value != self.horizontal:
            self.horizontal = value
            return {-1: "left", 1: "right"}.get(value)
        if event_type != EV_KEY or value not in (0, 1):
            return None
        if value == 0:
            start_released = code == START and code in self.held
            self.held.discard(code)
            return "start" if start_released else None
        self.held.add(code)
        if {START, SELECT} <= self.held:
            return "exit"
        return {NES_A: "preview", NES_B: "back"}.get(code)


def raw_pads(stack):
    from nes_reset import nes_input

    names = {path.read_text().strip() for path in Path("/sys/class/input").glob("event*/device/name")}
    pads = {}
    for player in (1, 2):
        if f"Famicom Mini Pad {player}" in names:
            reader = stack.enter_context(nes_input(str(player)))
            pads[reader.stream] = reader, Pad()
            print(f"Input: NES Mini controller {player} over USB", flush=True)
    if not pads:
        raise RuntimeError("The NES Mini USB bridge has no registered pad")
    return pads


def poll_actions(pads, raw=False):
    buffered = [stream for stream, (reader, _) in pads.items() if reader.pending] if raw else []
    ready = buffered or select.select(pads, [], [], 0.25)[0]
    for handle in ready:
        if raw:
            reader, pad = pads[handle]
            events = reader.events(0)
        else:
            pad = pads[handle]
            data = os.read(handle, EVENT.size * 32)
            if not data:
                raise RuntimeError("The NES Mini controller disconnected")
            events = EVENT.iter_unpack(data)
        for _, _, kind, code, value in events:
            if raw and kind == EV_KEY and code in CLOVER_HORIZONTAL:
                if value == 1:
                    yield CLOVER_HORIZONTAL[code]
            else:
                yield pad.action(kind, code, value)


def load_frames(directory, width, height):
    frames = {}
    for preview, prefix in ((False, "carousel"), (True, "preview")):
        for game in range(GAME_COUNT):
            path = directory / f"{prefix}-{game}.bgrx"
            frame = path.read_bytes()
            if len(frame) != width * height * 4:
                raise ValueError(f"{path} must contain a complete {width}×{height} BGRX frame")
            frames[game, preview] = frame
    return frames


class NativeVideo:
    def __init__(self, memory, mode_id):
        self.memory = memory
        self.control = (ctypes.c_uint32 * 2).from_address(
            ctypes.addressof(ctypes.c_char.from_buffer(memory))
        )
        self.sequence = 0
        self.published = 0
        self.last_publish = 0
        self.mode_word = NATIVE_MAGIC | mode_id

    def show(self, frame):
        wait = self.last_publish + SLOT_REUSE_DELAY - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        if self.control[0] not in (0, self.published):
            raise RuntimeError("The Zaparoo native output is already in use")
        slot = self.sequence % 2
        # Both slot offsets and the complete BGRX frames are word-aligned.
        self.memory.seek(FRAME_SLOTS[slot])
        self.memory.write(frame)
        self.sequence += 1
        self.published = (self.sequence << 2) | slot
        self.control[1] = self.mode_word
        # O_SYNC maps this window uncached. Read back the control word
        # before publishing the slot to the FPGA.
        if self.control[1] != self.mode_word:
            raise OSError("Could not configure the native NTSC raster")
        self.control[0] = self.published
        self.last_publish = time.monotonic()

    def clear(self):
        if self.published and self.control[0] == self.published:
            self.control[0] = 0
            self.control[1] = 0


def prepare_classic(mode, playroom_library, stopping):
    from nes_classic import NesClassicCarousel

    width, height, _ = VIDEO_MODES[mode]
    collection = None
    if playroom_library:
        from playroom_collection import read_collection

        collection = read_collection()
        if not collection:
            raise RuntimeError("The Playroom NES (NTSC) collection is empty")
    carousel = NesClassicCarousel(ROOT / "nes-classic-assets", width, height, collection)
    print(f"Building NES Classic carousel from {len(carousel.games)} entries", flush=True)
    frames = {}
    for index in range(len(carousel.games)):
        if stopping():
            return None
        frames[index, False] = carousel.render(index)
    return carousel, frames


def run(mode, nes_classic, playroom_library, stopping, prepared=None, resume_code=None, notice=None,
        reset_at=None, quiet=False):
    width, height, mode_id = VIDEO_MODES[mode]
    with ExitStack() as stack:
        cmdline = loaded_menu()
        if cmdline is None:
            raise RuntimeError("The CRT menu requires the loaded Zaparoo Menu core")
        fd = os.open("/dev/mem", os.O_RDWR | os.O_SYNC)
        stack.callback(os.close, fd)
        memory = stack.enter_context(mmap.mmap(fd, NATIVE_SIZE, offset=NATIVE_BASE))
        video = NativeVideo(memory, mode_id)
        if video.control[0]:
            raise RuntimeError("The Zaparoo native output is already in use")

        if nes_classic:
            if playroom_library:
                from playroom_collection import launch_path

            if prepared is None:
                prepared = prepare_classic(mode, playroom_library, stopping)
                if prepared is None:
                    return
            carousel, frames = prepared
            game_count, selected = len(carousel.games), carousel.initial
            if resume_code is not None:
                selected = next((i for i, game in enumerate(carousel.games) if game["Code"] == resume_code), selected)
        else:
            directory = ROOT if mode == "240p" else ROOT / mode
            frames = load_frames(directory, width, height)
            game_count, selected = GAME_COUNT, 1
        if stopping() or not menu_is_loaded(cmdline):
            return

        stack.callback(video.clear)
        preview = False
        first_frame = carousel.render(selected, notice) if notice else frames[selected, preview]
        if reset_at is not None:
            video.show(first_frame)
        launching = False
        if quiet:
            pads, console_taken = raw_pads(stack), False
        else:
            pads, console_taken = stack.enter_context(claim_pads(cmdline, lambda: launching))
        if not video.control[0]:
            video.show(first_frame)
        if reset_at is not None:
            print(f"RESET to carousel and input ready: {(time.monotonic() - reset_at) * 1000:.0f} ms",
                  flush=True)
        name = "NES Classic" if nes_classic else "Playroom"
        print(f"{name} CRT ready: NTSC {width}x{mode}, START+SELECT exits", flush=True)
        while not stopping() and menu_is_loaded(cmdline):
            previous = selected, preview
            for action in poll_actions(pads, quiet):
                if action == "exit":
                    return
                if action == "start" and playroom_library:
                    game = carousel.games[selected]
                    try:
                        path = launch_path(game["path"])
                    except ValueError as error:
                        print(f"Cannot launch {game['Name']}: {error}", flush=True)
                        video.show(carousel.render(selected, "ROM не найден"))
                    else:
                        launching = True
                        return path, game["Code"], console_taken
                if action == "back":
                    preview = False
                if action == "preview" and not nes_classic:
                    preview = True
                if not preview and action in ("left", "right"):
                    next_game = selected + (-1 if action == "left" else 1)
                    selected = (
                        min(game_count - 1, max(0, next_game))
                        if nes_classic else next_game % game_count
                    )
            if (selected, preview) != previous or video.control[0] == 0:
                video.show(frames[selected, preview])
                print(f"Frame: {selected} {'preview' if preview else 'carousel'}", flush=True)


def wait_for(predicate, seconds, stopping, interval=0.20):
    deadline = time.monotonic() + seconds
    while not stopping() and time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(interval)
    return False


def mister_command(command):
    fd = os.open(MISTER_COMMAND, os.O_WRONLY | os.O_NONBLOCK)
    try:
        if not stat.S_ISFIFO(os.fstat(fd).st_mode):
            raise OSError("MiSTer command endpoint is not a FIFO")
        os.write(fd, command + b"\n")
    finally:
        os.close(fd)


@contextmanager
def quiet_menu_boot():
    if any(line.split()[4] == str(KIOSK_SETTINGS) for line in Path("/proc/self/mountinfo").read_text().splitlines()):
        raise OSError("Zaparoo settings already have a separate mount")
    settings = bytearray(KIOSK_SETTINGS.read_bytes())
    if len(settings) != 16:
        raise ValueError("Unexpected Zaparoo settings format")
    if settings[1]:
        yield
        return
    settings[1] = 1  # Zaparoo Main's cached kiosk byte
    with tempfile.NamedTemporaryFile(prefix="nes-quiet-", dir="/tmp") as temporary:
        temporary.write(settings)
        temporary.flush()
        subprocess.run(["mount", "--bind", temporary.name, str(KIOSK_SETTINGS)], check=True)
        try:
            yield
        finally:
            subprocess.run(["umount", str(KIOSK_SETTINGS)], check=True)


def menu_input_ready():
    cmdline = loaded_menu()
    if not cmdline:
        return False
    for path in (cmdline.parent / "fd").glob("*"):
        try:
            if path.readlink() == MISTER_COMMAND:
                return True
        except FileNotFoundError:
            continue
    return False


def return_to_carousel(stopping):
    try:
        if not (Path("/media/fat") / ZAPAROO_MENU.decode()).is_file():
            raise FileNotFoundError("The Zaparoo Menu core is missing")
        with quiet_menu_boot():
            mister_command(b"load_core " + ZAPAROO_MENU)
            if wait_for(menu_input_ready, 2.5, stopping, interval=0.025):
                return True
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print(f"OSD suppression unavailable: {error}", flush=True)

    if stopping():
        return None
    try:
        mister_command(b"load_core " + ZAPAROO_MENU)
        if wait_for(menu_input_ready, 2.5, stopping, interval=0.025):
            return False
    except OSError as error:
        print(f"Direct carousel return unavailable: {error}", flush=True)
    if stopping():
        return None
    wizzo_post("/launch/menu")
    return False if wait_for(loaded_menu, 10, stopping, interval=0.025) else None


def play_until_reset(path, stopping):
    from nes_reset import nes_input
    from playroom_collection import active_rom, launch_game

    with nes_input("reset") as reset:
        if stopping():
            return None
        launch_game(path)
        if not wait_for(lambda: core_name() == "NES" and active_rom() == path, 12, stopping):
            if stopping():
                return None
            raise RuntimeError("The selected ROM did not become active")
        print(f"Game active: {path}; waiting for RESET", flush=True)
        while not stopping():
            if reset.pressed(0.25):
                reset_at = time.monotonic()
                if core_name() != "NES" or active_rom() != path:
                    return None
                print("NES Mini RESET: returning to the carousel", flush=True)
                quiet = return_to_carousel(stopping)
                if quiet is not None:
                    return reset_at, quiet
                if not stopping():
                    raise RuntimeError("Zaparoo Menu did not return after RESET")
                return None
            core = core_name()
            if core == "MENU":
                if wait_for(loaded_menu, 10, stopping, interval=0.025):
                    return time.monotonic(), False
                return None
            if core and core != "NES":
                return None
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=VIDEO_MODES, default="240p")
    parser.add_argument("--nes-classic", action="store_true", help="compose the NES Classic carousel from original assets")
    parser.add_argument("--playroom-library", action="store_true", help="use the Playroom NES (NTSC) collection and enable START")
    options = parser.parse_args()
    stop_requested = False

    def stop(_signal, _frame):
        nonlocal stop_requested
        stop_requested = True

    def stopping():
        return stop_requested

    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, stop)
    with open("/tmp/playroom-crt.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if not options.playroom_library:
            run(options.mode, options.nes_classic, False, stopping)
            return

        # Keep the composed frames across gameplay for an immediate return.
        prepared = prepare_classic(options.mode, True, stopping)
        if prepared is None:
            return
        code = notice = reset_at = None
        quiet = False
        try:
            while not stopping():
                launch = run(options.mode, True, True, stopping, prepared, code, notice, reset_at, quiet)
                if launch is None or stopping():
                    return
                path, code, console_taken = launch
                notice = reset_at = None
                try:
                    resumed = play_until_reset(path, stopping)
                    if resumed is None:
                        return
                    reset_at, quiet = resumed
                except (OSError, ValueError, RuntimeError) as error:
                    print(f"Game session failed: {error}", flush=True)
                    if not loaded_menu():
                        return
                    if console_taken:
                        wizzo_post("/controls/keyboard-raw/88")
                    notice = "Ошибка запуска"
        finally:
            if quiet and loaded_menu() and KIOSK_SETTINGS.read_bytes()[1:2] == b"\0":
                mister_command(b"zaparoo_kiosk off")


if __name__ == "__main__":
    main()
