import re
from functools import lru_cache
from typing import Any

from django.db.models import F
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import APIException

from apps.cart.models import CartItem
from apps.identity.models import User
from apps.orders.models import Order
from apps.orders.views import checkout_pricing
from apps.vouchers.models import Voucher

from .ai_runtime import knowledge, number
from .catalog import normalize, search_cards
from .checkout import STATUS, money
from .provider import AiTrace, respond
from .selection import COLOR, FIELDS, SIZE, apply_selection, selection_text

ACTIONS = {
    "cart": "Mở giỏ hàng để xem, đổi số lượng hoặc xóa sản phẩm.",
    "orders": (
        "Mở đơn hàng của bạn. Chọn đơn đang chờ xác nhận để kiểm tra hoặc yêu cầu hủy."
    ),
    "search": "Mở trang tìm sản phẩm.",
    "size_guide": "Mở hướng dẫn đo và chọn size.",
    "support": "Mở trang hỗ trợ của cửa hàng.",
    "login": "Bạn cần đăng nhập để xem thông tin của mình.",
}


def tool(name: str, description: str, **properties: dict[str, Any]) -> dict[str, Any]:
    return {
        "name": name,
        "description": description,
        "parameters": {"type": "OBJECT", "properties": properties},
    }


STRING = {"type": "STRING"}
INTEGER = {"type": "INTEGER"}


class CatalogArguments(serializers.Serializer[dict[str, Any]]):
    query = serializers.CharField(max_length=100, allow_blank=True, default="")
    slug = serializers.SlugField(max_length=240, allow_blank=True, default="")
    size = serializers.CharField(max_length=16, allow_blank=True, default="")
    color = serializers.CharField(max_length=40, allow_blank=True, default="")
    max_price = serializers.IntegerField(
        min_value=1, max_value=1_000_000_000, default=None
    )
    quantity = serializers.IntegerField(min_value=1, max_value=9999, default=None)


TOOLS = [
    tool(
        "search_catalog",
        "Find products and variants, stock, prices, product details and images. "
        "Use a known slug or keywords. Use TF, FG or IC for the relevant surface. "
        "Use max_price in VND, and size and color when relevant.",
        query=STRING,
        slug=STRING,
        size=STRING,
        color=STRING,
        max_price=INTEGER,
    ),
    tool(
        "prepare_purchase",
        "Start a local COD draft for a product and variant. Does not place an order. "
        "Use an exact known slug. Supply quantity only when stated by the customer.",
        slug=STRING,
        size=STRING,
        color=STRING,
        quantity=INTEGER,
    ),
    tool(
        "select_variant",
        "Update the selection. Preserve omitted color, size and quantity.",
        slug=STRING,
        color=STRING,
        size=STRING,
        quantity=INTEGER,
    ),
    tool(
        "prepare_cart",
        "Resolve the selected variant for an explicit request to add it to the cart.",
        slug=STRING,
        color=STRING,
        size=STRING,
        quantity=INTEGER,
    ),
    tool(
        "shop_policies", "Read published store policies and supported checkout flows."
    ),
    tool(
        "check_voucher",
        "Look up one promotion code supplied by the customer.",
        code=STRING,
    ),
    tool("cart_summary", "Show the customer's actual cart or open it to change items."),
    tool(
        "quote_cart",
        "Calculate the user's cart totals and shipping. Optional voucher code.",
        code=STRING,
    ),
    tool("order_status", "Look up the signed-in customer's latest order locally."),
    tool(
        "navigate",
        "Open a customer page, including requesting cancellation in orders.",
        page={"type": "STRING", "enum": list(ACTIONS)},
    ),
]


def cart_reply(user: User, quote: bool = False, code: str = "") -> str:
    items = list(
        CartItem.objects.filter(cart__user=user).select_related(
            "variant__product", "variant__inventory"
        )[:51]
    )
    if not quote:
        answer = (
            "\n".join(
                f"{item.variant.product.name} · {item.variant.color} / "
                f"{item.variant.size} × {item.qty}"
                for item in items[:10]
            )
            or "Giỏ hàng đang trống."
        )
        return answer + (
            "\nMở giỏ hàng để xem các mục còn lại." if len(items) > 10 else ""
        )
    if len(items) > 50:
        return "Mở giỏ hàng để tính tổng cho toàn bộ sản phẩm."
    try:
        amounts, _ = checkout_pricing(
            user,
            [
                (item.qty, item.variant, getattr(item.variant, "inventory", None))
                for item in items
            ],
            code,
        )
    except APIException:
        return "Chưa thể báo giá. Mở giỏ hàng để kiểm tra số lượng hoặc mã giảm giá."
    subtotal = money(amounts["subtotal"])
    discount = money(amounts["discount"])
    shipping = money(amounts["shipping"])
    total = money(amounts["total"])
    return (
        f"Tiền hàng {subtotal} · Giảm {discount}\nVận chuyển {shipping} · Tổng {total}"
    )


