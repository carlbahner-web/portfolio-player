#!/usr/bin/env python3
"""
Generate placeholder sleeve artwork and demo audio for the local demo page.

These exist purely so `index.html` does something the moment you clone the repo.
Replace them with your own artwork (assets/sleeves) and your own 320kbps MP3s
(assets/audio) — nothing in the player depends on these files.

    python3 tools/make-placeholders.py

Audio is written as WAV rather than MP3 because encoding MP3 needs an external
encoder (ffmpeg/lame) that isn't assumed here. The player itself is format
agnostic; it hands the file to a native <audio> element, which is exactly what
plays your 320kbps MP3s in production.
"""

import math
import os
import struct
import wave

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SLEEVE_DIR = os.path.join(ROOT, "assets", "sleeves")
AUDIO_DIR = os.path.join(ROOT, "assets", "audio")

SAMPLE_RATE = 22050
SECONDS = 9.0

# (slug, title, palette[bg, ink, accent], motif, root note Hz, chord scale degrees)
RECORDS = [
    ("northern-light", "Northern Light",
     ("#101a2b", "#e8e2d4", "#e0a94f"), "arcs",    220.00, [0, 4, 7, 11]),
    ("dust-and-echo", "Dust & Echo",
     ("#2a1410", "#f0e5d8", "#d4614a"), "grid",    174.61, [0, 3, 7, 10]),
    ("harbour-tape", "Harbour Tape",
     ("#0d211f", "#e4efe8", "#5fb99a"), "waves",   196.00, [0, 5, 7, 12]),
    ("slow-transit", "Slow Transit",
     ("#1b1626", "#ece7f3", "#9a7fd1"), "columns", 146.83, [0, 3, 7, 14]),
    ("paper-radio", "Paper Radio",
     ("#241f10", "#f4efe0", "#d9c14f"), "rings",   261.63, [0, 4, 9, 12]),
    ("low-ceiling", "Low Ceiling",
     ("#14181c", "#e6eaee", "#7e97ad"), "split",   130.81, [0, 7, 10, 15]),
]


# --------------------------------------------------------------------------- #
# artwork                                                                      #
# --------------------------------------------------------------------------- #

def motif_shapes(motif, ink, accent):
    """Return the SVG body for one of the cover motifs."""
    if motif == "arcs":
        return "".join(
            f'<circle cx="300" cy="640" r="{r}" fill="none" '
            f'stroke="{accent if i % 3 == 0 else ink}" stroke-opacity="{0.9 - i * 0.09:.2f}" '
            f'stroke-width="{10 - i}"/>'
            for i, r in enumerate(range(150, 620, 62))
        )

    if motif == "grid":
        cells = []
        for row in range(6):
            for col in range(6):
                if (row * 7 + col * 3) % 5 == 0:
                    x, y = 90 + col * 137, 90 + row * 137
                    fill = accent if (row + col) % 4 == 0 else ink
                    cells.append(
                        f'<rect x="{x}" y="{y}" width="104" height="104" '
                        f'fill="{fill}" fill-opacity="{0.25 + ((row + col) % 4) * 0.2:.2f}"/>'
                    )
        return "".join(cells)

    if motif == "waves":
        paths = []
        for i in range(9):
            y = 220 + i * 62
            amp = 34 + i * 5
            d = f"M -20 {y}"
            for x in range(0, 1061, 60):
                d += f" q 30 {-amp} 60 0 q 30 {amp} 60 0"
            paths.append(
                f'<path d="{d}" fill="none" stroke="{accent if i == 4 else ink}" '
                f'stroke-opacity="{0.75 - abs(i - 4) * 0.11:.2f}" stroke-width="{5 if i == 4 else 3}"/>'
            )
        return "".join(paths)

    if motif == "columns":
        bars = []
        heights = [430, 700, 250, 830, 380, 610, 300]
        for i, h in enumerate(heights):
            x = 96 + i * 122
            fill = accent if i == 3 else ink
            bars.append(
                f'<rect x="{x}" y="{960 - h}" width="74" height="{h}" rx="37" '
                f'fill="{fill}" fill-opacity="{0.85 if i == 3 else 0.4:.2f}"/>'
            )
        return "".join(bars)

    if motif == "rings":
        out = [f'<circle cx="512" cy="512" r="330" fill="{accent}" fill-opacity="0.9"/>']
        out += [
            f'<circle cx="512" cy="512" r="{r}" fill="none" stroke="{ink}" '
            f'stroke-opacity="0.5" stroke-width="2"/>'
            for r in range(60, 480, 42)
        ]
        return "".join(out)

    # split
    return (
        f'<rect x="0" y="0" width="1024" height="512" fill="{ink}" fill-opacity="0.08"/>'
        f'<rect x="140" y="200" width="744" height="8" fill="{accent}"/>'
        f'<circle cx="512" cy="640" r="210" fill="none" stroke="{ink}" '
        f'stroke-opacity="0.55" stroke-width="3"/>'
        f'<circle cx="512" cy="640" r="96" fill="{accent}" fill-opacity="0.85"/>'
    )


