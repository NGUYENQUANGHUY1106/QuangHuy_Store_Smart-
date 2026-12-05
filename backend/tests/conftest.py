from collections.abc import Iterator
from uuid import uuid4

import pytest
from django.test import override_settings


@pytest.fixture(autouse=True)
def isolated_auth_cache() -> Iterator[None]:
    with override_settings(
        CACHES={
            "default": {
                "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
                "LOCATION": f"tests-{uuid4()}",
            }
        }
    ):
        yield