PUBLIC_TOPICS = {
    "tf la gi": "tf",
    "fg la gi": "fg",
    "ic la gi": "ic",
    "de tf khac fg nhu the nao": "tf-fg",
}


def assistant_turn(
    text: str,
    context: dict[str, Any],
    policies: str,
    user: User | None,
    trace: AiTrace | None = None,
) -> tuple[str, list[dict[str, Any]], dict[str, Any], str] | None:
    # Reuse identical read-only lookups during one turn, with no cross-turn stock cache.
    find_cards = lru_cache(maxsize=8)(search_cards)
    cards: dict[str, dict[str, Any]] = {}
    next_context = dict(context)
    local_answer = ""
    action = ""
    purchase = False

    def execute(name: str, args: object) -> dict[str, Any] | None:
        nonlocal local_answer, action, purchase
        if not isinstance(args, dict):
            return {"error": "invalid_arguments"}
        if name in {"select_variant", "prepare_cart"}:
            form = CatalogArguments(data=args)
            if (
                args.keys() - {"slug", "color", "size", "quantity"}
                or not form.is_valid()
            ):
                return {"error": "invalid_arguments"}
            values = form.validated_data
            variant = apply_selection(
                next_context,
                slug=values["slug"],
                color=values["color"],
                size=values["size"],
                quantity=values["quantity"],
            )
            local_answer = selection_text(next_context, variant)
            if name == "prepare_cart" and variant:
                next_context["cart_requested"] = True
            return None
        if name in {"search_catalog", "prepare_purchase"}:
            fields = set(CatalogArguments().fields)
            form = CatalogArguments(data=args)
            if args.keys() - fields or not form.is_valid():
                return {"error": "invalid_arguments"}
            filters = form.validated_data
            query = normalize(filters["query"])
            query_size = SIZE.search(query)
            query_color = COLOR.search(query)
            size_in_query = query_size or SIZE.search(normalize(text))
            color_in_query = query_color or COLOR.search(normalize(text))
            if size_in_query:
                filters["size"] = filters["size"] or size_in_query[1]
            if color_in_query:
                filters["color"] = filters["color"] or color_in_query[1]
            end = min(
                (match.start() for match in (query_size, query_color) if match),
                default=len(query),
            )
            filters["query"] = re.sub(r"^mau\s+", "", query[:end]).strip()
            found = (
                find_cards(
                    filters["query"],
                    filters["size"],
                    filters["color"],
                    filters["max_price"],
                    filters["slug"],
                )
                if name == "search_catalog" or filters["slug"] or filters["query"]
                else []
            )
            if name == "search_catalog" and filters["size"] and not filters["slug"]:
                in_stock = [card for card in found if card["variants"]]
                if in_stock:
                    found = in_stock
            if name == "prepare_purchase":
                cards.clear()
                purchase = True
                if not found and not filters["slug"] and not filters["query"]:
                    found = (
                        find_cards("", "", "", None, context.get("slug", ""))
                        if context.get("slug")
                        else []
                    )
                variant = (
                    apply_selection(
                        next_context,
                        slug=found[0]["slug"],
                        color=filters["color"],
                        size=filters["size"],
                        quantity=filters["quantity"],
                    )
                    if len(found) == 1
                    else None
                )
                if filters["quantity"] is not None or not filters["slug"]:
                    next_context["checkout_requested"] = bool(variant)
                    if not variant and len(found) == 1:
                        next_context["pending_checkout"] = True
                local_answer = selection_text(next_context, variant)
                if variant:
                    return None
            for result_card in found:
                card = dict(result_card)
                if purchase and next_context.get("quantity") is not None:
                    card["requested_qty"] = next_context["quantity"]
                cards[card["slug"]] = card
            if len(found) == 1:
                card = found[0]
                next_context.update(
                    slug=card["slug"],
                    name=card["name"],
                    **{key: filters[key] for key in ("size", "color") if filters[key]},
                )
                if len(card["variants"]) == 1:
                    next_context["variant_id"] = card["variants"][0]["id"]
                else:
                    next_context.pop("variant_id", None)
            if purchase:
                return None
            return {
                "products": [
                    {
                        **{
                            key: card[key]
                            for key in ("name", "slug", "description", "from_price")
                        },
                        "matching_in_stock": [
                            {
                                key: variant[key]
                                for key in ("size", "color", "unit_price", "stock_qty")
                            }
                            for variant in card["variants"]
                        ],
                    }
                    for card in found
                ]
            }
        if name == "shop_policies" and not args:
            return {
                "published_policies": policies,
                "checkout_in_chat": "COD, requires final confirmation",
                "size_guide_available": True,
            }
        if name == "check_voucher" and set(args) == {"code"}:
            field = serializers.RegexField(r"\A[A-Za-z0-9_-]{1,32}\Z")
            try:
                code = field.run_validation(args["code"]).upper()
            except serializers.ValidationError:
                return {"error": "invalid_code"}
            now = timezone.now()
            voucher = (
                Voucher.objects.filter(
                    code=code,
                    is_active=True,
                    start_date__lte=now,
                    end_date__gte=now,
                    used_count__lt=F("usage_limit"),
                )
                .values(
                    "code",
                    "name",
                    "discount_type",
                    "value",
                    "max_discount",
                    "min_order_value",
                )
                .first()
            )
            return {
                "active_voucher": {
                    key: str(value) if value is not None else None
                    for key, value in voucher.items()
                }
                if voucher
                else None
            }
        if name == "navigate" and set(args) == {"page"}:
            page = args["page"]
            if not isinstance(page, str) or page not in ACTIONS:
                return {"error": "invalid_page"}
            action, local_answer = page, ACTIONS[page]
            return None
        if name not in {"cart_summary", "quote_cart", "order_status"} or args.keys() - (
            {"code"} if name == "quote_cart" else set()
        ):
            return {"error": "invalid_tool_or_arguments"}
        if user is None:
            action, local_answer = "login", ACTIONS["login"]
            return None
        if name == "order_status":
            order = (
                Order.objects.filter(user=user).order_by("-created_at", "-pk").first()
            )
            action = "orders"
            local_answer = (
                f"Đơn gần nhất {order.number} · {STATUS[order.status]}."
                if order
                else "Tài khoản của bạn chưa có đơn hàng."
            )
            return None

        action = "cart"
        raw_code = args.get("code", "")
        if not isinstance(raw_code, str) or len(raw_code) > 32:
            return {"error": "invalid_code"}
        local_answer = cart_reply(user, name == "quote_cart", raw_code.strip().upper())
        return None

    topic = PUBLIC_TOPICS.get(normalize(text))
    if topic and (cached := knowledge(topic)):
        if trace:
            trace.cache_hit = True
        return cached, [], dict(context), ""

    size = number("AI_HISTORY_TURNS", 3, 4) * 2
    history = context.get("ai_history", [])[-size:] if size else []

    shortlist = context.get("ai_products", [])
    contents = [
        *history,
        {
            "role": "user",
            "parts": [
                {
                    "text": (
                        f"Danh sách trước (theo thứ tự): {shortlist}. "
                        f"Mẫu: {context.get('slug', '')}; "
                        f"size: {context.get('size', '')}; "
                        f"màu: {context.get('color', '')}; "
                        f"số lượng: {context.get('quantity', '')}.\nCâu hỏi: {text}"
                    )
                }
            ],
        },
    ]
    if topic:
        isolated = [{"role": "user", "parts": [{"text": text}]}]
        answer = respond(isolated, [], lambda *_: {"error": "no_tool"}, trace)
        if answer:
            knowledge(topic, answer)
    else:
        answer = respond(contents, TOOLS, execute, trace)
    if answer is None:
        return None
    if answer:
        next_context["ai_history"] = [
            *(history[-(size - 2) :] if size > 2 else []),
            {"role": "user", "parts": [{"text": text}]},
            {"role": "model", "parts": [{"text": answer[:1000]}]},
        ]
    if len(cards) > 1:
        for key in FIELDS:
            if key in context:
                next_context[key] = context[key]
            else:
                next_context.pop(key, None)
    if cards:
        next_context["ai_products"] = [
            {"slug": card["slug"], "name": card["name"]}
            for card in list(cards.values())[:6]
        ]
    return local_answer or answer, list(cards.values())[:6], next_context, action