def xml_escape(text):
    """SVG is parsed as strict XML — a bare '&' invalidates the whole file."""
    return (text.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;"))


def write_sleeve(slug, title, palette, motif):
    bg, ink, accent = palette
    body = motif_shapes(motif, ink, accent)
    label = xml_escape(title.upper())

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="{bg}"/>
      <stop offset="1" stop-color="#000000"/>
    </linearGradient>
  </defs>
  <rect width="1024" height="1024" fill="url(#g)"/>
  <g>{body}</g>
  <text x="76" y="132" fill="{ink}" font-family="Helvetica, Arial, sans-serif"
        font-size="46" font-weight="700" letter-spacing="6">{label}</text>
  <text x="76" y="182" fill="{accent}" font-family="Helvetica, Arial, sans-serif"
        font-size="22" letter-spacing="10">PLACEHOLDER ARTWORK</text>
</svg>
'''
    path = os.path.join(SLEEVE_DIR, f"{slug}.svg")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(svg)
    return path


# --------------------------------------------------------------------------- #
# audio                                                                        #
# --------------------------------------------------------------------------- #

def write_audio(slug, root, degrees):
    """A short, gentle arpeggio so there is something real to play."""
    frames = int(SAMPLE_RATE * SECONDS)
    samples = []
    note_len = SAMPLE_RATE * 0.75

    for n in range(frames):
        t = n / SAMPLE_RATE
        step = int(n / note_len)
        semitone = degrees[step % len(degrees)]
        freq = root * (2 ** (semitone / 12.0))

        # Pluck envelope per note, plus a global fade in/out.
        pos = (n % note_len) / note_len
        env = math.exp(-3.2 * pos)
        fade = min(1.0, t / 0.4, (SECONDS - t) / 0.6)

        value = (
            math.sin(2 * math.pi * freq * t) * 0.55
            + math.sin(2 * math.pi * freq * 2 * t) * 0.16
            + math.sin(2 * math.pi * freq * 0.5 * t) * 0.22
        )
        samples.append(int(max(-1.0, min(1.0, value * env * fade * 0.7)) * 32767))

    path = os.path.join(AUDIO_DIR, f"{slug}.wav")
    with wave.open(path, "wb") as fh:
        fh.setnchannels(1)
        fh.setsampwidth(2)
        fh.setframerate(SAMPLE_RATE)
        fh.writeframes(b"".join(struct.pack("<h", s) for s in samples))
    return path


def main():
    os.makedirs(SLEEVE_DIR, exist_ok=True)
    os.makedirs(AUDIO_DIR, exist_ok=True)

    for slug, title, palette, motif, root, degrees in RECORDS:
        write_sleeve(slug, title, palette, motif)
        write_audio(slug, root, degrees)
        print(f"  {slug}: sleeve + audio")

    print(f"\nWrote {len(RECORDS)} placeholder records.")


if __name__ == "__main__":
    main()
