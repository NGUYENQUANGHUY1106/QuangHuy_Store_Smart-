import os
import subprocess
import sys
from secrets import token_urlsafe

import pytest


@pytest.mark.parametrize("missing", ["POSTGRES_DB", "DJANGO_SECRET_KEY"])
def test_missing_required_configuration_fails_without_sqlite(missing: str) -> None:
    env = os.environ.copy()
    env["PYTHON_DOTENV_DISABLED"] = "1"
    env.pop(missing, None)
    result = subprocess.run(
        [sys.executable, "manage.py", "check"],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode != 0
    assert f"Missing required environment variable: {missing}" in result.stderr


def test_debug_off_rejects_weak_signing_secret() -> None:
    env = {
        **os.environ,
        "DJANGO_DEBUG": "false",
        "DJANGO_ALLOWED_HOSTS": "127.0.0.1",
        "DJANGO_SECRET_KEY": "weak-test-key",
    }
    result = subprocess.run(
        [sys.executable, "manage.py", "check"],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode != 0
    assert "Non-debug settings require a strong key" in result.stderr
    assert "weak-test-key" not in result.stderr


@pytest.mark.parametrize(
    ("debug", "sslmode", "expected"),
    [
        ("true", "require", False),
        ("false", "prefer", False),
        ("false", "require", True),
    ],
)
def test_production_settings_disable_demo_payments(
    debug: str, sslmode: str, expected: bool
) -> None:
    result = subprocess.run(
        [
            sys.executable,
            "-c",
            "from config.settings import PAYMENT_SANDBOX_ENABLED; "
            "assert PAYMENT_SANDBOX_ENABLED is False",
        ],
        env={
            **os.environ,
            "APP_ENV": "production",
            "DJANGO_DEBUG": debug,
            "DJANGO_SECRET_KEY": token_urlsafe(64),
            "DJANGO_ALLOWED_HOSTS": "shop.example.test",
            "POSTGRES_SSLMODE": sslmode,
            "PAYMENT_SANDBOX_ENABLED": "true",
        },
        capture_output=True,
        text=True,
        check=False,
    )
    assert (result.returncode == 0) == expected
    if not expected:
        assert "Production requires DEBUG off and PostgreSQL TLS" in result.stderr
