"""
SaveDock — Universal Link Downloader Backend
Supports videos (direct + 1000+ sites via yt-dlp), images (resize/convert via Pillow),
audio, PDFs, documents, archives, and webpage media extraction.
Includes SSRF protection, streaming downloads, AdSense-ready policy routes, and SEO endpoints.
"""

from __future__ import annotations

import asyncio
import io
import ipaddress
import mimetypes
import os
import re
import socket
import tempfile
import time
import urllib.parse
from pathlib import Path
from typing import Any, Optional

import httpx
from bs4 import BeautifulSoup
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import (
    FileResponse,
    HTMLResponse,
    JSONResponse,
    PlainTextResponse,
    Response,
    StreamingResponse,
)
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps
from pydantic import BaseModel, Field

try:
    import yt_dlp
    YTDLP_AVAILABLE = True
except Exception:
    YTDLP_AVAILABLE = False

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"
SAMPLES_DIR = STATIC_DIR / "samples"

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)

MAX_IMAGE_BYTES = 35 * 1024 * 1024       # 35 MB for Pillow transforms
MAX_HTML_BYTES = 4 * 1024 * 1024         # 4 MB for HTML parsing
MAX_DIRECT_STREAM_BYTES = 2 * 1024 ** 3  # 2 GB safety cap
MAX_REDIRECTS = 6
HTTP_TIMEOUT = httpx.Timeout(connect=12.0, read=45.0, write=30.0, pool=15.0)

VIDEO_EXTENSIONS = {".mp4", ".webm", ".mkv", ".mov", ".avi", ".m4v", ".flv", ".ogv"}
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".avif", ".tiff", ".tif", ".ico", ".svg"}
AUDIO_EXTENSIONS = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac", ".opus", ".wma"}
DOCUMENT_EXTENSIONS = {
    ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
    ".csv", ".txt", ".rtf", ".odt", ".ods", ".odp", ".epub", ".md", ".json", ".xml",
}
ARCHIVE_EXTENSIONS = {".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz", ".iso", ".apk", ".dmg", ".exe"}

KNOWN_VIDEO_DOMAINS = (
    "youtube.com", "youtu.be", "music.youtube.com",
    "vimeo.com", "dailymotion.com", "dai.ly",
    "tiktok.com", "vm.tiktok.com",
    "instagram.com", "facebook.com", "fb.watch",
    "twitter.com", "x.com", "reddit.com", "v.redd.it",
    "twitch.tv", "soundcloud.com", "streamable.com",
    "pinterest.com", "pin.it", "threads.net", "bilibili.com",
    "rumble.com", "odysee.com", "bandcamp.com",
)

# Simple in-memory rate limit (per IP, generous for normal use)
_RATE_BUCKETS: dict[str, list[float]] = {}
RATE_LIMIT_REQUESTS = 40
RATE_LIMIT_WINDOW_SEC = 60


def check_rate_limit(client_ip: str) -> None:
    now = time.monotonic()
    history = _RATE_BUCKETS.get(client_ip, [])
    history = [t for t in history if now - t < RATE_LIMIT_WINDOW_SEC]
    if len(history) >= RATE_LIMIT_REQUESTS:
        raise HTTPException(
            status_code=429,
            detail="Too many requests. Please wait a moment and try again.",
        )
    history.append(now)
    _RATE_BUCKETS[client_ip] = history


def human_size(num_bytes: Optional[int | float]) -> Optional[str]:
    if not num_bytes or num_bytes <= 0:
        return None
    size = float(num_bytes)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if size < 1024.0 or unit == "TB":
            return f"{size:.1f} {unit}" if unit != "B" else f"{int(size)} B"
        size /= 1024.0
    return None


def sanitize_filename(name: str, fallback: str = "savedock-file") -> str:
    name = urllib.parse.unquote(name or "").strip()
    name = os.path.basename(name)
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", name)
    name = re.sub(r"\s+", " ", name).strip(" .")
    if not name:
        return fallback
    if len(name) > 140:
        stem, ext = os.path.splitext(name)
        name = stem[: 140 - len(ext)] + ext
    return name


def infer_filename_from_url_and_headers(
    url: str,
    content_disposition: Optional[str],
    content_type: Optional[str],
    fallback_stem: str = "download",
) -> str:
    if content_disposition:
        m_star = re.search(r"filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\n]+)", content_disposition)
        if m_star:
            return sanitize_filename(m_star.group(1), fallback_stem)
        m_plain = re.search(r'filename\s*=\s*"?([^";\n]+)"?', content_disposition)
        if m_plain:
            return sanitize_filename(m_plain.group(1), fallback_stem)

    parsed = urllib.parse.urlparse(url)
    path_name = os.path.basename(parsed.path.rstrip("/"))
    if path_name and "." in path_name:
        return sanitize_filename(path_name, fallback_stem)

    ext = ""
    if content_type:
        mime = content_type.split(";")[0].strip().lower()
        guessed = mimetypes.guess_extension(mime)
        if guessed:
            ext = ".jpg" if guessed == ".jpe" else guessed
    clean_stem = sanitize_filename(path_name or fallback_stem, fallback_stem)
    if ext and not clean_stem.lower().endswith(ext):
        clean_stem = f"{clean_stem}{ext}"
    return clean_stem


