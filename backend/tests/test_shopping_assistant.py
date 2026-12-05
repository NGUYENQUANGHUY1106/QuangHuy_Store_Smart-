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
    client: Client, catalog: ProductVariant, monkeypatch: pytest.MonkeyPatch
) -> None:
    configure_hybrid(monkeypatch)
    with patch("apps.shopping_assistant.views.assistant_turn") as provider:
        provider.return_value = None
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
        assert provider.call_count == 1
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
            {"text": "Vapor 16 Pro size 43 hop voi chan be khong?", "use_ai": True},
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


def gemini_response(*parts: dict[str, Any]) -> Any:
    from unittest.mock import Mock

    response = Mock(status_code=200, headers={})
    response.json.return_value = {
        "candidates": [{"content": {"role": "model", "parts": list(parts)}}]
    }
    return response


def test_gemini_multi_tool_and_ordered_memory(
    client: Client, catalog: ProductVariant, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SHOP_ASSISTANT_GEMINI_KEY", "test-key")
    monkeypatch.setenv("SHOP_ASSISTANT_GEMINI_MODEL", "test-model")
    call = {"name": "search_catalog", "args": {"query": "vapor 16 size 43"}}
    with patch(
        "apps.shopping_assistant.provider.requests.post",
        side_effect=[
            gemini_response(
                {"functionCall": call, "thoughtSignature": "retain-me"},
                {
                    "functionCall": {
                        "name": "search_catalog",
                        "args": {"query": "phantom gx"},
                    }
                },
            ),
            gemini_response({"text": "Hai mẫu có trong danh sách."}),
            gemini_response({"text": "Bạn muốn thử mẫu Phantom GX?"}),
        ],
    ) as provider:
        data = client.post(
            "/shopping-assistant",
            {"text": "So sanh hai mau giay", "use_ai": True},
            content_type="application/json",
        ).json()
        assert [card["slug"] for card in data["messages"][-1]["cards"]] == [
            "vapor-16-pro",
            "phantom-gx-pro",
        ]
        contents = provider.call_args_list[1].kwargs["json"]["contents"]
        assert contents[1]["parts"][0]["thoughtSignature"] == "retain-me"
        variant = contents[2]["parts"][0]["functionResponse"]["response"]["products"][0]
        assert variant["matching_in_stock"][0]["unit_price"] == "750000.00"
        followup = client.post(
            "/shopping-assistant",
            {"text": "mau thu hai", "use_ai": True, "conversation": data["id"]},
            content_type="application/json",
        ).json()
        assert "Phantom GX" in followup["messages"][-1]["text"]
        prompt = provider.call_args.kwargs["json"]["contents"]
        assert prompt[0]["parts"][0]["text"] == "So sanh hai mau giay"
        assert "phantom-gx-pro" in prompt[-1]["parts"][0]["text"]


def test_gemini_cannot_commit_order_and_checkout_stays_local(
    client: Client, catalog: ProductVariant, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SHOP_ASSISTANT_GEMINI_KEY", "test-key")
    monkeypatch.setenv("SHOP_ASSISTANT_GEMINI_MODEL", "test-model")
    buyer = User.objects.create_user(username="ai-customer")
    headers = auth_headers(buyer)
    with patch(
        "apps.shopping_assistant.provider.requests.post",
        side_effect=[
            gemini_response({"functionCall": {"name": "create_order", "args": {}}}),
            gemini_response(
                {
                    "functionCall": {
                        "name": "prepare_purchase",
                        "args": {
                            "slug": "vapor-16-pro",
                            "size": "43",
                            "color": "Xanh dương",
                            "quantity": 2,
                        },
                    }
                }
            ),
        ],
    ) as provider:
        data = client.post(
            "/shopping-assistant",
            {"text": "Tu van roi lay hai doi Vapor", "use_ai": True},
            content_type="application/json",
            **headers,
        ).json()
        assert "Tên người nhận" in data["messages"][-1]["text"]
        assert not Order.objects.filter(user=buyer).exists()
        thread = data["id"]
        data = turn(
            client,
            "Tên: Khách thử; SĐT: 0912345678; địa chỉ: 12 Đường ABC, Hà Nội",
            thread,
            **headers,
        )
        assert data["checkout_preview"]["total"] == "1500000.00"
        assert data["checkout_preview"]["street"].startswith("12 ")
        assert "0912345678" not in str(data["messages"])
        old_key = data["checkout_preview"]["confirmation"]
        changed = turn(client, "so luong 1", thread, **headers)
        assert changed["checkout_preview"]["total"] == "750000.00"
        for key, status in (
            (old_key, 409),
            (changed["checkout_preview"]["confirmation"], 200),
        ):
            assert not Order.objects.filter(user=buyer).exists()
            result = client.post(
                "/shopping-assistant",
                {
                    "text": "xac nhan dat hang",
                    "conversation": thread,
                    "checkout_confirmation": key,
                },
                content_type="application/json",
                **headers,
            )
            assert result.status_code == status
        assert result.json()["checkout_preview"] is None
        assert Order.objects.filter(user=buyer).count() == 1
        assert provider.call_count == 2


def test_selection_and_cart_use_same_variant_on_followups(
    client: Client, catalog: ProductVariant
) -> None:
    from apps.cart.models import CartItem

    buyer = User.objects.create_user(username="selected-variant-buyer")
    headers = auth_headers(buyer)
    black = ProductVariant.objects.get(sku="GX-43-B")
    for color, size, sku in (("Cam", "42", "GX-42-O"), ("Đen", "42", "GX-42-B")):
        variant = ProductVariant.objects.create(
            product=black.product, sku=sku, size=size, color=color, unit_price=810000
        )
        InventoryBalance.objects.create(variant=variant, stock_qty=3)
    black42 = ProductVariant.objects.get(sku="GX-42-B")
    thread = turn(client, "Tôi muốn mua Nike Phantom", **headers)["id"]
    chosen_color = turn(client, "Màu đen", thread, **headers)
    assert chosen_color["selection"]["color"] == black.color
    assert "variant_id" not in chosen_color["selection"]
    selection = turn(client, "Size 42 nhé", thread, **headers)
    assert selection["selection"]["variant_id"] == str(black42.id)
    assert selection["selection"]["color"] == "Đen"
    assert selection["messages"][-1]["cards"] == []
    assert "Đã chọn" in selection["messages"][-1]["text"]
    turn(client, "Lấy hai đôi", thread, **headers)
    result = turn(client, "Thêm vào giỏ hàng", thread, **headers)
    assert result["cart_changed"] is True
    assert CartItem.objects.get(cart__user=buyer, variant=black42).qty == 2
    rejected = turn(client, "Bỏ vào giỏ giúp tôi", thread, **headers)
    assert rejected["cart_changed"] is False
    assert "không đủ tồn kho" in rejected["messages"][-1]["text"]
    changed = turn(client, "Đổi sang size 43", thread, **headers)
    assert changed["selection"]["variant_id"] == str(black.id)
    assert changed["selection"]["color"] == "Đen"
    assert changed["selection"]["quantity"] == 2
    added = turn(client, "Cho tôi thêm một đôi nữa", thread, **headers)
    assert added["selection"]["quantity"] == 3


def test_card_selection_default_address_and_natural_confirmation(
    client: Client, catalog: ProductVariant
) -> None:
    from apps.identity.models import Address

    buyer = User.objects.create_user(username="card-default-buyer")
    Address.objects.create(
        user=buyer,
        receiver="Người nhận",
        phone="0900000000",
        street="12 Đường thử nghiệm",
        is_default=True,
    )
    headers = auth_headers(buyer)
    thread = turn(client, "Vapor 16 Pro", **headers)["id"]
    response = client.post(
        "/shopping-assistant",
        {
            "conversation": thread,
            "product": catalog.product.slug,
            "variant_id": str(catalog.id),
            "quantity": 2,
        },
        content_type="application/json",
        **headers,
    )
    assert response.status_code == 200
    assert response.json()["selection"]["variant_id"] == str(catalog.id)
    preview = turn(client, "Lên đơn cho tôi", thread, **headers)["checkout_preview"]
    assert preview["street"] == "12 Đường thử nghiệm"
    assert preview["quantity"] == 2
    assert preview["payment_method"] == "COD"
    assert not Order.objects.filter(user=buyer).exists()
    turn(client, "Đặt luôn đi", thread, **headers)
    turn(client, "Chốt đơn", thread, **headers)
    order = Order.objects.get(user=buyer)
    assert order.address_snapshot["street"] == preview["street"]
    assert str(order.total) == preview["total"]
    assert Order.objects.filter(user=buyer).count() == 1


def test_choose_non_default_addresses_and_online_handoff(
    client: Client, catalog: ProductVariant
) -> None:
    from apps.identity.models import Address

    buyer = User.objects.create_user(username="multiple-addresses-buyer")
    outsider = User.objects.create_user(username="multiple-addresses-outsider")
    for customer, street in (
        (buyer, "Đường Một"),
        (buyer, "Đường Hai"),
        (outsider, "Riêng tư"),
    ):
        Address.objects.create(
            user=customer, street=street, receiver="Khách", phone="0912345678"
        )
    headers = auth_headers(buyer)
    thread = turn(client, "Vapor 16 Pro size 43 màu xanh", **headers)["id"]
    result = turn(client, "Mua ngay", thread, **headers)
    assert {item["street"] for item in result["shipping_choices"]} == {
        "Đường Một",
        "Đường Hai",
    }
    assert "Riêng tư" not in str(result)
    quote = turn(client, "Chọn địa chỉ 2", thread, **headers)
    assert (
        quote["checkout_preview"]["street"] == result["shipping_choices"][1]["street"]
    )
    online = turn(client, "Tôi muốn thanh toán online", thread, **headers)
    assert online["messages"][-1]["text"] == "online_checkout"
    assert online["checkout_preview"] is None
    assert not Order.objects.filter(user=buyer).exists()


def configure_hybrid(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_ENABLED", "true")
    monkeypatch.setenv("AI_REQUIRE_REDIS", "false")
    monkeypatch.setenv("AI_PRIMARY_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini")
    monkeypatch.setenv("GEMINI_MODEL", "test-with-tools")
    monkeypatch.setenv("AI_MAX_RETRIES", "0")
    monkeypatch.delenv("REDIS_URL", raising=False)


def hybrid_turn(
    client: Client, text: str, thread: str | None = None, **headers: Any
) -> Any:
    response = client.post(
        "/shopping-assistant",
        {"text": text, "conversation": thread, "use_ai": True},
        content_type="application/json",
        **headers,
    )
    assert response.status_code == 200, response.content
    return response.json()


@pytest.mark.parametrize(
    ("failure", "env"),
    [
        ("minute", {"AI_RATE_LIMIT_PER_MINUTE": "0"}),
        ("day", {"AI_RATE_LIMIT_PER_DAY": "0"}),
        ("redis", {"REDIS_URL": "redis://127.0.0.1:1/0"}),
    ],
)
def test_purchase_continues_without_provider_budget(
    client: Client,
    catalog: ProductVariant,
    monkeypatch: pytest.MonkeyPatch,
    failure: str,
    env: dict[str, str],
) -> None:
    from apps.cart.models import CartItem
    from apps.identity.models import Address
    from apps.shopping_assistant.ai_runtime import reserve

    configure_hybrid(monkeypatch)
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    assert reserve("guest:test") == failure
    user = User.objects.create_user(username=f"hybrid-buyer-{failure}")
    Address.objects.create(
        user=user,
        is_default=True,
        receiver="Người nhận",
        phone="0901234567",
        street="12 Đường Giả Lập",
    )
    headers = auth_headers(user)
    with patch("apps.shopping_assistant.provider.requests.post") as remote:
        ambiguous = hybrid_turn(client, "Vì sao chân bè khó chọn giày?", **headers)
        thread = ambiguous["id"]
        lookup = hybrid_turn(client, "Có Vapor 16 Pro không?", thread, **headers)
        assert lookup["messages"][-1]["cards"][0]["slug"] == catalog.product.slug
        hybrid_turn(client, "Màu xanh dương", thread, **headers)
        selection = hybrid_turn(client, "Size 43 nhé", thread, **headers)
        assert selection["selection"]["variant_id"] == str(catalog.pk)
        product = hybrid_turn(client, "Thêm vào giỏ hàng", thread, **headers)
        assert product["cart_changed"]
        assert CartItem.objects.get(cart__user=user, variant=catalog).qty == 1
        assert (
            "750.000"
            in hybrid_turn(client, "Tính tổng tiền giỏ hàng", thread, **headers)[
                "messages"
            ][-2]["text"]
        )
        preview = hybrid_turn(client, "Lên đơn cho tôi", thread, **headers)
        assert preview["checkout_preview"]["street"] == "12 Đường Giả Lập"
        hybrid_turn(client, "Đặt luôn đi", thread, **headers)
        hybrid_turn(client, "Chốt đơn", thread, **headers)
        assert Order.objects.filter(user=user).count() == 1
        remote.assert_not_called()


@pytest.mark.parametrize(
    ("provider_name", "host"),
    [
        ("openai", "api.openai.com"),
        ("groq", "api.groq.com"),
    ],
)
def test_provider_fallback_uses_same_tools_and_history(
    client: Client,
    catalog: ProductVariant,
    monkeypatch: pytest.MonkeyPatch,
    provider_name: str,
    host: str,
) -> None:
    from unittest.mock import Mock

    configure_hybrid(monkeypatch)
    monkeypatch.setenv("AI_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("AI_FALLBACK_PROVIDER", provider_name)
    monkeypatch.setenv(f"{provider_name.upper()}_API_KEY", "test-backup")
    monkeypatch.setenv(f"{provider_name.upper()}_MODEL", "test-with-tools")
    quota = Mock(
        status_code=429, headers={"Retry-After": "60"}, text="RESOURCE_EXHAUSTED"
    )
    call = {
        "id": "c-1",
        "function": {
            "name": "search_catalog",
            "arguments": '{"query":"vapor 16","size":"43"}',
        },
    }
    result = Mock(status_code=200, headers={})
    result.json.return_value = {"choices": [{"message": {"tool_calls": [call]}}]}
    final = Mock(status_code=200, headers={})
    final.json.return_value = {
        "choices": [{"message": {"content": "Tôi tìm được mẫu Vapor còn hàng."}}],
        "usage": {"prompt_tokens": 120, "completion_tokens": 20},
    }
    with patch(
        "apps.shopping_assistant.provider.requests.post",
        side_effect=[quota, result, final, final],
    ) as requests_mock:
        first = hybrid_turn(client, "Có Vapor 16 Pro không?")
        answer = hybrid_turn(client, "Vì sao Vapor ôm chân hơn?", first["id"])
        assert answer["messages"][-1]["cards"][0]["slug"] == catalog.product.slug
        body = requests_mock.call_args_list[2].kwargs["json"]
        assert body["messages"][-1]["tool_call_id"] == "c-1"
        assert "750000.00" in body["messages"][-1]["content"]
        assert "vapor-16-pro" in body["messages"][1]["content"]
        hybrid_turn(client, "Vì sao bề mặt sân ảnh hưởng lựa chọn?", first["id"])
        assert host in requests_mock.call_args.args[0]
        assert (
            sum(
                "googleapis.com" in call.args[0]
                for call in requests_mock.call_args_list
            )
            == 1
        )
    admin = User.objects.create_user(username="hybrid-admin", role=User.Role.ADMIN)
    data = client.get("/admin/shopping-assistant", **auth_headers(admin)).json()[
        "ai_usage"
    ]
    assert data["providers"]["gemini"]["quota"] == 1
    assert data["providers"][provider_name]["input"] == 240
    assert data["turns"]["fallback"] == 2


def test_public_answer_cache_never_includes_conversation(
    client: Client,
    catalog: ProductVariant,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure_hybrid(monkeypatch)
    first = hybrid_turn(client, "Có Vapor 16 Pro không?")
    with patch(
        "apps.shopping_assistant.provider.requests.post",
        return_value=gemini_response({"text": "Đế TF dùng cho sân cỏ nhân tạo."}),
    ) as remote:
        one = hybrid_turn(client, "TF là gì?", first["id"])
        two = hybrid_turn(client, "TF là gì?")
        assert one["id"] != two["id"]
        assert one["messages"][-1]["text"] == two["messages"][-1]["text"]
        assert remote.call_count == 1
        assert "vapor" not in str(remote.call_args.kwargs["json"]["contents"]).lower()


def test_all_providers_unavailable_does_not_retry_on_next_turn(
    client: Client, catalog: ProductVariant, monkeypatch: pytest.MonkeyPatch
) -> None:
    from unittest.mock import Mock

    configure_hybrid(monkeypatch)
    monkeypatch.setenv("AI_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("AI_FALLBACK_PROVIDER", "ollama")
    monkeypatch.setenv("OLLAMA_MODEL", "test-local-model")
    unavailable = Mock(status_code=503, headers={"Retry-After": "60"})
    with patch(
        "apps.shopping_assistant.provider.requests.post",
        side_effect=[Timeout(), unavailable],
    ) as remote:
        one = hybrid_turn(client, "Vì sao giày da ôm chân hơn?")
        two = hybrid_turn(client, "Vì sao giày tổng hợp nhẹ hơn?", one["id"])
        assert two["id"] == one["id"]
        assert remote.call_count == 2
        assert "max_tokens" in remote.call_args.kwargs["json"]
        known = hybrid_turn(client, "Có Vapor 16 Pro không?", one["id"])
        assert known["messages"][-1]["cards"][0]["slug"] == catalog.product.slug
