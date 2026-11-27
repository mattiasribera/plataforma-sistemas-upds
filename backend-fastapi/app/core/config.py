from pydantic import ValidationInfo, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Placeholder OAuth Web client ID of "Sign in with Google", the default of
# `Settings.GOOGLE_CLIENT_ID`. Set GOOGLE_CLIENT_ID to your own Google Cloud
# client ID (public, it ships in the browser) or GOOGLE_LOGIN_ENABLED=false.
GOOGLE_CLIENT_ID_PUBLICO = "CHANGE_ME.apps.googleusercontent.com"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    DATABASE_URL: str = ""
    JWT_SECRET: str = ""
    # Comma-separated browser origins allowed by CORS. Empty (the default) adds no
    # CORS middleware at all, so deployments that do not set it are unchanged.
    CORS_ORIGINS: str = ""
    # Files of the asignacion module (shift report photos...). Empty = the
    # backend's own `data/asignacion` folder (git-ignored, mounted volume in prod).
    ASIGNACION_DATA_DIR: str = ""
    # Sign in with Google (GIS ID token). An empty value (e.g. a compose
    # `${GOOGLE_CLIENT_ID:-}` passthrough) falls back to the default.
    GOOGLE_CLIENT_ID: str = GOOGLE_CLIENT_ID_PUBLICO
    GOOGLE_LOGIN_ENABLED: bool = True
    # Rate limiting (app/core/rate_limit.py). Failed logins count over 15 minutes:
    # per account from one IP, and per IP across accounts. The API cap is per IP
    # per minute; the whole campus may share one public IP, so keep it generous.
    RATE_LIMIT_ENABLED: bool = True
    LOGIN_MAX_FAILURES: int = 5
    LOGIN_IP_MAX_FAILURES: int = 100
    RATE_LIMIT_API_PER_MINUTE: int = 1200
    # Comma-separated client IPs exempt from the per-IP caps (e.g. the campus
    # public egress shared by everyone); per-account login limits still apply.
    RATE_LIMIT_TRUSTED_IPS: str = ""
    # Public portfolio demo (docs/DEMO.md): one-click sign-in as a seeded demo
    # account (`POST /api/auth/demo`). Off by default; never enable it on a real
    # deployment, since anyone could then enter as the demo Jefe.
    DEMO_MODE: bool = False
    # Demo sign-ins per client IP per minute (subject to RATE_LIMIT_ENABLED).
    DEMO_LOGIN_PER_MINUTE: int = 30

    @field_validator("GOOGLE_CLIENT_ID", "GOOGLE_LOGIN_ENABLED", mode="before")
    @classmethod
    def _empty_is_unset(cls, value: object, info: ValidationInfo) -> object:
        if isinstance(value, str) and not value.strip():
            return GOOGLE_CLIENT_ID_PUBLICO if info.field_name == "GOOGLE_CLIENT_ID" else True
        return value.strip() if isinstance(value, str) else value

    @property
    def rate_limit_trusted_ips(self) -> frozenset[str]:
        return frozenset(
            i.strip() for i in self.RATE_LIMIT_TRUSTED_IPS.split(",") if i.strip()
        )

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @model_validator(mode="after")
    def _require_env(self):
        missing = [k for k in ("DATABASE_URL", "JWT_SECRET") if not getattr(self, k)]
        if missing:
            raise ValueError(f"Falta {', '.join(missing)}")
        return self


settings = Settings()