def validate_public_url(raw_url: str) -> str:
    """Ensure URL uses http/https and does not resolve to private/internal IP ranges."""
    url = (raw_url or "").strip()
    if not url:
        raise HTTPException(status_code=400, detail="Please enter a valid link.")
    if not re.match(r"^https?://", url, re.IGNORECASE):
        url = "https://" + url

    parsed = urllib.parse.urlparse(url)
    if parsed.scheme.lower() not in ("http", "https"):
        raise HTTPException(status_code=400, detail="Only http and https links are supported.")
    hostname = parsed.hostname
    if not hostname:
        raise HTTPException(status_code=400, detail="The link does not contain a valid domain.")

    lowered = hostname.lower()
    if lowered in ("localhost", "0.0.0.0", "metadata.google.internal"):
        raise HTTPException(status_code=400, detail="Internal or local network links are not allowed.")

    try:
        ip_literal = ipaddress.ip_address(lowered)
        if (
            ip_literal.is_private
            or ip_literal.is_loopback
            or ip_literal.is_link_local
            or ip_literal.is_multicast
            or ip_literal.is_reserved
            or ip_literal.is_unspecified
        ):
            raise HTTPException(status_code=400, detail="Private network addresses are not allowed.")
    except ValueError:
        try:
            infos = socket.getaddrinfo(hostname, None, proto=socket.IPPROTO_TCP)
        except socket.gaierror:
            raise HTTPException(
                status_code=400,
                detail="Could not resolve that domain. Please check the link and try again.",
            )
        if not infos:
            raise HTTPException(status_code=400, detail="Could not reach that host.")
        for info in infos:
            ip_str = info[4][0]
            try:
                ip_obj = ipaddress.ip_address(ip_str)
            except ValueError:
                continue
            if (
                ip_obj.is_private
                or ip_obj.is_loopback
                or ip_obj.is_link_local
                or ip_obj.is_multicast
                or ip_obj.is_reserved
                or ip_obj.is_unspecified
            ):
                raise HTTPException(status_code=400, detail="Links pointing to private networks are blocked.")

    return url


def is_known_video_site(url: str) -> bool:
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    return any(host == d or host.endswith("." + d) for d in KNOWN_VIDEO_DOMAINS)


def classify_media(url: str, content_type: str = "") -> str:
    mime = (content_type or "").split(";")[0].strip().lower()
    ext = os.path.splitext(urllib.parse.urlparse(url).path)[1].lower()

    if mime.startswith("video/") or ext in VIDEO_EXTENSIONS:
        return "video"
    if mime.startswith("image/") or ext in IMAGE_EXTENSIONS:
        return "image"
    if mime.startswith("audio/") or ext in AUDIO_EXTENSIONS:
        return "audio"
    if mime in (
        "application/pdf",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-powerpoint",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "application/rtf",
        "text/plain",
        "text/csv",
        "application/epub+zip",
        "application/json",
    ) or ext in DOCUMENT_EXTENSIONS:
        return "document"
    if mime in (
        "application/zip",
        "application/x-rar-compressed",
        "application/x-7z-compressed",
        "application/gzip",
        "application/x-tar",
        "application/vnd.android.package-archive",
    ) or ext in ARCHIVE_EXTENSIONS:
        return "archive"
    if mime in ("text/html", "application/xhtml+xml"):
        return "webpage"
    return "file"


def get_builtin_sample_key(raw_url: str) -> Optional[str]:
    """Recognize internal sample tokens like 'sample:photo', 'sample:pdf', 'sample:video'."""
    if not raw_url:
        return None
    s = raw_url.strip().lower()
    if s in ("sample:photo", "savedock://sample/photo"):
        return "photo"
    if s in ("sample:pdf", "savedock://sample/pdf"):
        return "pdf"
    if s in ("sample:audio", "savedock://sample/audio"):
        return "audio"
    if s in ("sample:video", "savedock://sample/video"):
        return "video"
    return None


def sample_file_path(key: str) -> Optional[Path]:
    mapping = {
        "photo": SAMPLES_DIR / "sample-photo.png",
        "pdf": SAMPLES_DIR / "sample-guide.pdf",
        "audio": SAMPLES_DIR / "sample-tone.wav",
        "video": SAMPLES_DIR / "sample-clip.mp4",
    }
    p = mapping.get(key)
    if p and p.exists():
        return p
    return None


async def fetch_with_safe_redirects(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    headers: Optional[dict[str, str]] = None,
) -> httpx.Response:
    current = validate_public_url(url)
    for _ in range(MAX_REDIRECTS):
        resp = await client.request(method, current, headers=headers, follow_redirects=False)
        if resp.status_code in (301, 302, 303, 307, 308):
            location = resp.headers.get("location")
            if not location:
                return resp
            next_url = urllib.parse.urljoin(current, location)
            current = validate_public_url(next_url)
            continue
        return resp
    raise HTTPException(status_code=400, detail="Too many redirects while reaching that link.")


