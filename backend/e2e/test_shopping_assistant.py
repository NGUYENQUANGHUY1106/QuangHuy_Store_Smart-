import asyncio
import sys
from os import environ

import pytest
from playwright.sync_api import expect, sync_playwright

from apps.catalog.models import (
    Brand,
    Category,
    InventoryBalance,
    Product,
    ProductVariant,
)
from apps.identity.models import User
from apps.orders.models import Order
from apps.shopping_assistant.models import Message


@pytest.mark.django_db(transaction=True)
def test_shopping_assistant_customer_cod_and_staff_reply(live_server):
    origin = environ.get("QHS_E2E_WEB_ORIGIN", "http://127.0.0.1:5276")
    assert live_server.url == environ.get(
        "QHS_E2E_LIVE_ORIGIN", "http://127.0.0.1:8103"
    )
    password = "OnlyForIsolatedAssistantTest2026!"
    for user, role in (("buyer", User.Role.CUSTOMER), ("staff", User.Role.ADMIN)):
        email = f"{user}-assistant@example.test"
        User.objects.create_user(
            username=email,
            email=email,
            password=password,
            role=role,
        )
    product = Product.objects.create(
        name="Mizuno E2E Pro",
        slug="mizuno-e2e-pro",
        brand=Brand.objects.create(name="Mizuno", slug="mizuno"),
        category=Category.objects.create(name="Giày bóng đá", slug="giay"),
    )
    variant = ProductVariant.objects.create(
        product=product,
        sku="E2E-43",
        size="43",
        color="Đen",
        unit_price=750000,
    )
    inventory = InventoryBalance.objects.create(variant=variant, stock_qty=3)
    alternate = ProductVariant.objects.create(
        product=product, sku="E2E-43-O", size="43", color="Cam", unit_price=950000
    )
    InventoryBalance.objects.create(variant=alternate, stock_qty=2)
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome")
        shopper = browser.new_page(viewport={"width": 390, "height": 844})
        shopper.goto(f"{origin}/login")
        shopper.get_by_role("textbox", name="Email").fill(
            "buyer-assistant@example.test"
        )
        shopper.locator('input[type="password"]').fill(password)
        shopper.get_by_role("button", name="Đăng nhập", exact=True).click()
        expect(shopper).to_have_url(f"{origin}/")
        shopper.get_by_role("button", name="Mở trợ lý mua sắm").click()
        dialog = shopper.get_by_role("dialog", name="Trợ lý mua sắm")
        text = dialog.get_by_role("textbox", name="Tin nhắn cho trợ lý")
        text.fill("Mizuno E2E Pro còn size 43?")
        text.press("Enter")
        dialog.get_by_label("Màu / Size").select_option(str(variant.pk))
        expect(
            dialog.get_by_text("Đã chọn Mizuno E2E Pro", exact=False)
        ).to_be_visible()
        text.fill("Thêm vào giỏ hàng")
        text.press("Enter")
        expect(dialog.get_by_text("Đã thêm 1", exact=False)).to_be_visible()
        expect(shopper.get_by_label("Giỏ hàng, 1 sản phẩm")).to_be_attached()
        dialog.get_by_role("button", name="Mua ngay", exact=True).click()
        dialog.get_by_label("Người nhận").fill("Test receiver")
        dialog.get_by_label("Số điện thoại").fill("0900000000")
        dialog.get_by_label("Địa chỉ giao").fill("1 Sample Street")
        dialog.get_by_label("Ghi chú đơn hàng").fill("Leave at desk")
        dialog.get_by_role("button", name="Lấy báo giá").click()
        expect(dialog.get_by_text("Tổng thanh toán COD")).to_be_visible()
        keys = []

        def lose_first_checkout_response(route):
            if route.request.method != "POST":
                return route.continue_()
            keys.append(route.request.headers["idempotency-key"])
            response = route.fetch()
            if len(keys) == 1:
                assert response.status == 201
                return route.abort()
            assert response.status == 200
            return route.fulfill(response=response)

        shopper.route("**/checkout/orders", lose_first_checkout_response)
        confirm = dialog.get_by_role("button", name="Xác nhận đặt hàng")
        confirm.click()
        expect(dialog.get_by_role("alert")).to_be_visible()
        confirm.click()
        expect(
            dialog.get_by_text("Đặt hàng thành công!", exact=False).last
        ).to_be_visible()
        assert len(keys) == 2 and keys[0] == keys[1]

        dialog.get_by_role("button", name="Gặp nhân viên").click()
        expect(dialog.get_by_text("Yêu cầu đã được gửi", exact=False)).to_be_visible()
        admin = browser.new_page()
        admin.goto(f"{origin}/admin/login")
        admin.get_by_role("textbox", name="Email").fill("staff-assistant@example.test")
        admin.locator('input[type="password"]').fill(password)
        admin.get_by_role("button", name="Đăng nhập", exact=True).click()
        expect(admin).to_have_url(f"{origin}/admin")
        admin.get_by_role("link", name="Trợ lý mua sắm").click()
        conversations = admin.get_by_label("Khách hàng")
        expect(conversations.locator("option")).to_have_count(2)
        conversations.select_option(index=1)
        admin.get_by_label("Phản hồi của nhân viên").fill("Đã nhận yêu cầu của bạn.")
        admin.get_by_role("button", name="Gửi phản hồi").click()
        expect(
            dialog.get_by_text("Đã nhận yêu cầu của bạn.", exact=False)
        ).to_be_visible(
            timeout=12000,
        )
        browser.close()

    inventory.refresh_from_db()
    assert inventory.stock_qty == 2
    assert Order.objects.count() == 1
    assert Order.objects.get().address_snapshot["note"] == "Leave at desk"
    assert Message.objects.filter(role="order").count() == 1
