"""Collect observable first-party landing page signals from a public URL."""
import http.client
import ipaddress
import re
import socket
import ssl
import time
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit, urlunsplit


class LandingPage(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title = None
        self.description = None
        self.canonical = None
        self.directives = []
        self.structured_data = False
        self._title_parts = None

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if tag == "title":
            self._title_parts = []
        if tag == "meta":
            name = (attrs.get("name") or "").lower()
            content = attrs.get("content") or ""
            if name == "description" and self.description is None:
                self.description = content.strip()[:500]
            if name in {"robots", "googlebot"}:
                self.directives.append(content)
        if tag == "link" and "canonical" in (attrs.get("rel") or "").lower().split():
            self.canonical = self.canonical or attrs.get("href")
        if tag == "script" and attrs.get("type") == "application/ld+json":
            self.structured_data = True

    def handle_data(self, data):
        if self._title_parts is not None:
            self._title_parts.append(data)

    def handle_endtag(self, tag):
        if tag == "title" and self._title_parts is not None:
            self.title = self.title or " ".join("".join(self._title_parts).split())[:250]
            self._title_parts = None


def endpoint(url):
    parts = urlsplit(url)
    port = {"https": 443, "http": 80}.get(parts.scheme)
    if not port or not parts.hostname or parts.username is not None or parts.password is not None:
        raise ValueError("Unsupported website address")
    host = parts.hostname.encode("idna").decode("ascii")
    if parts.port not in {None, port} or not re.fullmatch(r"[A-Za-z0-9.-]{1,253}", host) or "." not in host:
        raise ValueError("Unsupported website host or port")
    target = urlunsplit(("", "", parts.path or "/", parts.query, ""))
    return parts.scheme, host, port, target


def public_ipv4(host, port):
    addresses = socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM)
    public = []
    for info in addresses:
        address = ipaddress.IPv4Address(info[4][0])
        if not address.is_global or address.is_multicast or address.is_reserved:
            raise ValueError("Website resolves to a non-public address")
        public.append(str(address))
    if not public:
        raise ValueError("Website has no public IPv4 address")
    return public[0]


def fetch(url, deadline):
    scheme, host, port, target = endpoint(url)
    ip = public_ipv4(host, port)
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise TimeoutError
    options = {"port": port, "timeout": min(remaining, 5)}
    connection = (http.client.HTTPSConnection(host, context=ssl.create_default_context(), **options)
                  if scheme == "https" else http.client.HTTPConnection(host, **options))
    # Connect to the validated address while preserving the original HTTP Host
    # and, for HTTPS, the hostname used for SNI and certificate verification.
    def dial(_address, timeout, source_address):
        return socket.create_connection((ip, port), timeout, source_address)

    connection._create_connection = dial
    try:
        connection.request("GET", target, headers={"User-Agent": "SocialGenius-WebsiteAudit/1.0",
                            "Accept": "text/html, application/xhtml+xml", "Accept-Encoding": "identity"})
        with connection.getresponse() as response:
            headers = response.getheaders()
            body = bytearray()
            content_type = response.getheader("Content-Type", "").lower()
            if 200 <= response.status < 300 and ("text/html" in content_type or "application/xhtml+xml" in content_type):
                while len(body) < 262144 and time.monotonic() < deadline:
                    chunk = response.read1(min(16384, 262144 - len(body)))
                    if not chunk:
                        break
                    body.extend(chunk)
            return response.status, headers, bytes(body)
    finally:
        connection.close()


def indexing_header(values):
    directives = []
    for value in values:
        scope, colon, body = value.partition(":")
        if colon and scope.strip().lower() not in {"googlebot", "unavailable_after", "max-snippet",
                                                   "max-video-preview", "max-image-preview"}:
            continue
        directives.append(body if scope.strip().lower() == "googlebot" and colon else value)
    return directives


def public_reference(url):
    parts = urlsplit(url)
    return urlunsplit((parts.scheme, parts.netloc, parts.path or "/", "", ""))


def inspect_website(url):
    deadline = time.monotonic() + 12
    target = url
    result = {"state": "unavailable", "source": public_reference(url)}
    try:
        for _ in range(5):
            status, headers, body = fetch(target, deadline)
            header = {key.lower(): value for key, value in headers}
            if status in {301, 302, 303, 307, 308} and header.get("location"):
                target = urljoin(target, header["location"])
                continue
            result.update(state="observed", finalUrl=public_reference(target), status=status,
                          tlsVerified=urlsplit(target).scheme == "https")
            if body:
                page = LandingPage()
                page.feed(body.decode("utf-8", errors="replace"))
                robots_header = [value for key, value in headers if key.lower() == "x-robots-tag"]
                result["signals"] = {
                    "title": page.title, "description": page.description,
                    "canonicalPresent": bool(page.canonical),
                    "noindex": any(re.search(r"\b(?:noindex|none)\b", value, flags=re.I)
                                   for value in [*page.directives, *indexing_header(robots_header)]),
                    "jsonLdPresent": page.structured_data,
                }
            return result
        result["reason"] = "Too many redirects"
    except ssl.SSLCertVerificationError:
        result.update(state="certificate_error", reason="TLS certificate verification failed")
    except (OSError, ValueError, http.client.HTTPException):
        result["reason"] = "The page could not be reached as a public website from the audit service"
    return result
