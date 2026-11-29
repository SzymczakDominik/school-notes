"""Weryfikacja tokenu Google (ID token) i ograniczenie dostępu do jednego konta."""
import os

from fastapi import HTTPException, Request
from google.auth.transport import requests as g_requests
from google.oauth2 import id_token

_req = g_requests.Request()


def _dev_auth_enabled() -> bool:
    # DEV_AUTH działa wyłącznie lokalnie — na Cloud Run (K_SERVICE ustawione) jest ignorowane.
    return os.getenv("DEV_AUTH") == "1" and not os.getenv("K_SERVICE")


def verify_email(token: str) -> str:
    client_id = os.getenv("GOOGLE_CLIENT_ID", "")
    if not client_id:
        raise HTTPException(500, "Brak GOOGLE_CLIENT_ID w konfiguracji backendu.")
    try:
        info = id_token.verify_oauth2_token(token, _req, client_id)
    except Exception:
        raise HTTPException(401, "Nieprawidłowy lub wygasły token logowania.")
    if not info.get("email_verified"):
        raise HTTPException(403, "Adres e-mail nie jest zweryfikowany.")
    return info["email"]


def require_owner(request: Request) -> str:
    if _dev_auth_enabled():
        return "dev@localhost"
    allowed = os.getenv("ALLOWED_EMAIL", "").strip().lower()
    if not allowed:
        raise HTTPException(500, "Brak ALLOWED_EMAIL w konfiguracji backendu.")
    header = request.headers.get("authorization", "")
    if not header.lower().startswith("bearer "):
        raise HTTPException(401, "Wymagane logowanie.")
    email = verify_email(header[7:].strip())
    if email.strip().lower() != allowed:
        raise HTTPException(403, "To konto nie ma dostępu do aplikacji.")
    return email
