import re
from collections.abc import Callable
from decimal import Decimal
from typing import Any
from uuid import uuid4

from django.core import signing
from rest_framework.exceptions import APIException

from apps.catalog.models import Product, ProductVariant
from apps.identity.models import Address, User
from apps.orders.serializers import CheckoutAddressSerializer
from apps.orders.views import CheckoutView, checkout_pricing, normalize_voucher_code

from .catalog import normalize
from .models import Conversation

CONFIRM = {
    "xac nhan",
    "xac nhan dat hang",
    "xac nhan don hang",
    "dong y dat hang",
    "chot don",
}
STATUS = {
    "PENDING": "Chờ xác nhận",
    "CONFIRMED": "Đã xác nhận",
    "SHIPPING": "Đang giao",
    "COMPLETED": "Hoàn thành",
    "CANCELLED": "Đã hủy",
}
BUY = re.compile(r"\b(dat hang|dat mua|mua|lay cho|lay \d|chot don)\b")
QUANTITY = re.compile(
    r"\b(?:so luong|lay(?: cho toi)?|mua|doi thanh)\s+(\d{1,4})\b"
    r"|\b(\d{1,4})\s*(?:doi|cai|san pham)\b"
)
ADDRESS_FIELD = re.compile(
    r"(?:^|[;\n])\s*(họ tên|tên|người nhận|sđt|số điện thoại|điện thoại|địa chỉ)"
    r"\s*:\s*([^;\n]+)",
    re.I,
)
ADDRESS_STEP = {
    "ho ten": "receiver",
    "ten": "receiver",
    "nguoi nhan": "receiver",
    "sdt": "phone",
    "so dien thoai": "phone",
    "dien thoai": "phone",
    "dia chi": "street",
}


def requested_quantity(plain: str) -> int | None:
    match = QUANTITY.search(plain)
    return int(match.group(1) or match.group(2)) if match else None


def money(value: str) -> str:
    return f"{Decimal(value):,.0f}".replace(",", ".") + " đ"


def ask_missing(
    address: dict[str, Any],
    ask: Callable[[str, str], tuple[str, dict[str, Any]]],
) -> tuple[str, dict[str, Any]]:
    if not address.get("receiver"):
        return ask("Tên người nhận là gì?", "receiver")
    if not address.get("phone"):
        return ask("Số điện thoại người nhận là gì?", "phone")
    return ask("Bạn gửi địa chỉ đầy đủ gồm số nhà, đường và tỉnh/thành nhé.", "street")