def extract_with_ytdlp(url: str) -> Optional[dict[str, Any]]:
    if not YTDLP_AVAILABLE:
        return None
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "skip_download": True,
        "socket_timeout": 15,
        "extract_flat": False,
        "http_headers": {"User-Agent": USER_AGENT},
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=False)
    if not info:
        return None
    if info.get("_type") == "playlist" and info.get("entries"):
        info = info["entries"][0]

    raw_formats = info.get("formats") or []
    video_options: list[dict[str, Any]] = []
    audio_options: list[dict[str, Any]] = []
    seen_heights: dict[tuple[int, str], dict[str, Any]] = {}

    for f in raw_formats:
        vcodec = f.get("vcodec") or "none"
        acodec = f.get("acodec") or "none"
        ext = (f.get("ext") or "mp4").lower()
        height = f.get("height")
        width = f.get("width")
        filesize = f.get("filesize") or f.get("filesize_approx")
        format_id = str(f.get("format_id") or "")
        direct_url = f.get("url")
        if not direct_url or not format_id:
            continue

        has_video = vcodec != "none"
        has_audio = acodec != "none"

        if has_video and height:
            # Prefer muxed mp4 formats when available, otherwise list highest bitrate per height+ext
            preferred_ext = ext if ext in ("mp4", "webm") else "mp4"
            key = (int(height), preferred_ext)
            score = (
                1 if has_audio else 0,
                1 if ext == "mp4" else 0,
                f.get("tbr") or 0,
            )
            existing = seen_heights.get(key)
            if not existing or score > existing["_score"]:
                quality_label = f"{height}p"
                if height >= 2160:
                    badge = "4K UHD"
                elif height >= 1440:
                    badge = "2K QHD"
                elif height >= 1080:
                    badge = "Full HD"
                elif height >= 720:
                    badge = "HD"
                else:
                    badge = "SD"
                seen_heights[key] = {
                    "_score": score,
                    "id": format_id,
                    "label": quality_label,
                    "badge": badge,
                    "ext": ext.upper(),
                    "resolution": f"{width}×{height}" if width else quality_label,
                    "fps": int(f["fps"]) if f.get("fps") else None,
                    "hasAudio": has_audio,
                    "size": filesize,
                    "sizeText": human_size(filesize) or "Auto",
                    "mode": "ytdlp",
                    "note": "Video + Audio" if has_audio else "Video Only",
                    "directUrl": direct_url if has_audio else None,
                }
        elif has_audio and not has_video:
            abr = int(f.get("abr") or 0)
            audio_options.append({
                "id": format_id,
                "label": f"{abr} kbps" if abr else "Audio",
                "badge": "Audio Only",
                "ext": ext.upper(),
                "resolution": "Audio",
                "fps": None,
                "hasAudio": True,
                "size": filesize,
                "sizeText": human_size(filesize) or "Auto",
                "mode": "ytdlp",
                "note": f"Original audio ({ext.upper()})",
                "directUrl": direct_url,
                "_abr": abr,
            })

    # Sort video options descending by height, mp4 first
    for item in seen_heights.values():
        item.pop("_score", None)
        video_options.append(item)
    video_options.sort(
        key=lambda x: (
            int(re.sub(r"\D", "", x["label"]) or 0),
            1 if x["hasAudio"] else 0,
            1 if x["ext"] == "MP4" else 0,
        ),
        reverse=True,
    )

    # Deduplicate top audio options
    audio_options.sort(key=lambda x: (1 if x["ext"] in ("M4A", "MP3") else 0, x.get("_abr", 0)), reverse=True)
    clean_audio = []
    seen_audio_ext = set()
    for a in audio_options:
        ext_key = (a["ext"], a["label"])
        if ext_key in seen_audio_ext:
            continue
        seen_audio_ext.add(ext_key)
        a.pop("_abr", None)
        clean_audio.append(a)
        if len(clean_audio) >= 3:
            break

    # If no muxed formats parsed, add best fallback
    if not video_options and raw_formats:
        video_options.append({
            "id": "best",
            "label": "Best Available",
            "badge": "Auto",
            "ext": (info.get("ext") or "mp4").upper(),
            "resolution": "Auto",
            "fps": None,
            "hasAudio": True,
            "size": info.get("filesize") or info.get("filesize_approx"),
            "sizeText": human_size(info.get("filesize") or info.get("filesize_approx")) or "Auto",
            "mode": "ytdlp",
            "note": "Best single stream",
        })

    duration = info.get("duration")
    duration_text = None
    if duration:
        total = int(duration)
        h, rem = divmod(total, 3600)
        m, s = divmod(rem, 60)
        duration_text = f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"

    return {
        "ok": True,
        "type": "video",
        "source": "ytdlp",
        "url": url,
        "host": (urllib.parse.urlparse(url).hostname or "").replace("www.", ""),
        "title": info.get("title") or "Video Download",
        "filename": sanitize_filename(f"{info.get('title') or 'video'}.{info.get('ext') or 'mp4'}"),
        "author": info.get("uploader") or info.get("channel") or None,
        "thumbnail": info.get("thumbnail"),
        "duration": duration,
        "durationText": duration_text,
        "formats": video_options[:10],
        "audioFormats": clean_audio,
    }


