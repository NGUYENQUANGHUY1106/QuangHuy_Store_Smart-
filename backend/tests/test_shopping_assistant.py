from datetime import timedelta
from typing import Any
from unittest.mock import patch

import pytest
from django.core.cache import cache
from django.core.management import call_command
from django.test import Client
from django.utils import timezone
from requests import Timeout

from apps.catalog.models import (
    Brand,
    Category,
    InventoryBalance,
    Product,
    ProductVariant,
)
from apps.identity.models import User
from apps.orders.models import Order
from apps.shopping_assistant.models import Conversation, Message
from tests.auth_headers import auth_headers

pytestmark = pytest.mark.django_db


def test_conversational_cod_collects_address_and_requires_confirmation(
    client: Client,
    catalog: ProductVariant,
) -> None:
    buyer = User.objects.create_user(username="bot-checkout-buyer")
    headers = auth_headers(buyer)
    first = turn(client, "hi", **headers)
    thread = first["id"]
    assert "Chào bạn" in first["messages"][-1]["text"]
    for prompt, expected in (
        ("Vapor 16 Pro size 43 màu xanh", "còn hàng"),
        ("Lấy cho tôi 2 đôi", "Tên người nhận"),
        ("Nguyễn Văn A", "Số điện thoại"),
        ("0912345678", "địa chỉ đầy đủ"),
        ("12 Đường ABC, Hà Nội", "Tổng COD 1.500.000 đ"),
        ("ghi chú: Giao sau giờ làm", "Tổng COD 1.500.000 đ"),
        ("ok", "Nhắn `Xác nhận đặt hàng`"),
    ):
        result = turn(client, prompt, thread, **headers)
        assert expected in result["messages"][-1]["text"]
        assert not Order.objects.filter(user=buyer).exists()
    data = turn(client, "Xác nhận đặt hàng", thread, **headers)
    order = Order.objects.get(user=buyer)
    assert order.address_snapshot["street"] == "12 Đường ABC, Hà Nội"
    assert order.address_snapshot["note"] == "Giao sau giờ làm"
    assert any(message["role"] == "order" for message in data["messages"])
    assert "Phiếu xác nhận COD" in data["messages"][-1]["text"]
    assert "0912345678" not in str(data["messages"])
    assert InventoryBalance.objects.get(variant=catalog).stock_qty == 1
    repeat = turn(client, "Xác nhận đặt hàng", thread, **headers)
    assert order.number in repeat["messages"][-1]["text"]
    assert Order.objects.filter(user=buyer).count() == 1


def test_conversational_checkout_keeps_quantity_and_requotes(
    client: Client,
    catalog: ProductVariant,
) -> None:
    buyer = User.objects.create_user(username="assistant-requote-buyer")
    headers = auth_headers(buyer)
    data = turn(client, "Vapor 16 Pro", **headers)
    thread = data["id"]
    turn(client, "Mua 2 đôi", thread, **headers)
    data = turn(client, "Size 43", thread, **headers)
    assert "Tên người nhận" in data["messages"][-1]["text"]
    data = turn(
        client,
        "Tên: Nguyễn Văn A; SĐT: 0912345678; địa chỉ: 12 Đường ABC, Hà Nội",
        thread,
        **headers,
    )
    assert "Tổng COD 1.500.000 đ" in data["messages"][-1]["text"]
    assert "0912345678" not in str(data["messages"])
    InventoryBalance.objects.filter(variant=catalog).update(stock_qty=1)
    data = turn(client, "Xác nhận đơn hàng", thread, **headers)
    assert "Hiện còn 1" in data["messages"][-1]["text"]
    assert not Order.objects.filter(user=buyer).exists()
    data = turn(client, "1", thread, **headers)
    assert "Tổng COD 750.000 đ" in data["messages"][-1]["text"]
    ProductVariant.objects.filter(pk=catalog.pk).update(unit_price=800000)
    result = turn(client, "Xác nhận đơn hàng", thread, **headers)
    assert "báo giá lại" in result["messages"][-1]["text"]
    assert not Order.objects.filter(user=buyer).exists()
    data = turn(client, "Báo giá lại", thread, **headers)
    assert "Tổng COD 800.000 đ" in data["messages"][-1]["text"]
    turn(client, "Xác nhận đơn hàng", thread, **headers)
    assert Order.objects.get(user=buyer).total == 800000