def advance(
    conversation: Conversation,
    user: User,
    text: str,
    context: dict[str, Any],
) -> tuple[str, dict[str, Any]]:
    plain = normalize(text)
    draft = dict(context.get("checkout", {}))
    stage = draft.get("stage")
    if plain in {"huy", "huy dat hang", "dung dat hang"}:
        context.pop("checkout", None)
        return "Đã hủy bản nháp. Bạn có thể chọn mẫu khác bất cứ lúc nào.", context

    variant = (
        ProductVariant.objects.select_related("product", "inventory")
        .filter(
            pk=context["variant_id"],
            is_active=True,
            product__status=Product.Status.PUBLISHED,
        )
        .first()
        if context.get("variant_id")
        else None
    )
    if not variant:
        context.pop("checkout", None)
        return (
            "Bạn cho tôi đúng tên mẫu, màu và size còn hàng để chọn một biến thể nhé.",
            context,
        )

    def ask(prompt: str, next_stage: str) -> tuple[str, dict[str, Any]]:
        draft["stage"] = next_stage
        context["checkout"] = draft
        return prompt, context

    quantity = requested_quantity(plain)
    address = draft.setdefault("address", {})
    if not stage:
        qty = quantity if quantity is not None else context.get("quantity")
        draft["quantity"] = int(qty) if qty is not None else 1
        draft["payment_method"] = "COD"
        draft["shipping_method"] = "STANDARD"
    elif stage == "quantity":
        if quantity is None and re.fullmatch(r"[0-9]{1,4}", text.strip()):
            quantity = int(text.strip())
        if quantity is None:
            return ask("Bạn nhập số lượng bằng số, ví dụ `2`.", "quantity")
        draft["quantity"] = quantity
    elif (
        stage in {"confirm", "requote"}
        and quantity is not None
        and plain.startswith(("so luong ", "doi thanh "))
    ):
        draft["quantity"] = quantity
        stage = "requote"

    stock = getattr(variant, "inventory", None)
    available = stock.stock_qty if stock else 0
    count = draft["quantity"]
    context["quantity"] = count
    if not available:
        context.pop("checkout", None)
        return "Biến thể này vừa hết hàng. Bạn hỏi màu hoặc size khác nhé.", context
    if not 1 <= count <= available:
        return ask(f"Hiện còn {available}. Bạn muốn lấy bao nhiêu?", "quantity")

    if stage == "confirm" and plain in CONFIRM:
        try:
            response = CheckoutView.create_order(user, draft["payload"], draft["key"])
        except APIException:
            draft.pop("payload", None)
            draft.pop("key", None)
            return ask(
                "Giá hoặc tồn kho vừa thay đổi. Nhắn `báo giá lại` để xem lại.",
                "requote",
            )
        if response.status_code not in (200, 201):
            return ask(
                "Chưa tạo được đơn. Bạn có thể nhắn `báo giá lại` để thử lại.",
                "confirm",
            )
        order = response.data
        context.pop("checkout", None)
        context["last_order"] = order["number"]
        context["last_order_id"] = order["id"]
        return (
            f"Phiếu xác nhận COD · {order['number']}\n"
            f"Trạng thái: {STATUS[order['status']]}\n"
            f"{variant.product.name} · {variant.color} · "
            f"Size {variant.size} × {count}\n"
            f"Tiền hàng {money(order['subtotal'])} · Giảm {money(order['discount'])}\n"
            f"Vận chuyển {money(order['shipping'])}\n"
            f"Cần trả khi nhận hàng: {money(order['total'])}.",
            context,
        )
    note_match = re.match(r"^ghi\s+chú\s*:\s*(.{1,400})$", text, re.I)
    voucher_match = re.match(r"^voucher\s*:\s*([A-Za-z0-9_-]{1,60})$", text, re.I)
    if (
        stage == "confirm"
        and plain not in {"bao gia lai", "doi dia chi"}
        and not (note_match or voucher_match)
    ):
        return ask(
            "Nhắn `Xác nhận đặt hàng` để tạo đơn, `đổi địa chỉ` để sửa, "
            "hoặc `hủy đặt hàng` để dừng.",
            "confirm",
        )

    if not stage or (stage == "quantity" and not address.get("street")):
        saved = Address.objects.filter(user=user)
        default = saved.filter(is_default=True).first()
        if default is not None:
            plain = "dia chi mac dinh"
            stage = "saved"
        elif not address and saved.exists():
            draft["choices"] = [
                str(pk) for pk in saved.values_list("pk", flat=True)[:15]
            ]
            return ask(
                "Bạn chọn địa chỉ đã lưu bên dưới hoặc nhắn `địa chỉ mới`.",
                "saved",
            )
        else:
            customer_name = user.get_full_name().strip()
            if customer_name:
                address.setdefault("receiver", customer_name)
            if re.fullmatch(r"(?:0|\+84)[0-9]{9}", user.phone):
                address.setdefault("phone", user.phone)
            if not ADDRESS_FIELD.search(text):
                return ask_missing(address, ask)
            stage = "street"
    if stage == "saved":
        if plain in {"dia chi moi", "doi dia chi", "khong"}:
            draft["address"] = {}
            draft.pop("address_id", None)
            return ask("Tên người nhận là gì?", "receiver")
        addresses = Address.objects.filter(user=user)
        index = re.fullmatch(r"(?:chon dia chi |dia chi )?([0-9]{1,2})", plain)
        choices = draft.get("choices", [])
        number = int(index[1]) if index else 0
        saved_address = (
            addresses.filter(pk=choices[number - 1]).first()
            if 1 <= number <= len(choices)
            else addresses.filter(is_default=True).first()
            if plain in {"dia chi mac dinh", "dung dia chi mac dinh"}
            else None
        )
        if saved_address is None:
            return ask(
                "Chọn số thứ tự của địa chỉ hoặc nhắn `địa chỉ mới` nhé.", "saved"
            )
        draft["address_id"] = str(saved_address.pk)
        address.update(
            receiver=saved_address.receiver,
            phone=saved_address.phone,
            street=saved_address.street,
            area=saved_address.area,
        )
    if stage in {"confirm", "requote"} and plain == "doi dia chi":
        draft["address"] = {}
        draft.pop("address_id", None)
        return ask("Tên người nhận là gì?", "receiver")
    if stage in {"receiver", "phone", "street"}:
        fields = {
            ADDRESS_STEP[normalize(label)]: value.strip()
            for label, value in ADDRESS_FIELD.findall(text)
        }
        if not fields:
            fields = {stage: text.strip()}
        receiver = fields.get("receiver", "")
        phone_input = re.sub(r"[ .-]", "", fields.get("phone", ""))
        street = fields.get("street", "")
        if 2 <= len(receiver) <= 100 and any(char.isalpha() for char in receiver):
            address["receiver"] = receiver
        if re.fullmatch(r"(?:0|\+84)[0-9]{9}", phone_input):
            address["phone"] = phone_input
        if 8 <= len(street) <= 255 and any(char.isalpha() for char in street):
            address["street"] = street
        if not all(key in address for key in ("receiver", "phone", "street")):
            return ask_missing(address, ask)
    if note_match:
        address["note"] = note_match.group(1).strip()
    if voucher_match:
        draft["voucher"] = voucher_match.group(1)

    form = CheckoutAddressSerializer(data=address)
    if not form.is_valid():
        draft["address"] = {}
        return ask("Thông tin giao hàng chưa hợp lệ. Tên người nhận là gì?", "receiver")
    code = normalize_voucher_code({"voucher_code": draft.get("voucher", "")})
    try:
        amounts, _ = checkout_pricing(user, [(count, variant, stock)], code)
    except APIException:
        draft.pop("voucher", None)
        draft.pop("payload", None)
        return ask(
            "Chưa lấy được báo giá. Nhắn `báo giá lại` hoặc nhập `voucher: MÃ_KHÁC`.",
            "requote",
        )
    draft["payload"] = {
        "assistant_conversation": str(conversation.pk),
        "payment_method": "COD",
        "direct_item": {"variant_id": str(variant.pk), "qty": count},
        "address_snapshot": form.validated_data,
        "voucher_code": code,
        "quote_token": signing.dumps(amounts, salt="checkout-direct"),
    }
    draft["preview"] = {
        "product": variant.product.name,
        "color": variant.color,
        "size": variant.size,
        "quantity": count,
        "subtotal": amounts["subtotal"],
        "discount": amounts["discount"],
        "shipping": amounts["shipping"],
        "total": amounts["total"],
        "payment_method": "COD",
        "recipient": address["receiver"],
        "phone_suffix": address["phone"][-4:],
        "street": address["street"],
    }
    draft["key"] = str(uuid4())
    return ask(
        f"{variant.product.name} · {variant.color} · Size {variant.size} × {count}\n"
        f"Tiền hàng {money(amounts['subtotal'])} · Giảm {money(amounts['discount'])}\n"
        f"Vận chuyển {money(amounts['shipping'])} · "
        f"Tổng COD {money(amounts['total'])}\n"
        "Nếu đúng, nhắn `Xác nhận đặt hàng`. Bạn cũng có thể nhắn "
        "`số lượng 2`, `đổi địa chỉ`, `ghi chú: …` hoặc `voucher: MÃ`.",
        "confirm",
    )