def parse_webpage_media(url: str, html_text: str) -> dict[str, Any]:
    soup = BeautifulSoup(html_text, "html.parser")
    title = None
    og_title = soup.find("meta", property="og:title")
    if og_title and og_title.get("content"):
        title = og_title["content"].strip()
    elif soup.title and soup.title.string:
        title = soup.title.string.strip()
    title = title or (urllib.parse.urlparse(url).hostname or "Webpage")

    description = None
    og_desc = soup.find("meta", property="og:description") or soup.find("meta", attrs={"name": "description"})
    if og_desc and og_desc.get("content"):
        description = og_desc["content"].strip()[:240]

    items: list[dict[str, Any]] = []
    seen_urls: set[str] = set()

    def add_item(raw_src: str, kind: str, label: str = "") -> None:
        if not raw_src or raw_src.startswith("data:") or raw_src.startswith("javascript:"):
            return
        full = urllib.parse.urljoin(url, raw_src.strip())
        if not full.startswith(("http://", "https://")) or full in seen_urls:
            return
        seen_urls.add(full)
        fname = sanitize_filename(os.path.basename(urllib.parse.urlparse(full).path) or f"{kind}-item")
        ext = os.path.splitext(fname)[1].lstrip(".").upper() or kind.upper()
        items.append({
            "url": full,
            "type": kind,
            "label": (label or fname)[:80],
            "filename": fname,
            "ext": ext,
        })

    # OpenGraph / Twitter media
    for prop in ("og:video", "og:video:url", "og:video:secure_url"):
        tag = soup.find("meta", property=prop)
        if tag and tag.get("content"):
            add_item(tag["content"], "video", "Featured Video")

    for prop in ("og:image", "og:image:secure_url", "twitter:image"):
        tag = soup.find("meta", property=prop) or soup.find("meta", attrs={"name": prop})
        if tag and tag.get("content"):
            add_item(tag["content"], "image", "Featured Image")

    # Video & audio elements
    for tag in soup.find_all(["video", "source", "audio"]):
        src = tag.get("src")
        if src:
            ext = os.path.splitext(urllib.parse.urlparse(src).path)[1].lower()
            kind = "audio" if tag.name == "audio" or ext in AUDIO_EXTENSIONS else "video"
            add_item(src, kind, tag.get("title") or "")

    # Downloadable links (PDF, Office docs, archives, media)
    for a in soup.find_all("a", href=True):
        href = a["href"]
        ext = os.path.splitext(urllib.parse.urlparse(href).path)[1].lower()
        text = a.get_text(" ", strip=True)
        if ext in DOCUMENT_EXTENSIONS:
            add_item(href, "document", text)
        elif ext in ARCHIVE_EXTENSIONS:
            add_item(href, "archive", text)
        elif ext in VIDEO_EXTENSIONS:
            add_item(href, "video", text)
        elif ext in AUDIO_EXTENSIONS:
            add_item(href, "audio", text)
        elif ext in IMAGE_EXTENSIONS:
            add_item(href, "image", text)

    # Regular <img> tags (skip tiny tracking icons by name hint)
    for img in soup.find_all("img"):
        src = img.get("src") or img.get("data-src") or img.get("data-original")
        if not src:
            continue
        lower = src.lower()
        if any(skip in lower for skip in ("pixel", "1x1", "spacer", "badge", "tracking", "avatar-tiny")):
            continue
        add_item(src, "image", img.get("alt") or "")
        if len(items) >= 36:
            break

    thumbnail = next((i["url"] for i in items if i["type"] == "image"), None)

    return {
        "ok": True,
        "type": "webpage",
        "source": "html",
        "url": url,
        "host": (urllib.parse.urlparse(url).hostname or "").replace("www.", ""),
        "title": title,
        "description": description,
        "thumbnail": thumbnail,
        "items": items[:30],
    }


def build_image_presets(width: int, height: int, original_bytes: int, orig_format: str) -> list[dict[str, Any]]:
    presets = [
        {
            "id": "original",
            "label": "Original",
            "maxWidth": 0,
            "width": width,
            "height": height,
            "format": orig_format.upper(),
            "quality": 95,
            "sizeText": human_size(original_bytes) or "Auto",
        }
    ]
    for target_w, label in ((1920, "Full HD"), (1280, "Medium"), (640, "Compact")):
        if width > target_w:
            ratio = target_w / width
            new_h = max(1, round(height * ratio))
            est_bytes = int(original_bytes * (ratio ** 1.65))
            presets.append({
                "id": f"w{target_w}",
                "label": label,
                "maxWidth": target_w,
                "width": target_w,
                "height": new_h,
                "format": "JPG",
                "quality": 85,
                "sizeText": f"~{human_size(max(est_bytes, 1024))}",
            })
    return presets


