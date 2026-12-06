import os
from datetime import timedelta
from pathlib import Path

from corsheaders.defaults import default_headers
from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env", override=False)

SEPAY_TEST_ACCOUNT_NUMBER = os.getenv("SEPAY_TEST_ACCOUNT_NUMBER", "").strip()
SEPAY_TEST_WEBHOOK_SECRET = os.getenv("SEPAY_TEST_WEBHOOK_SECRET", "").strip()
SEPAY_LIVE_CHECKOUT_ENABLED = (
    os.getenv("SEPAY_LIVE_CHECKOUT_ENABLED", "false").lower() == "true"
)
SEPAY_LIVE_ACCOUNT_NUMBER = os.getenv("SEPAY_LIVE_ACCOUNT_NUMBER", "").strip()
SEPAY_LIVE_ACCOUNT_HOLDER = os.getenv("SEPAY_LIVE_ACCOUNT_HOLDER", "").strip()
SEPAY_LIVE_WEBHOOK_SECRET = os.getenv("SEPAY_LIVE_WEBHOOK_SECRET", "").strip()


def required(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise ImproperlyConfigured(f"Missing required environment variable: {name}")
    return value


def env_list(name: str) -> list[str]:
    return [value.strip() for value in os.getenv(name, "").split(",") if value.strip()]


SECRET_KEY = required("DJANGO_SECRET_KEY")
DEBUG = os.getenv("DJANGO_DEBUG", "false").lower() == "true"
APP_ENV = os.getenv("APP_ENV", "development").strip().lower()
PAYMENT_SANDBOX_ENABLED = (
    APP_ENV != "production"
    and os.getenv("PAYMENT_SANDBOX_ENABLED", str(DEBUG)).lower() == "true"
)
ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS")
if not DEBUG and (len(SECRET_KEY) < 50 or not ALLOWED_HOSTS or "*" in ALLOWED_HOSTS):
    raise ImproperlyConfigured(
        "Non-debug settings require a strong key and explicit hosts"
    )
if APP_ENV == "production" and (
    DEBUG
    or os.getenv("POSTGRES_SSLMODE") not in {"require", "verify-ca", "verify-full"}
):
    raise ImproperlyConfigured("Production requires DEBUG off and PostgreSQL TLS")

INSTALLED_APPS = [
    "daphne",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.staticfiles",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "rest_framework",
    "apps.identity",
    "apps.catalog",
    "apps.cart",
    "apps.vouchers",
    "apps.orders",
    "apps.inventory",
    "apps.analytics",
    "apps.reviews",
    "apps.shopping_assistant",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": required("POSTGRES_DB"),
        "USER": required("POSTGRES_USER"),
        "PASSWORD": required("POSTGRES_PASSWORD"),
        "HOST": required("POSTGRES_HOST"),
        "PORT": required("POSTGRES_PORT"),
        "OPTIONS": {
            "connect_timeout": 5,
            "sslmode": os.getenv("POSTGRES_SSLMODE", "prefer"),
        },
    }
}
AUTH_USER_MODEL = "identity.User"
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": f"django.contrib.auth.password_validation.{name}"}
    for name in (
        "UserAttributeSimilarityValidator",
        "MinimumLengthValidator",
        "CommonPasswordValidator",
        "NumericPasswordValidator",
    )
]
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.BCryptSHA256PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]
REST_FRAMEWORK = {
    "EXCEPTION_HANDLER": "config.api_errors.handle_api_error",
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 20,
}
AUTH_TRUSTED_PROXY_HOPS = max(0, int(os.getenv("AUTH_TRUSTED_PROXY_HOPS", "0")))
AUTH_TRUST_CLOUDFLARE_CLIENT_IP = (
    os.getenv("AUTH_TRUST_CLOUDFLARE_CLIENT_IP", "").lower() == "true"
)
AUTH_REDIS_URL = os.getenv("AUTH_REDIS_URL", "").strip()
if AUTH_REDIS_URL:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": AUTH_REDIS_URL,
            "KEY_PREFIX": "qhs",
            "OPTIONS": {"socket_connect_timeout": 2, "socket_timeout": 2},
        }
    }
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=15),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "USER_ID_FIELD": "id",
    "USER_ID_CLAIM": "user_id",
    "CHECK_REVOKE_TOKEN": True,
}
ASSISTANT_AI_REQUIRE_REDIS = not DEBUG
ASSISTANT_PROXY_HOPS = max(0, int(os.getenv("AI_TRUSTED_PROXY_HOPS", "0")))
CORS_ALLOW_ALL_ORIGINS = False
CORS_ALLOW_HEADERS = (*default_headers, "idempotency-key", "x-assistant-conversation")
CORS_ALLOWED_ORIGINS = env_list("DJANGO_CORS_ALLOWED_ORIGINS")
CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
PRODUCT_CHAT_ORIGINS = env_list("PRODUCT_CHAT_ORIGINS") or CORS_ALLOWED_ORIGINS
if "*" in PRODUCT_CHAT_ORIGINS:
    raise ValueError("PRODUCT_CHAT_ORIGINS requires explicit allowed origins")
PRODUCT_CHAT_TTL_SECONDS = max(1, int(os.getenv("PRODUCT_CHAT_TTL_SECONDS", "86400")))
CORS_ALLOW_CREDENTIALS = bool(CORS_ALLOWED_ORIGINS)
CSRF_TRUSTED_ORIGINS = env_list("DJANGO_CSRF_TRUSTED_ORIGINS")
SESSION_ENGINE = "django.contrib.sessions.backends.db"
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SECURE = not DEBUG
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_AGE = 12 * 60 * 60
SESSION_SAVE_EVERY_REQUEST = False
CSRF_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SAMESITE = "Lax"
SECURE_SSL_REDIRECT = not DEBUG
if os.getenv("DJANGO_TRUST_PROXY_HTTPS", "").lower() == "true":
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_HSTS_SECONDS = 0 if DEBUG else 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = APP_ENV == "production"
SECURE_HSTS_PRELOAD = APP_ENV == "production"
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"
APPEND_SLASH = False
LANGUAGE_CODE = "vi"
TIME_ZONE = "Asia/Ho_Chi_Minh"
USE_I18N = True
USE_TZ = True
STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
