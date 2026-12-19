#!/usr/bin/env python3
"""Generate deterministic metadata-laden test fixtures into tests/fixtures/."""
import io
import struct
import zlib
from pathlib import Path

from PIL import Image, ImageCms

OUT = Path(__file__).resolve().parent.parent / "tests" / "fixtures"
OUT.mkdir(parents=True, exist_ok=True)


def gradient(w, h):
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        for x in range(w):
            px[x, y] = ((x * 255) // (w - 1), (y * 255) // (h - 1), ((x * 7 + y * 13) * 3) % 256)
    return img


def make_exif(full=True):
    img = Image.new("RGB", (1, 1))
    ex = img.getexif()
    ex[0x0112] = 6
    if full:
        ex[0x010F] = "TestCam"
        ex[0x0110] = "X100"
        ex[0x0131] = "Adobe Firefly"
        ifd = ex.get_ifd(0x8769)
        ifd[0x9003] = "2024:05:17 10:30:00"
        ex[0x8769] = ifd
        gps = ex.get_ifd(0x8825)
        gps[0] = b"\x02\x03\x00\x00"
        gps[1] = "N"
        gps[2] = (45.0, 27.0, 51.12)  # 45°27'51.12" = 45.4642
        gps[3] = "E"
        gps[4] = (9.0, 11.0, 24.0)  # 9.19
        gps[5] = b"\x00"
        gps[6] = 120.5
        gps[7] = (10.0, 30.0, 0.0)
        gps[29] = "2024:05:17"
        ex[0x8825] = gps
    return ex.tobytes()  # starts with "Exif\0\0"


def seg(marker, payload):
    return bytes([0xFF, marker]) + struct.pack(">H", len(payload) + 2) + payload


def box(typ, payload):
    return struct.pack(">I", len(payload) + 8) + typ + payload


def fake_jumbf():
    jumd = box(b"jumd", bytes.fromhex("63327061") + b"\x00\x11\x00\x10\x80\x00\x00\xaa\x00\x38\x9b\x71" + b"\x03" + b"c2pa\x00")
    return box(b"jumb", jumd)


XMP_AI = (
    '<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>'
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
    '<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" '
    'xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" '
    'Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia" '
    'xmp:CreatorTool="Midjourney"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'
).encode("utf-8")


def make_gps_jpg():
    buf = io.BytesIO()
    gradient(64, 48).save(buf, "JPEG", quality=85, exif=make_exif(True))
    data = buf.getvalue()
    assert data[:2] == b"\xff\xd8"
    # position after SOI and any APP0/APP1(EXIF) already written by Pillow
    pos = 2
    while data[pos] == 0xFF and data[pos + 1] in (0xE0, 0xE1):
        pos += 2 + struct.unpack(">H", data[pos + 2:pos + 4])[0]
    icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    ps = b"Photoshop 3.0\x00"
    iptc = bytes([0x1C, 2, 80]) + struct.pack(">H", 11) + b"Mario Rossi"
    ps += b"8BIM" + struct.pack(">H", 0x0404) + b"\x00\x00" + struct.pack(">I", len(iptc)) + iptc
    if len(iptc) % 2:
        ps += b"\x00"
    jumb = fake_jumbf()
    extra = b"".join([
        seg(0xE1, b"http://ns.adobe.com/xap/1.0/\x00" + XMP_AI),
        seg(0xFE, b"secret comment"),
        seg(0xED, ps),
        seg(0xEB, b"JP" + struct.pack(">H", 0x0211) + struct.pack(">I", 1) + jumb),
        seg(0xE2, b"ICC_PROFILE\x00\x01\x01" + icc),
    ])
    (OUT / "gps.jpg").write_bytes(data[:pos] + extra + data[pos:])


def make_orient6_jpg():
    buf = io.BytesIO()
    gradient(64, 48).save(buf, "JPEG", quality=85, exif=make_exif(False))
    # make_exif(False) holds only Orientation
    (OUT / "orient6.jpg").write_bytes(buf.getvalue())


def chunk(typ, data):
    c = struct.pack(">I", len(data)) + typ + data
    return c + struct.pack(">I", zlib.crc32(typ + data) & 0xFFFFFFFF)


def png_idat_chunks(img):
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=False, compress_level=9)
    d = buf.getvalue()
    return d[:8], d[8:]  # signature, remaining chunks (IHDR, IDAT..., IEND)


def make_ai_png():
    img = gradient(32, 32)
    sig, rest = png_idat_chunks(img)
    ihdr_len = 8 + 13 + 4
    ihdr, tail = rest[:ihdr_len], rest[ihdr_len:]
    iend = tail[-12:]
    idat = tail[:-12]
    assert iend[4:8] == b"IEND" and idat[4:8] == b"IDAT", (iend, idat[:8])
    icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    params = b"masterpiece, a cat, Steps: 20, Sampler: Euler a, Seed: 42, Model: sd_xl_base_1.0"
    xmp_itxt = b"XML:com.adobe.xmp\x00\x00\x00\x00\x00" + XMP_AI
    exif = make_exif(False)
    e = Image.new("RGB", (1, 1)).getexif()
    e[0x010F] = "TestCam"
    exif = e.tobytes()[6:]  # eXIf holds TIFF data without "Exif\0\0"
    pre = b"".join([
        chunk(b"iCCP", b"sRGB\x00\x00" + zlib.compress(icc, 9)),
        chunk(b"tEXt", b"parameters\x00" + params),
        chunk(b"tEXt", b"Software\x00Stable Diffusion WebUI"),
        chunk(b"iTXt", xmp_itxt),
        chunk(b"eXIf", exif),
        chunk(b"tIME", struct.pack(">HBBBBB", 2024, 5, 17, 10, 30, 0)),
        chunk(b"caBX", fake_jumbf()),
    ])
    (OUT / "ai.png").write_bytes(sig + ihdr + pre + idat + iend)