def inspect_image_bytes(data: bytes, url: str, filename: str, content_type: str) -> dict[str, Any]:
    try:
        with Image.open(io.BytesIO(data)) as im:
            im = ImageOps.exif_transpose(im)
            width, height = im.size
            orig_fmt = (im.format or "PNG").upper()
            if orig_fmt == "JPEG":
                orig_fmt = "JPG"
            mode = im.mode
    except Exception:
        # E.g. SVG or unsupported bitmap
        return {
            "ok": True,
            "type": "image",
            "source": "direct",
            "url": url,
            "host": (urllib.parse.urlparse(url).hostname or "savedock").replace("www.", ""),
            "title": filename,
            "filename": filename,
            "mime": content_type,
            "size": len(data),
            "sizeText": human_size(len(data)),
            "canTransform": False,
            "thumbnail": url,
            "formats": [
                {
                    "id": "original",
                    "label": "Original",
                    "maxWidth": 0,
                    "format": os.path.splitext(filename)[1].lstrip(".").upper() or "SVG",
                    "quality": 100,
                    "sizeText": human_size(len(data)) or "Auto",
                }
            ],
        }

    return {
        "ok": True,
        "type": "image",
        "source": "direct",
        "url": url,
        "host": (urllib.parse.urlparse(url).hostname or "savedock").replace("www.", ""),
        "title": filename,
        "filename": filename,
        "mime": content_type,
        "width": width,
        "height": height,
        "resolution": f"{width}×{height}",
        "origFormat": orig_fmt,
        "colorMode": mode,
        "size": len(data),
        "sizeText": human_size(len(data)),
        "canTransform": True,
        "thumbnail": url,
        "formats": build_image_presets(width, height, len(data), orig_fmt),
    }


def transform_image_bytes(
    raw_bytes: bytes,
    target_format: str = "original",
    max_width: int = 0,
    quality: int = 90,
    base_filename: str = "image",
) -> tuple[bytes, str, str]:
    target_format = (target_format or "original").lower().strip()
    quality = max(40, min(100, int(quality)))
    max_width = max(0, min(8000, int(max_width)))

    stem = os.path.splitext(sanitize_filename(base_filename, "image"))[0] or "image"

    if target_format == "original" and max_width == 0:
        with Image.open(io.BytesIO(raw_bytes)) as im:
            fmt = (im.format or "PNG").lower()
        ext = "jpg" if fmt == "jpeg" else fmt
        mime = mimetypes.guess_type(f"a.{ext}")[0] or "application/octet-stream"
        return raw_bytes, mime, f"{stem}.{ext}"

    with Image.open(io.BytesIO(raw_bytes)) as im:
        im = ImageOps.exif_transpose(im)
        if im.width > 12000 or im.height > 12000:
            raise HTTPException(status_code=400, detail="Image dimensions are too large to resize.")

        if max_width > 0 and im.width > max_width:
            ratio = max_width / im.width
            new_h = max(1, round(im.height * ratio))
            im = im.resize((max_width, new_h), Image.Resampling.LANCZOS)

        orig_fmt = (im.format or "PNG").lower()
        out_fmt = orig_fmt if target_format == "original" else target_format
        if out_fmt == "jpg":
            out_fmt = "jpeg"

        buf = io.BytesIO()
        if out_fmt == "jpeg":
            if im.mode in ("RGBA", "LA", "P"):
                bg = Image.new("RGB", im.size, (255, 255, 255))
                alpha = im.convert("RGBA").split()[-1] if im.mode in ("RGBA", "LA", "P") else None
                bg.paste(im.convert("RGBA"), mask=alpha)
                im = bg
            elif im.mode != "RGB":
                im = im.convert("RGB")
            im.save(buf, format="JPEG", quality=quality, optimize=True, progressive=True)
            mime, ext = "image/jpeg", "jpg"
        elif out_fmt == "webp":
            if im.mode not in ("RGB", "RGBA"):
                im = im.convert("RGBA" if "A" in im.mode else "RGB")
            im.save(buf, format="WEBP", quality=quality, method=4)
            mime, ext = "image/webp", "webp"
        else:
            if im.mode not in ("RGB", "RGBA", "L", "LA"):
                im = im.convert("RGBA")
            im.save(buf, format="PNG", optimize=True)
            mime, ext = "image/png", "png"

        suffix = f"-{im.width}px" if max_width > 0 else ""
        return buf.getvalue(), mime, f"{stem}{suffix}.{ext}"


class InspectRequest(BaseModel):
    url: str = Field(..., min_length=1, max_length=2048)


class ContactRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    email: str = Field(..., min_length=3, max_length=180)
    subject: str = Field(default="General Inquiry", max_length=180)
    message: str = Field(..., min_length=5, max_length=3000)


app = FastAPI(title="SaveDock Universal Downloader API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "ytdlp": YTDLP_AVAILABLE,
        "samples": {
            "photo": (SAMPLES_DIR / "sample-photo.png").exists(),
            "pdf": (SAMPLES_DIR / "sample-guide.pdf").exists(),
            "audio": (SAMPLES_DIR / "sample-tone.wav").exists(),
            "video": (SAMPLES_DIR / "sample-clip.mp4").exists(),
        },
    }


@app.get("/api/inspect")
async def inspect_url_get(url: str = Query(..., min_length=1, max_length=2048), request: Request = None):
    return await inspect_url(InspectRequest(url=url), request)