@pytest.fixture(autouse=True)
def prepare() -> None:
    cache.clear()


@pytest.fixture
def catalog() -> ProductVariant:
    category = Category.objects.create(name="Giày bóng đá", slug="giay-bong-da")
    brand = Brand.objects.create(name="Nike", slug="nike")
    product = Product.objects.create(
        name="Nike Mercurial Vapor 16 Pro",
        slug="vapor-16-pro",
        brand=brand,
        category=category,
    )
    alternate = Product.objects.create(
        name="Nike Phantom GX Pro",
        slug="phantom-gx-pro",
        brand=brand,
        category=category,
    )
    for model, sku, size, color, stock in (
        (product, "V16-43-B", "43", "Xanh dương", 3),
        (product, "V16-43-R", "43", "Đỏ", 0),
        (product, "V16-42-R", "42", "Đỏ", 1),
        (alternate, "GX-43-B", "43", "Đen", 2),
    ):
        variant = ProductVariant.objects.create(
            product=model,
            sku=sku,
            size=size,
            color=color,
            unit_price=750000,
        )
        InventoryBalance.objects.create(variant=variant, stock_qty=stock)
    return ProductVariant.objects.get(sku="V16-43-B")


def turn(
    client: Client,
    text: str,
    conversation: str | None = None,
    **headers: Any,
) -> dict[str, Any]:
    response = client.post(
        "/shopping-assistant",
        {"text": text, "conversation": conversation},
        content_type="application/json",
        **headers,
    )
    assert response.status_code == 200, response.content
    result: dict[str, Any] = response.json()
    return result


def test_catalog_typo_context_and_live_availability(
    client: Client,
    catalog: ProductVariant,
) -> None:
    data = turn(client, "Vpaor 16 Pro còn size 43 không?")
    thread = data["id"]
    card = data["messages"][-1]["cards"][0]
    assert card["slug"] == "vapor-16-pro"
    assert [v["size"] for v in card["variants"]] == ["43"]
    assert card["variants"][0]["unit_price"] == "750000.00"
    assert (
        turn(client, "Còn màu nào?", thread)["messages"][-1]["cards"][0]["variants"][0][
            "color"
        ]
        == "Xanh dương"
    )
    assert (
        turn(client, "Màu đỏ giá bao nhiêu?", thread)["messages"][-1]["cards"][0][
            "variants"
        ]
        == []
    )
    assert (
        turn(client, "Size 45?", thread)["messages"][-1]["cards"][0]["variants"] == []
    )
    data = turn(client, "Chuyển sang Phantom GX size 43", thread)
    assert data["messages"][-1]["cards"][0]["slug"] == "phantom-gx-pro"
    assert turn(client, "Không-tồn-tại-444", thread)["messages"][-1]["cards"] == []
    assert len(turn(client, "Nike size 43", thread)["messages"][-1]["cards"]) == 2
    InventoryBalance.objects.filter(variant=catalog).update(stock_qty=0)
    assert (
        turn(client, "Vapor 16 Pro còn size 43?", thread)["messages"][-1]["cards"][0][
            "variants"
        ]
        == []
    )


def test_catalog_availability_questions_in_everyday_vietnamese(
    client: Client,
    catalog: ProductVariant,
) -> None:
    with patch("apps.shopping_assistant.views.select_tool") as provider:
        for question, expected in (
            ("có vapor 16 ko", {"vapor-16-pro"}),
            ("có nike không", {"vapor-16-pro", "phantom-gx-pro"}),
            ("Shop có giày Nike không ạ?", {"vapor-16-pro", "phantom-gx-pro"}),
            ("có Vapor 15 ko?", set()),
        ):
            response = client.post(
                "/shopping-assistant",
                {"text": question, "use_ai": True},
                content_type="application/json",
            )
            assert response.status_code == 200
            assert {
                item["slug"] for item in response.json()["messages"][-1]["cards"]
            } == expected
        provider.assert_not_called()
    InventoryBalance.objects.filter(variant=catalog).update(stock_qty=0)
    answer = turn(client, "có vapor 16 size 43 không")["messages"][-1]
    assert answer["cards"][0]["slug"] == "vapor-16-pro"
    assert not answer["cards"][0]["variants"]