def make_plain_png():
    sig, rest = png_idat_chunks(gradient(32, 32))
    (OUT / "plain.png").write_bytes(sig + rest)


def make_meta_webp():
    xmp = XMP_AI
    e = Image.new("RGB", (1, 1)).getexif()
    e[0x010F] = "TestCam"
    e[0x0110] = "X100"
    buf = io.BytesIO()
    gradient(64, 48).save(buf, "WEBP", quality=80, method=4, exif=e.tobytes(), xmp=xmp)
    (OUT / "meta.webp").write_bytes(buf.getvalue())


def make_names_jpg():
    """Ordinary names that contain AI tool names as substrings: must not be flagged."""
    e = Image.new("RGB", (1, 1)).getexif()
    e[0x013B] = "Leonardo Bianchi"  # Artist
    e[0x8298] = "Studio Gemini"  # Copyright
    e[0x0131] = "Influx Photo 2.1"  # Software
    buf = io.BytesIO()
    gradient(16, 16).save(buf, "JPEG", quality=85, exif=e.tobytes())
    (OUT / "names.jpg").write_bytes(buf.getvalue())


def orientation_exif(o):
    e = Image.new("RGB", (1, 1)).getexif()
    e[0x0112] = o
    return e.tobytes()


def make_orient6_webp_png():
    """Landscape 64x48 pixels stored with EXIF orientation 6: upright the photo is portrait (48x64)."""
    buf = io.BytesIO()
    gradient(64, 48).save(buf, "WEBP", quality=80, method=4, exif=orientation_exif(6))
    (OUT / "orient6.webp").write_bytes(buf.getvalue())
    sig, rest = png_idat_chunks(gradient(64, 48))
    ihdr_len = 8 + 13 + 4
    exif = orientation_exif(6)[6:]  # eXIf holds TIFF data without "Exif\0\0"
    (OUT / "orient6.png").write_bytes(sig + rest[:ihdr_len] + chunk(b"eXIf", exif) + rest[ihdr_len:])


def make_heic():
    """HEIC fixtures (needs pillow-heif, e.g. in a scratch venv: pip install pillow-heif).

    sample.heic: portrait 48x64 with EXIF (Make/Model/DateTime).
    sample-irot.heic: landscape 64x48 coded image with an irot box (from EXIF orientation 6),
    i.e. upright it is portrait 48x64.
    """
    try:
        import pillow_heif
        pillow_heif.register_heif_opener()
    except ImportError:
        print("pillow-heif not installed: HEIC fixtures skipped")
        return []
    e = Image.new("RGB", (1, 1)).getexif()
    e[0x010F] = "TestCam"
    e[0x0110] = "X100"
    e[0x0132] = "2024:05:17 10:30:00"
    gradient(48, 64).save(OUT / "sample.heic", format="HEIF", quality=80, exif=e.tobytes())
    gradient(64, 48).save(OUT / "sample-irot.heic", format="HEIF", quality=80, exif=orientation_exif(6))
    return ["sample.heic", "sample-irot.heic"]


def describe_jpeg(data):
    out, pos = [], 2
    while pos < len(data):
        if data[pos] != 0xFF:
            break
        m = data[pos + 1]
        if m == 0xDA:
            out.append(f"SOS+scan ({len(data) - pos} bytes to EOF)")
            break
        n = struct.unpack(">H", data[pos + 2:pos + 4])[0]
        out.append(f"FF{m:02X} len={n} {data[pos + 4:pos + 4 + 14]!r}")
        pos += 2 + n
    return out


def describe_png(data):
    out, pos = [], 8
    while pos < len(data):
        n = struct.unpack(">I", data[pos:pos + 4])[0]
        typ = data[pos + 4:pos + 8]
        crc = struct.unpack(">I", data[pos + 8 + n:pos + 12 + n])[0]
        ok = crc == zlib.crc32(typ + data[pos + 8:pos + 8 + n]) & 0xFFFFFFFF
        out.append(f"{typ.decode()} len={n} crc={'ok' if ok else 'BAD'}")
        pos += 12 + n
    return out


def describe_webp(data):
    out, pos = [f"RIFF size={struct.unpack('<I', data[4:8])[0]} (file {len(data) - 8})"], 12
    while pos < len(data):
        typ = data[pos:pos + 4].decode()
        n = struct.unpack("<I", data[pos + 4:pos + 8])[0]
        extra = f" flags={data[pos + 8]:#04x}" if typ == "VP8X" else ""
        out.append(f"{typ} len={n}{extra}")
        pos += 8 + n + (n & 1)
    return out


if __name__ == "__main__":
    make_gps_jpg()
    make_orient6_jpg()
    make_ai_png()
    make_plain_png()
    make_meta_webp()
    make_names_jpg()
    make_orient6_webp_png()
    heic = make_heic()
    for name in heic:
        print(f"== {name} ({(OUT / name).stat().st_size} bytes)")
    for name, fn in [("gps.jpg", describe_jpeg), ("orient6.jpg", describe_jpeg), ("ai.png", describe_png),
                     ("plain.png", describe_png), ("meta.webp", describe_webp), ("names.jpg", describe_jpeg),
                     ("orient6.webp", describe_webp), ("orient6.png", describe_png)]:
        data = (OUT / name).read_bytes()
        print(f"== {name} ({len(data)} bytes)")
        for line in fn(data):
            print("  ", line)