@app.post("/api/inspect")
async def inspect_url(payload: InspectRequest, request: Request):
    client_ip = request.client.host if request.client else "unknown"
    check_rate_limit(client_ip)

    raw_url = payload.url.strip()
    sample_key = get_builtin_sample_key(raw_url)
    if sample_key:
        path = sample_file_path(sample_key)
        if not path:
            raise HTTPException(status_code=404, detail="Sample file is not available.")
        size = path.stat().st_size
        if sample_key == "photo":
            data = path.read_bytes()
            info = inspect_image_bytes(data, f"sample:{sample_key}", path.name, "image/png")
            info["thumbnail"] = "/static/samples/sample-photo.png"
            info["title"] = "Hunza Valley Alpine Lake"
            info["host"] = "savedock demo"
            return info
        if sample_key == "pdf":
            return {
                "ok": True,
                "type": "document",
                "source": "sample",
                "url": "sample:pdf",
                "host": "savedock demo",
                "title": "SaveDock Universal Downloader Guide.pdf",
                "filename": "SaveDock-Guide.pdf",
                "mime": "application/pdf",
                "ext": "PDF",
                "size": size,
                "sizeText": human_size(size),
                "note": "Ready for instant direct download (sample document).",
            }
        if sample_key == "audio":
            return {
                "ok": True,
                "type": "audio",
                "source": "sample",
                "url": "sample:audio",
                "host": "savedock demo",
                "title": "Ambient Chime Loop.wav",
                "filename": "ambient-chime.wav",
                "mime": "audio/wav",
                "ext": "WAV",
                "size": size,
                "sizeText": human_size(size),
                "note": "Lossless stereo sample audio (44.1 kHz WAV).",
            }
        if sample_key == "video":
            return {
                "ok": True,
                "type": "video",
                "source": "sample",
                "url": "sample:video",
                "host": "savedock demo",
                "title": "SaveDock Sample Motion Clip",
                "filename": "savedock-sample.mp4",
                "mime": "video/mp4",
                "thumbnail": "/static/samples/sample-photo.png",
                "durationText": "0:04",
                "formats": [
                    {
                        "id": "original",
                        "label": "Original HD",
                        "badge": "MP4",
                        "ext": "MP4",
                        "resolution": "1280×720",
                        "hasAudio": True,
                        "size": size,
                        "sizeText": human_size(size),
                        "mode": "direct",
                        "note": "Direct sample stream",
                    }
                ],
                "audioFormats": [],
            }

    url = validate_public_url(raw_url)
    host = (urllib.parse.urlparse(url).hostname or "").replace("www.", "")

    # 1) Try yt-dlp first for known video/audio platforms
    if YTDLP_AVAILABLE and is_known_video_site(url):
        try:
            video_info = await asyncio.to_thread(extract_with_ytdlp, url)
            if video_info:
                return video_info
        except Exception:
            # Fall through to standard HTTP inspection gracefully
            pass

    # 2) Direct HTTP inspection
    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
        try:
            resp = await fetch_with_safe_redirects(client, "HEAD", url)
            if resp.status_code >= 400 or "content-type" not in resp.headers:
                resp = await fetch_with_safe_redirects(
                    client, "GET", url, headers={"Range": "bytes=0-65535"}
                )
        except httpx.RequestError:
            raise HTTPException(
                status_code=502,
                detail="Could not connect to that link. It may be offline or blocking automated access.",
            )

        if resp.status_code == 403 or resp.status_code == 401:
            raise HTTPException(
                status_code=403,
                detail="This link is private or protected and cannot be fetched directly.",
            )
        if resp.status_code >= 400:
            raise HTTPException(
                status_code=resp.status_code if 400 <= resp.status_code < 600 else 502,
                detail=f"The remote server returned status {resp.status_code}. Please check the link.",
            )

        final_url = str(resp.url)
        content_type = resp.headers.get("content-type", "")
        content_disp = resp.headers.get("content-disposition")
        content_len_header = resp.headers.get("content-length")
        content_len = int(content_len_header) if content_len_header and content_len_header.isdigit() else None
        if resp.status_code == 206 and "content-range" in resp.headers:
            cr = resp.headers["content-range"]
            if "/" in cr and cr.rsplit("/", 1)[1].isdigit():
                content_len = int(cr.rsplit("/", 1)[1])

        kind = classify_media(final_url, content_type)
        filename = infer_filename_from_url_and_headers(final_url, content_disp, content_type)

        if kind == "image":
            # Fetch full image (up to MAX_IMAGE_BYTES) to read exact dimensions & offer resizing/conversion
            img_resp = await fetch_with_safe_redirects(client, "GET", final_url)
            if img_resp.status_code < 400 and len(img_resp.content) <= MAX_IMAGE_BYTES:
                return inspect_image_bytes(
                    img_resp.content, final_url, filename, img_resp.headers.get("content-type", content_type)
                )
            return {
                "ok": True,
                "type": "image",
                "source": "direct",
                "url": final_url,
                "host": host,
                "title": filename,
                "filename": filename,
                "mime": content_type,
                "size": content_len,
                "sizeText": human_size(content_len) or "Auto",
                "canTransform": False,
                "thumbnail": final_url,
                "formats": [
                    {
                        "id": "original",
                        "label": "Original",
                        "maxWidth": 0,
                        "format": os.path.splitext(filename)[1].lstrip(".").upper() or "IMG",
                        "quality": 100,
                        "sizeText": human_size(content_len) or "Auto",
                    }
                ],
            }

        if kind == "video":
            ext = (os.path.splitext(filename)[1].lstrip(".") or "mp4").upper()
            return {
                "ok": True,
                "type": "video",
                "source": "direct",
                "url": final_url,
                "host": host,
                "title": filename,
                "filename": filename,
                "mime": content_type,
                "size": content_len,
                "sizeText": human_size(content_len) or "Auto",
                "formats": [
                    {
                        "id": "original",
                        "label": "Original Quality",
                        "badge": "Direct",
                        "ext": ext,
                        "resolution": "Source",
                        "hasAudio": True,
                        "size": content_len,
                        "sizeText": human_size(content_len) or "Auto",
                        "mode": "direct",
                        "note": "Direct lossless video file",
                    }
                ],
                "audioFormats": [],
            }

        if kind == "webpage":
            # Try yt-dlp for unknown video pages first if available
            if YTDLP_AVAILABLE:
                try:
                    vid = await asyncio.to_thread(extract_with_ytdlp, final_url)
                    if vid and (vid.get("formats") or vid.get("audioFormats")):
                        return vid
                except Exception:
                    pass

            page_resp = await fetch_with_safe_redirects(client, "GET", final_url)
            html_bytes = page_resp.content[:MAX_HTML_BYTES]
            html_text = html_bytes.decode(page_resp.encoding or "utf-8", errors="replace")
            return parse_webpage_media(str(page_resp.url), html_text)

        # Document, audio, archive, or any generic direct file
        ext = (os.path.splitext(filename)[1].lstrip(".") or "FILE").upper()
        return {
            "ok": True,
            "type": kind,
            "source": "direct",
            "url": final_url,
            "host": host,
            "title": filename,
            "filename": filename,
            "mime": content_type.split(";")[0].strip() or "application/octet-stream",
            "ext": ext,
            "size": content_len,
            "sizeText": human_size(content_len) or "Unknown size",
            "note": f"Direct {ext} download ready with no redirect or wait.",
        }


