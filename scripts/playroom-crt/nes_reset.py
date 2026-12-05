"""Read the NES Mini console's HOME event over the existing USB bridge link."""

import ctypes
import os
import select
import struct
import subprocess
import sys
import time
from contextlib import contextmanager
from pathlib import Path
from shlex import quote as shell_quote


WORKER = b"/tmp/famicom-usb-bridge/bridge.py"
CLONE_NEWNET = 0x40000000
NES_EVENT = struct.Struct("<IIHHi")
EV_KEY, KEY_HOME = 1, 102
READY = b"ready\n"
REMOTE_READER = """for node in /sys/class/input/event*; do
    [ "$(cat "$node/device/name" 2>/dev/null)" = "$1" ] || continue
    exec 3<"/dev/input/${node##*/}"
    printf 'ready\n'
    exec cat <&3
done
exit 1
"""
DEVICES = {"reset": "sunxi-keyboard", **{
    str(player): f"Nintendo Clovercon - controller{player}" for player in (1, 2)
}}


def usb_namespace():
    for path in Path("/proc").glob("[0-9]*/cmdline"):
        try:
            args = path.read_bytes().strip(b"\0").split(b"\0")
            if args[-2:] == [WORKER, b"--usb-network"]:
                return os.open(path.parent / "ns/net", os.O_RDONLY)
        except (FileNotFoundError, ProcessLookupError):
            continue
    raise RuntimeError("The NES Mini USB bridge is unavailable")


def usb_reader(device):
    fd = usb_namespace()
    try:
        libc = ctypes.CDLL(None, use_errno=True)
        if libc.setns(fd, CLONE_NEWNET):
            error = ctypes.get_errno()
            raise OSError(error, os.strerror(error))
    finally:
        os.close(fd)
    ssh = [
        "ssh", "-F", "/dev/null", "-T", "-o", "BatchMode=yes",
        "-o", "ConnectTimeout=2", "-o", "ServerAliveInterval=2", "-o", "ServerAliveCountMax=2",
        "-o", "StrictHostKeyChecking=no", "-o", "UserKnownHostsFile=/dev/null", "-o", "LogLevel=ERROR",
        "root@169.254.13.37", "sh -c " + shell_quote(REMOTE_READER) + " nes-input " + shell_quote(DEVICES[device]),
    ]
    os.execvp(ssh[0], ssh)


class NesInput:
    def __init__(self, stream):
        self.stream = stream
        self.buffer = b""

    @property
    def pending(self):
        return len(self.buffer) >= NES_EVENT.size

    def read(self, timeout):
        ready, _, _ = select.select([self.stream], [], [], timeout)
        if not ready:
            return
        data = os.read(self.stream.fileno(), 4096)
        if not data:
            raise RuntimeError("Lost the input connection to NES Mini")
        self.buffer += data

    def wait_ready(self):
        deadline = time.monotonic() + 4
        while len(self.buffer) < len(READY):
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError("NES Mini input reader did not start")
            self.read(remaining)
        if not self.buffer.startswith(READY):
            raise RuntimeError("Unexpected response from the NES Mini input reader")
        self.buffer = self.buffer[len(READY):]

    def events(self, timeout):
        if len(self.buffer) < NES_EVENT.size:
            self.read(timeout)
        end = len(self.buffer) - len(self.buffer) % NES_EVENT.size
        events, self.buffer = self.buffer[:end], self.buffer[end:]
        return NES_EVENT.iter_unpack(events)

    def pressed(self, timeout):
        return any((kind, code, value) == (EV_KEY, KEY_HOME, 1)
                   for _, _, kind, code, value in self.events(timeout))


@contextmanager
def nes_input(device):
    process = subprocess.Popen([sys.executable, "-u", __file__, device], stdout=subprocess.PIPE)
    try:
        reader = NesInput(process.stdout)
        reader.wait_ready()
        yield reader
    finally:
        process.stdout.close()
        process.terminate()
        try:
            process.wait(timeout=2)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


if __name__ == "__main__":
    usb_reader(sys.argv[1])