def test_ai_failure_and_pii_handling(
    client: Client,
    catalog: ProductVariant,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("SHOP_ASSISTANT_GEMINI_KEY", "test-key")
    monkeypatch.setenv("SHOP_ASSISTANT_GEMINI_MODEL", "test-model")
    with patch(
        "apps.shopping_assistant.provider.requests.post", side_effect=Timeout
    ) as call:
        data = client.post(
            "/shopping-assistant",
            {"text": "Vapor 16 Pro size 43", "use_ai": True},
            content_type="application/json",
        ).json()
        assert data["messages"][-1]["cards"][0]["slug"] == "vapor-16-pro"
        assert call.call_count == 1
        data = client.post(
            "/shopping-assistant",
            {"text": "Email private@example.test", "use_ai": True},
            content_type="application/json",
        ).json()
        assert "private@example.test" not in data["messages"][0]["text"]
        assert call.call_count == 1


def test_support_owner_and_retention(client: Client) -> None:
    buyer = User.objects.create_user(username="owner-buyer")
    outsider = User.objects.create_user(username="outsider")
    staff = User.objects.create_user(username="assistant-staff", role=User.Role.ADMIN)
    data = turn(client, "Gặp nhân viên", **auth_headers(buyer))
    assert data["support_requested"]
    identifier = data["id"]
    assert (
        client.get(
            "/shopping-assistant",
            HTTP_X_ASSISTANT_CONVERSATION=identifier,
            **auth_headers(outsider),
        ).status_code
        == 404
    )
    assert (
        client.get("/admin/shopping-assistant", **auth_headers(buyer)).status_code
        == 403
    )
    assert (
        client.post(
            f"/admin/shopping-assistant/{identifier}",
            {"text": "Chào bạn"},
            content_type="application/json",
            **auth_headers(staff),
        ).status_code
        == 200
    )
    messages = client.get("/shopping-assistant", **auth_headers(buyer)).json()[
        "messages"
    ]
    assert messages[-1]["text"] == "Chào bạn"
    assert messages[-1]["role"] == "staff"
    Conversation.objects.filter(pk=identifier).update(
        updated_at=timezone.now() - timedelta(days=35)
    )
    assert (
        client.get("/shopping-assistant", **auth_headers(buyer)).json()["messages"]
        == []
    )
    call_command("purge_shopping_assistant")
    assert not Message.objects.filter(conversation_id=identifier).exists()


def test_assistant_cod_is_atomic_and_replay_safe(
    client: Client,
    catalog: ProductVariant,
) -> None:
    buyer = User.objects.create_user(username="cod-buyer")
    outsider = User.objects.create_user(username="cod-outsider")
    headers = auth_headers(buyer)
    thread = turn(client, "Vapor 16 Pro size 43", **headers)["id"]
    direct = {"variant_id": str(catalog.pk), "qty": 1}
    quote = client.post(
        "/checkout/quote",
        {"direct_item": direct},
        content_type="application/json",
        **headers,
    )
    assert quote.status_code == 200
    payload = {
        "assistant_conversation": thread,
        "direct_item": direct,
        "payment_method": "COD",
        "quote_token": quote.json()["quote_token"],
        "address_snapshot": {
            "receiver": "Buyer",
            "phone": "0900000000",
            "street": "Sample street",
            "note": "Leave at desk",
        },
    }
    key: dict[str, Any] = {"HTTP_IDEMPOTENCY_KEY": "assistant-idempotency-test"}
    assert (
        client.post(
            "/checkout/orders", payload, content_type="application/json", **key
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/checkout/orders",
            payload,
            content_type="application/json",
            **key,
            **auth_headers(outsider),
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/checkout/orders",
            {**payload, "payment_method": "BANK_TRANSFER"},
            content_type="application/json",
            **key,
            **headers,
        ).status_code
        == 400
    )
    for expected in (201, 200):
        response = client.post(
            "/checkout/orders",
            payload,
            content_type="application/json",
            **key,
            **headers,
        )
        assert response.status_code == expected, response.content
    order = Order.objects.get(user=buyer)
    assert Message.objects.filter(conversation_id=thread, role="order").count() == 1
    assert order.address_snapshot["note"] == "Leave at desk"
    assert InventoryBalance.objects.get(variant=catalog).stock_qty == 2
    assert (
        "Chờ xác nhận"
        in turn(client, order.number, thread, **headers)["messages"][-1]["text"]
    )
    assert (
        "Không tìm thấy"
        in turn(client, order.number, **auth_headers(outsider))["messages"][-1]["text"]
    )