@app.get("/api/preview-image")
async def preview_image(url: str = Query(..., max_length=2048)):
    """Safe image proxy so thumbnails/previews render cleanly without hotlink errors."""
    sample_key = get_builtin_sample_key(url)
    if sample_key == "photo":
        path = sample_file_path("photo")
        if path:
            return FileResponse(path, media_type="image/png")

    safe_url = validate_public_url(url)
    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
        try:
            resp = await fetch_with_safe_redirects(client, "GET", safe_url)
        except httpx.RequestError:
            raise HTTPException(status_code=502, detail="Could not load preview image.")
        if resp.status_code >= 400 or len(resp.content) > MAX_IMAGE_BYTES:
            raise HTTPException(status_code=404, detail="Preview unavailable.")
        mime = resp.headers.get("content-type", "image/jpeg").split(";")[0].strip()
        if not mime.startswith("image/"):
            raise HTTPException(status_code=400, detail="Not an image.")
        return Response(
            content=resp.content,
            media_type=mime,
            headers={"Cache-Control": "public, max-age=3600"},
        )


@app.get("/api/download")
async def download_file(
    request: Request,
    url: str = Query(..., max_length=2048),
    filename: Optional[str] = Query(None, max_length=160),
    mode: str = Query("direct", max_length=20),
    format_id: Optional[str] = Query(None, max_length=64),
    img_format: str = Query("original", max_length=16),
    max_width: int = Query(0, ge=0, le=8000),
    quality: int = Query(90, ge=40, le=100),
):
    client_ip = request.client.host if request.client else "unknown"
    check_rate_limit(client_ip)

    # Built-in demo samples
    sample_key = get_builtin_sample_key(url)
    if sample_key:
        path = sample_file_path(sample_key)
        if not path:
            raise HTTPException(status_code=404, detail="Sample file not found.")
        if sample_key == "photo" and (img_format != "original" or max_width > 0):
            out_bytes, mime, out_name = transform_image_bytes(
                path.read_bytes(), img_format, max_width, quality, filename or "Hunza-Valley-Lake"
            )
            return Response(
                content=out_bytes,
                media_type=mime,
                headers={"Content-Disposition": f'attachment; filename="{out_name}"'},
            )
        out_name = sanitize_filename(filename or path.name, path.name)
        mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        return FileResponse(path, media_type=mime, filename=out_name)

    safe_url = validate_public_url(url)

    # Mode 1: yt-dlp video/audio download
    if mode == "ytdlp" and YTDLP_AVAILABLE:
        tmpdir = tempfile.mkdtemp(prefix="savedock_")
        out_tmpl = os.path.join(tmpdir, "%(title).100s.%(ext)s")
        ydl_opts = {
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "format": format_id or "best",
            "outtmpl": out_tmpl,
            "socket_timeout": 20,
            "http_headers": {"User-Agent": USER_AGENT},
        }
        try:
            def _run_dl() -> str:
                with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                    info = ydl.extract_info(safe_url, download=True)
                    return ydl.prepare_filename(info)

            downloaded_path = await asyncio.to_thread(_run_dl)
            if not os.path.exists(downloaded_path):
                # Fallback: pick first file in tmpdir
                files = list(Path(tmpdir).iterdir())
                if not files:
                    raise HTTPException(status_code=500, detail="Video extraction failed to produce a file.")
                downloaded_path = str(files[0])
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(
                status_code=502,
                detail="Could not download that video quality right now. Try another quality or link.",
            )

        out_name = sanitize_filename(filename or os.path.basename(downloaded_path), "video.mp4")
        mime = mimetypes.guess_type(out_name)[0] or "application/octet-stream"
        file_size = os.path.getsize(downloaded_path)

        def iter_and_cleanup():
            try:
                with open(downloaded_path, "rb") as f:
                    while chunk := f.read(64 * 1024):
                        yield chunk
            finally:
                try:
                    for item in Path(tmpdir).iterdir():
                        item.unlink(missing_ok=True)
                    Path(tmpdir).rmdir()
                except Exception:
                    pass

        return StreamingResponse(
            iter_and_cleanup(),
            media_type=mime,
            headers={
                "Content-Disposition": f'attachment; filename="{out_name}"',
                "Content-Length": str(file_size),
            },
        )

    # Mode 2: Image resize / format conversion
    if mode == "image":
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
            resp = await fetch_with_safe_redirects(client, "GET", safe_url)
            if resp.status_code >= 400:
                raise HTTPException(status_code=502, detail="Could not fetch that image.")
            if len(resp.content) > MAX_IMAGE_BYTES:
                raise HTTPException(status_code=413, detail="Image is too large to convert; try Original download.")
            base_name = filename or infer_filename_from_url_and_headers(
                str(resp.url), resp.headers.get("content-disposition"), resp.headers.get("content-type"), "image"
            )
            out_bytes, mime, out_name = transform_image_bytes(
                resp.content, img_format, max_width, quality, base_name
            )
            return Response(
                content=out_bytes,
                media_type=mime,
                headers={"Content-Disposition": f'attachment; filename="{out_name}"'},
            )

    # Mode 3: Direct streaming proxy for any file (video, PDF, ZIP, DOCX, audio, etc.)
    client = httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers={"User-Agent": USER_AGENT})
    try:
        current = safe_url
        req = None
        resp = None
        for _ in range(MAX_REDIRECTS):
            req = client.build_request("GET", current)
            resp = await client.send(req, stream=True)
            if resp.status_code in (301, 302, 303, 307, 308) and resp.headers.get("location"):
                next_url = urllib.parse.urljoin(current, resp.headers["location"])
                await resp.aclose()
                current = validate_public_url(next_url)
                continue
            break
        if resp is None or resp.status_code >= 400:
            if resp is not None:
                await resp.aclose()
            await client.aclose()
            raise HTTPException(status_code=502, detail="Remote server refused or failed the download.")
    except HTTPException:
        raise
    except httpx.RequestError:
        await client.aclose()
        raise HTTPException(status_code=502, detail="Could not stream that file.")

    content_type = resp.headers.get("content-type", "application/octet-stream").split(";")[0].strip()
    out_name = sanitize_filename(
        filename
        or infer_filename_from_url_and_headers(
            str(resp.url), resp.headers.get("content-disposition"), content_type
        ),
        "savedock-file",
    )
    out_headers = {"Content-Disposition": f'attachment; filename="{out_name}"'}
    if resp.headers.get("content-length") and resp.headers["content-length"].isdigit():
        if int(resp.headers["content-length"]) <= MAX_DIRECT_STREAM_BYTES:
            out_headers["Content-Length"] = resp.headers["content-length"]

    async def stream_body():
        total = 0
        try:
            async for chunk in resp.aiter_bytes(chunk_size=64 * 1024):
                total += len(chunk)
                if total > MAX_DIRECT_STREAM_BYTES:
                    break
                yield chunk
        finally:
            await resp.aclose()
            await client.aclose()

    return StreamingResponse(stream_body(), media_type=content_type, headers=out_headers)


@app.post("/api/contact")
async def submit_contact(payload: ContactRequest):
    # Clean acknowledgment for the Contact page (ready to hook into SMTP/Resend in production)
    return {
        "ok": True,
        "message": "Thank you! Your message has been received. We typically respond within 24–48 hours.",
    }


@app.get("/robots.txt", response_class=PlainTextResponse)
async def robots_txt():
    return "User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: /sitemap.xml\n"


@app.get("/ads.txt", response_class=PlainTextResponse)
async def ads_txt():
    return "# Replace pub-0000000000000000 with your Google AdSense publisher ID before going live:\n# google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\n"


@app.get("/sitemap.xml")
async def sitemap_xml(request: Request):
    base = str(request.base_url).rstrip("/")
    pages = ["", "/about", "/privacy", "/terms", "/dmca", "/contact"]
    urls = "".join(
        f"<url><loc>{base}{p}</loc><changefreq>weekly</changefreq></url>"
        for p in pages
    )
    xml = f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>'
    return Response(content=xml, media_type="application/xml")


# Mount static files
if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


# Clean SPA / policy routes for AdSense & SEO crawlers
@app.get("/", response_class=HTMLResponse)
@app.get("/about", response_class=HTMLResponse)
@app.get("/privacy", response_class=HTMLResponse)
@app.get("/terms", response_class=HTMLResponse)
@app.get("/dmca", response_class=HTMLResponse)
@app.get("/contact", response_class=HTMLResponse)
async def serve_app():
    index_file = STATIC_DIR / "index.html"
    if not index_file.exists():
        return HTMLResponse("<h1>SaveDock is starting up...</h1>", status_code=200)
    return FileResponse(index_file, media_type="text/html")
