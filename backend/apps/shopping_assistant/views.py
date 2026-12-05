import re
import time
from decimal import Decimal
from typing import Any
from uuid import UUID

from django.db import transaction
from django.db.models import QuerySet
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import BaseThrottle, SimpleRateThrottle
from rest_framework.views import APIView

from apps.cart.views import CartItemListView
from apps.identity.models import Address, User
from apps.identity.permissions import IsAdminRole
from apps.orders.models import Order

from .agent import assistant_turn, cart_reply
from .ai_runtime import enabled, public_answer, record, usage
from .catalog import normalize, search_cards
from .checkout import ADDRESS_FIELD, BUY, CONFIRM, STATUS, advance
from .models import AssistantSettings, Conversation, Message, conversation_cutoff
from .provider import AiTrace, redact, remote_configured
from .selection import (
    CART,
    CART_REQUEST,
    COLOR,
    FIELDS,
    PURCHASE,
    SELECTION,
    SIZE,
    apply_selection,
    selection_text,
    spoken_quantity,
)

SUGGESTIONS = [
    "Kiểm tra sản phẩm còn hàng",
    "Tìm giày theo kích thước",
    "Tư vấn chọn giày",
    "Kiểm tra tình trạng đơn hàng",
    "Chính sách đổi trả",
    "Hướng dẫn đặt hàng",
]
ORDER_NUMBER = re.compile(r"\bQHS-[A-Z0-9]+(?:-[A-Z0-9]+)*\b", re.I)


def active() -> QuerySet[Conversation]:
    return Conversation.objects.filter(updated_at__gte=conversation_cutoff())


def settings_data(config: AssistantSettings) -> dict[str, Any]:
    return {
        "enabled": config.enabled,
        "greeting": config.greeting,
        "suggestions": config.suggestions or SUGGESTIONS,
        "policies": config.policies,
        "ai_available": remote_configured(),
    }


def snapshot(
    conversation: Conversation | None, *, customer_view: bool = False
) -> dict[str, Any]:
    if conversation is None:
        return {"id": None, "messages": [], "support_requested": False}
    messages = conversation.messages.order_by("-id").values(
        "id", "role", "text", "cards", "created_at"
    )[:80]
    preview = None
    choices = []
    if customer_view:
        draft = conversation.context.get("checkout", {})
        if draft.get("stage") == "saved" and conversation.owner_id:
            order = draft.get("choices", [])
            addresses = {
                str(row.pk): row
                for row in Address.objects.filter(
                    user_id=conversation.owner_id, pk__in=order
                )
            }
            choices = [
                {
                    "number": i,
                    "street": addresses[key].street,
                    "recipient": addresses[key].receiver,
                }
                for i, key in enumerate(order, 1)
                if key in addresses
            ]
        if draft.get("stage") == "confirm":
            if draft.get("preview"):
                preview = {**draft["preview"], "confirmation": draft.get("key")}
    selected_cards = (
        search_cards("", "", "", None, conversation.context["slug"])
        if customer_view and conversation.context.get("slug")
        else []
    )
    return {
        "checkout_preview": preview,
        "shipping_choices": choices,
        "selection_card": next(iter(selected_cards), None),
        "selection": {
            key: conversation.context[key]
            for key in FIELDS
            if key in conversation.context
        }
        if customer_view
        else None,
        "id": conversation.id,
        "messages": list(reversed(list(messages))),
        "support_requested": conversation.support_requested,
    }


def owner(request: Request) -> User | None:
    return request.user if isinstance(request.user, User) else None


def owned(request: Request) -> Conversation | None:
    conversation = request.headers.get("X-Assistant-Conversation") or request.data.get(
        "conversation"
    )
    queryset = active().filter(owner=owner(request))
    if conversation:
        pk = serializers.UUIDField().run_validation(conversation)
        return get_object_or_404(queryset, pk=pk)
    return queryset.order_by("-updated_at").first() if owner(request) else None


class AssistantThrottle(SimpleRateThrottle):
    rate = "20/min"
    scope = "shopping_assistant"

    def get_cache_key(self, request: Request, view: APIView) -> str:
        ident = (
            f"user:{request.user.pk}"
            if request.user.is_authenticated
            else self.get_ident(request)
        )
        return self.cache_format % {"scope": self.scope, "ident": ident}


class TurnSerializer(serializers.Serializer[dict[str, Any]]):
    text = serializers.CharField(max_length=480, required=False)
    product = serializers.SlugField(max_length=240, required=False)
    checkout_confirmation = serializers.UUIDField(required=False)
    variant_id = serializers.UUIDField(required=False)
    quantity = serializers.IntegerField(min_value=1, max_value=9999, required=False)
    use_ai = serializers.BooleanField(default=False)
    new = serializers.BooleanField(default=False)


CART_READ = re.compile(r"^(?:xem |mo |cho toi xem )?gio hang(?: cua toi| cua minh)?$")
CART_QUOTE = re.compile(
    r"^(?:tinh |xem |kiem tra )?(?:tong tien|tong gia|phi van chuyen|phi ship)"
    r"(?: gio hang| cua gio| cua gio hang| bao nhieu)?$"
)
COMPLEX = re.compile(
    r"\b(?:tu van|so sanh|tai sao|vi sao|nen chon|khac nhau|hop voi|"
    r"chan be|da bong the nao)\b"
)


def ai_actor(request: Request, user: User | None) -> str:
    if user is not None:
        return f"user:{user.pk}"
    # REMOTE_ADDR remains authoritative unless the operator sets trusted proxy hops.
    from django.conf import settings

    proxies = settings.ASSISTANT_PROXY_HOPS
    peer = request.META.get("REMOTE_ADDR", "")
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "").split(",")
    if proxies and len(forwarded) >= proxies:
        peer = forwarded[-proxies].strip()
    return f"guest:{peer}"


def reply(
    request: Request,
    config: AssistantSettings,
    data: dict[str, Any],
    context: dict[str, Any],
    waiting: bool,
) -> tuple[str, list[dict[str, Any]], dict[str, Any], bool, bool]:
    text = data.get("text", "")
    plain = normalize(text)
    if any(
        phrase in plain
        for phrase in ("gap nhan vien", "lien he nhan vien", "gap tu van vien")
    ):
        if not owner(request):
            return (
                "Bạn hãy đăng nhập để cửa hàng có thể tiếp nhận và phản hồi yêu cầu.",
                [],
                context,
                False,
                False,
            )
        return (
            "Yêu cầu đã được gửi tới cửa hàng. "
            "Phản hồi sẽ hiện trong cuộc trò chuyện này.",
            [],
            context,
            True,
            False,
        )
    if waiting:
        return "Tin nhắn đã được chuyển tới nhân viên.", [], context, True, False
    if plain in {"hi", "hello", "hey", "chao", "xin chao", "chao ban", "alo"}:
        return (
            "Chào bạn! Bạn chơi sân cỏ nhân tạo, cỏ tự nhiên hay sân trong nhà? "
            "Bạn có thể cho tôi biết size và ngân sách để tôi tìm giày còn hàng.",
            [],
            context,
            False,
            False,
        )
    order_match = ORDER_NUMBER.search(text)
    if order_match or any(
        phrase in plain
        for phrase in ("trang thai don hang", "tinh trang don hang", "tra cuu don")
    ):
        user = owner(request)
        if user is None:
            return (
                "Bạn cần đăng nhập để tra cứu đơn hàng của mình.",
                [],
                context,
                False,
                False,
            )
        number = order_match.group().upper() if order_match else None
        if not number:
            return (
                "Bạn gửi mã đơn bắt đầu bằng QHS- để tôi kiểm tra nhé.",
                [],
                context,
                False,
                False,
            )
        order = Order.objects.filter(user=user, number=number).values("status").first()
        answer = (
            f"Đơn {number}: {STATUS[order['status']]}."
            if order
            else "Không tìm thấy đơn này trong tài khoản của bạn."
        )
        return answer, [], context, False, not order
    if any(word in plain for word in ("chinh sach", "doi tra", "bao hanh")):
        return (
            public_answer("policies", config.policies)
            or "Cửa hàng chưa công bố nội dung này trong trợ lý. "
            "Bạn có thể chọn Gặp nhân viên.",
            [],
            context,
            False,
            not config.policies,
        )
    if any(
        word in plain
        for word in (
            "huong dan dat hang",
            "huong dan thanh toan",
            "dat hang nhu the nao",
        )
    ):
        return (
            "Chọn sản phẩm, màu và size rồi nhấn Mua ngay. Đăng nhập, lấy báo giá, "
            "kiểm tra địa chỉ và xác nhận đặt hàng. Khung chat hỗ trợ COD.",
            [],
            context,
            False,
            False,
        )
    if any(
        word in plain
        for word in ("huong dan chon size", "chieu dai ban chan", "ban chan")
    ):
        return (
            "Bạn hãy đo chiều dài bàn chân và xem bảng size trên trang chi tiết. "
            "Nếu mẫu chưa có bảng, hãy hỏi nhân viên để được đối chiếu.",
            [],
            context,
            False,
            False,
        )
    slug = data.get("product", "")
    # Peel off conversational wrappers before looking for catalog names.
    availability = re.match(
        r"^(?:(?:shop|minh|cua hang|ben minh)(?: oi)? )?(?:co|con) "
        r"(?!mau\b|size\b|hang\b|\d)(.+)$",
        plain,
    )
    catalog_question = availability.group(1) if availability else plain
    catalog_question = re.sub(r"^(?:hoi )?gia (?:cua )?", "", catalog_question)
    catalog_question = re.sub(r"\s+(?:gia )?bao nhieu$", "", catalog_question)
    catalog_question = re.sub(
        r"(?:\s+(?:khong|ko|k|hong|khong a|ko a|khong ban|ko ban|khong vay))+$",
        "",
        catalog_question,
    )
    followup = bool(
        re.search(
            r"^(con (mau|size)|mau |size |gia |bao nhieu|lay \d|lay cho toi \d|"
            r"mua \d|doi sang (mau|size)|them \d)",
            plain,
        )
    )
    size_match = re.search(r"\b(?:size|co)\s+(\d{2}|xs|s|m|l|xl|xxl)\b", plain)
    color_match = re.search(
        r"\bmau\s+(xanh(?: duong| la)?|do|den|trang|vang|hong|cam|tim|bac|xam|nau)\b",
        plain,
    )
    local_query = re.split(
        r"\b(?:con|size|mau|gia|het|ton kho|duoi)\b", catalog_question, maxsplit=1
    )[0]
    local_query = re.sub(
        r"^(?:kiem tra|tim(?: giay)?|tu van chon|toi can|cho toi xem|so sanh|"
        r"doi sang|chuyen sang|cho toi mua|toi muon mua|muon mua|mua ngay|dat mua|"
        r"dat hang|lay(?: cho toi)?|mua|xem)\s*",
        "",
        local_query,
    ).strip()
    if BUY.search(plain):
        local_query = re.sub(
            r"^(?:[0-9]{1,4}|mot|hai|ba|bon|nam)\s+(?:doi|cai|san pham)\s*",
            "",
            local_query,
        )
    local_query = (
        local_query
        if local_query not in {"san pham", "giay", "", "theo kich thuoc", "giay duoi"}
        else ""
    )
    query = "" if followup or slug else local_query
    same = not query and not slug and followup
    size = (size_match.group(1).upper() if size_match else "") or (
        context.get("size", "") if same else ""
    )
    color = (color_match.group(1) if color_match else "") or (
        context.get("color", "") if same and "con mau" not in plain else ""
    )
    limit = None
    budget = re.search(
        r"\b(?:duoi|toi da)\s+(\d{1,7}(?:[.,]\d{1,3})?)\s*(trieu|tr|k)\b",
        text.lower()
        .replace("triệu", "trieu")
        .replace("dưới", "duoi")
        .replace("tối đa", "toi da"),
    )
    if budget:
        limit = int(
            Decimal(budget.group(1).replace(",", "."))
            * (1000 if budget.group(2) == "k" else 1_000_000)
        )
    limit = limit if type(limit) is int and 0 < limit <= 1_000_000_000 else None
    chosen_slug = slug or (context.get("slug", "") if same else "")
    comparison = re.fullmatch(r"so sanh (.{2,100}?) (?:voi|va) (.{2,100})", plain)
    if comparison:
        compared = {
            card["id"]: card
            for term in comparison.groups()
            for card in search_cards(term, size, color, limit)
        }
        return (
            "Bạn có thể đối chiếu giá và các biến thể còn hàng bên dưới."
            if compared
            else "Tôi chưa tìm đủ mẫu để so sánh. Bạn thử tên đầy đủ nhé.",
            list(compared.values())[:6],
            context,
            False,
            not compared,
        )
    guidance = ""
    surface = ""
    for phrases, outsole, note in (
        (("co nhan tao", "san tf"), "TF", "Sân cỏ nhân tạo: xem các mẫu đế TF."),
        (("trong nha", "futsal"), "IC", "Sân trong nhà: xem các mẫu đế IC."),
        (("co tu nhien", "san fg"), "FG", "Sân cỏ tự nhiên cứng: xem đế FG."),
    ):
        if not chosen_slug and any(phrase in plain for phrase in phrases):
            guidance = note + " "
            clean_query = re.sub(
                r"\b(?:cho )?(?:san )?(?:co nhan tao|co tu nhien|trong nha|futsal)\b",
                "",
                query,
            ).strip()
            query = f"{clean_query} {outsole}".strip()
            surface = outsole
            break
    if any(word in plain for word in ("hau ve", "tien dao", "tien ve", "thu mon")):
        guidance += (
            "Ưu tiên mặt sân và độ vừa chân; bạn có thể lọc thêm theo ngân sách. "
        )
        if "tu van" in plain and not chosen_slug and not guidance.startswith("Sân"):
            query = "giay bong da"
    if not (
        query
        or chosen_slug
        or size
        or limit
        or BUY.search(plain)
        or any(word in plain for word in ("tim giay", "tu van", "san pham con hang"))
    ):
        return (
            "Bạn cho tôi tên mẫu giày, size hoặc ngân sách để kiểm tra nhé. "
            "Nếu cần, bạn có thể chọn Gặp nhân viên.",
            [],
            context,
            False,
            True,
        )
    if slug:
        size = context.get("size", "")
        color = context.get("color", "")
    cards = search_cards(query, size, color, limit, chosen_slug)
    next_context: dict[str, Any] = {"size": size, "color": color, "intent": "catalog"}
    if context.get("buy_pending") or BUY.search(plain):
        next_context["buy_pending"] = True
    if len(cards) == 1:
        next_context.update(slug=cards[0]["slug"], name=cards[0]["name"])
        variants = cards[0]["variants"]
        if len(variants) == 1:
            next_context["variant_id"] = variants[0]["id"]
    qty = spoken_quantity(plain)
    if qty is None and next_context.get("buy_pending") and (same or slug):
        qty = context.get("quantity")
    if qty is not None:
        next_context["quantity"] = qty
        for card in cards:
            card["requested_qty"] = next_context["quantity"]
    available_color = next(
        (row["color"] for card in cards for row in card["variants"]), ""
    )
    filters = (f" size {size}" if size else "") + (
        f" màu {available_color}" if color and available_color else ""
    )
    if len(cards) > 1:
        if any(card["variants"] for card in cards):
            answer = (
                f"Shop có các mẫu sau{filters}. Bạn chọn một mẫu để xem màu và size."
            )
        else:
            answer = f"Shop có các mẫu sau, nhưng chưa có biến thể còn hàng{filters}."
    elif not cards and surface:
        answer = f"Catalog hiện chưa có mẫu đế {surface} khớp với yêu cầu của bạn."
    elif not cards:
        answer = (
            "Chưa tìm thấy mẫu phù hợp. Bạn thử tên mẫu, thương hiệu hoặc size khác."
        )
    elif cards[0]["variants"]:
        answer = f"{cards[0]['name']}{filters} còn hàng theo các lựa chọn bên dưới."
    else:
        answer = f"{cards[0]['name']} hiện không có lựa chọn còn hàng{filters}."
    return guidance + answer, cards, next_context, False, not cards


class ConversationView(APIView):
    permission_classes = [AllowAny]

    def get(self, request: Request) -> Response:
        config = AssistantSettings.objects.first() or AssistantSettings()
        return Response(
            {**snapshot(owned(request), customer_view=True), **settings_data(config)}
        )

    def post(self, request: Request) -> Response:
        form = TurnSerializer(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        config = AssistantSettings.objects.first() or AssistantSettings()
        if not config.enabled:
            return Response({"detail": "Trợ lý đang tạm nghỉ."}, status=503)
        if data["new"]:
            return Response(
                {
                    **snapshot(Conversation.objects.create(owner=owner(request))),
                    **settings_data(config),
                },
                status=201,
            )
        if not any(data.get(key) for key in ("text", "product", "variant_id")):
            return Response({"detail": "Nhập câu hỏi hoặc chọn sản phẩm."}, status=400)
        conversation = owned(request) or Conversation.objects.create(
            owner=owner(request)
        )
        customer = owner(request)
        started = time.monotonic()
        trace = AiTrace(ai_actor(request, customer))
        used_ai = False
        consult = False
        incoming = data.get("text", "")
        plain = normalize(incoming)
        previous = conversation.context
        draft = previous.get("checkout", {})
        in_checkout = bool(draft) and not data.get("product")
        confirmation = data.get("checkout_confirmation")
        if confirmation and (
            plain not in CONFIRM
            or data.get("product")
            or (
                draft
                and (
                    draft.get("stage") != "confirm"
                    or draft.get("key") != str(confirmation)
                )
            )
        ):
            return Response(
                {"detail": "Báo giá đã thay đổi. Hãy xem lại trước khi xác nhận."},
                status=409,
            )
        purchase = bool(PURCHASE.fullmatch(plain)) or bool(
            re.fullmatch(r"(?:lay cho toi|mua) (?:[0-9]+) (?:doi|cai|san pham)", plain)
        )
        cart = bool(CART.fullmatch(plain))
        online = not incoming.endswith("?") and bool(
            re.match(
                r"^(?:(?:toi muon|muon|chon|dung|tra bang) )?"
                r"(?:thanh toan online|vnpay|chuyen khoan)\b",
                plain,
            )
        )
        selected_size = SIZE.search(plain)
        selected_color = COLOR.search(plain)
        quantity = data.get("quantity", spoken_quantity(plain))
        extra = quantity is not None and bool(
            re.fullmatch(r"(?:cho toi )?them .+ nua", plain)
        )
        if extra:
            quantity = (previous.get("quantity") or 1) + quantity
        selection_only = bool(
            data.get("variant_id")
            or (
                previous.get("slug")
                and (
                    (
                        SELECTION.match(plain)
                        and (selected_size or selected_color)
                        and not incoming.endswith("?")
                    )
                    or extra
                    or (
                        quantity is not None and plain.startswith(("lay ", "so luong "))
                    )
                )
            )
        )
        if (
            in_checkout
            and draft.get("stage") == "confirm"
            and plain
            in {
                "dat luon",
                "dat luon di",
                "dat hang di",
                "len don cho toi",
            }
        ):
            incoming = "Xác nhận đặt hàng"
            plain = normalize(incoming)
        cart_read = bool(CART_READ.fullmatch(plain))
        cart_quote = bool(CART_QUOTE.fullmatch(plain))
        checkout_input = (
            in_checkout
            and not cart
            and not selection_only
            and not online
            and not cart_read
            and not cart_quote
        )
        automatic = not conversation.support_requested and (
            checkout_input or plain in CONFIRM
        )
        local_selection = not conversation.support_requested and (
            selection_only or purchase or cart or (online and previous.get("slug"))
        )
        action = ""
        cart_changed = False
        cards: list[dict[str, Any]]
        if automatic or local_selection:
            text, cards, context, support, unresolved = (
                "",
                [],
                dict(previous),
                False,
                False,
            )
        else:
            provider_text = re.sub(
                r"(?:giao (?:về |đến )?)?(?:địa chỉ mặc định|dia chi mac dinh)",
                "",
                incoming,
                flags=re.I,
            ).strip(" ,.")
            private = (
                redact(incoming) != incoming
                or ADDRESS_FIELD.search(incoming)
                or ORDER_NUMBER.search(incoming)
                or any(
                    word in normalize(provider_text)
                    for word in (
                        "dia chi",
                        "so dien thoai",
                        "nguoi nhan",
                        "ho ten",
                        "ma otp",
                        "mat khau",
                        "gap nhan vien",
                        "lien he nhan vien",
                        "gap tu van vien",
                    )
                )
            )
            local = reply(
                request, config, data, previous, conversation.support_requested
            )
            if (cart_read or cart_quote) and not conversation.support_requested:
                action = "cart" if customer else "login"
                local = (
                    cart_reply(customer, cart_quote)
                    if customer
                    else "Bạn cần đăng nhập để xem giỏ hàng của mình.",
                    [],
                    previous,
                    False,
                    False,
                )
            consult = bool(
                data["use_ai"]
                and remote_configured()
                and provider_text
                and not data.get("product")
                and not conversation.support_requested
                and not private
                and not action
                and (local[4] or COMPLEX.search(plain) or CART_REQUEST.search(plain))
            )
            result = (
                assistant_turn(
                    provider_text, previous, config.policies, customer, trace
                )
                if consult
                else None
            )
            used_ai = result is not None
            if result is None:
                text, cards, context, support, unresolved = local
                if consult and not enabled("AI_LOCAL_FALLBACK_ENABLED", True):
                    text, cards, context, unresolved = (
                        "Tư vấn AI đang tạm gián đoạn. Bạn có thể chọn Gặp nhân viên.",
                        [],
                        previous,
                        True,
                    )
                if cards and spoken_quantity(plain) is not None and BUY.search(plain):
                    context["checkout_requested"] = True
                    if not context.get("variant_id"):
                        context["pending_checkout"] = True
                if not support and CART_REQUEST.search(plain) and not cart:
                    text, cards = (
                        "Bạn chọn mẫu, màu và size cần thêm vào giỏ nhé.",
                        [],
                    )
                    context = dict(previous)
                if not support:
                    if context.get("slug") == previous.get("slug"):
                        preserved = {
                            key: previous[key]
                            for key in ("size", "color")
                            if previous.get(key) and not context.get(key)
                        }
                        context = {**previous, **context, **preserved}
                    elif not context.get("slug"):
                        context = {
                            **previous,
                            **{
                                key: value
                                for key, value in context.items()
                                if key not in FIELDS
                            },
                        }
                    for key in ("ai_history", "ai_products"):
                        if key in previous:
                            context.setdefault(key, previous[key])
            else:
                text, cards, context, action = result
                support, unresolved = False, False
        if cards:
            context["ai_products"] = [
                {"slug": card["slug"], "name": card["name"]} for card in cards[:6]
            ]
        agent_cart = context.pop("cart_requested", False)
        if agent_cart and CART_REQUEST.search(plain):
            cart = True
        ready = bool(
            context.pop("checkout_requested", False)
            and context.get("variant_id")
            and not cart
            and not online
        )
        with transaction.atomic():
            if customer and (automatic or local_selection or ready or cart):
                User.objects.select_for_update().only("pk").get(pk=customer.pk)
            locked = Conversation.objects.select_for_update().get(pk=conversation.pk)
            if locked.revision != conversation.revision:
                return Response(
                    {"detail": "Hội thoại vừa cập nhật. Hãy gửi lại câu hỏi."},
                    status=409,
                )
            if (local_selection or cart or online) and not automatic:
                variant = apply_selection(
                    context,
                    slug=data.get("product", ""),
                    color=selected_color[1] if selected_color else "",
                    size=selected_size[1] if selected_size else "",
                    quantity=quantity,
                    variant_id=str(data.get("variant_id", "")),
                )
                if data.get("variant_id") and not variant:
                    return Response(
                        {"detail": "Biến thể không thuộc sản phẩm này."}, status=400
                    )
                text = selection_text(context, variant)
                changed = any(context.get(key) != previous.get(key) for key in FIELDS)
                if changed:
                    context.pop("last_order", None)
                    if draft and draft.get("stage") in {"confirm", "requote"}:
                        context["checkout"] = {
                            **draft,
                            "stage": "requote",
                            "quantity": context.get("quantity", 1),
                        }
                        automatic = True
                if online and not cart:
                    automatic = False
                    if variant is not None:
                        context.pop("checkout", None)
                        action = "online_checkout"
                        text = (
                            "Bạn kiểm tra địa chỉ và chọn phương thức thanh toán "
                            "trên trang thanh toán. Tôi chưa tạo đơn."
                        )
                elif cart:
                    automatic = False
                    if customer is None:
                        text, action = (
                            "Bạn đăng nhập để thêm sản phẩm vào giỏ từ tin nhắn nhé.",
                            "login",
                        )
                    elif variant:
                        count = context.get("quantity", 1)
                        if not 1 <= count <= 9999:
                            text = "Số lượng phải là số nguyên dương."
                        else:
                            response = CartItemListView.add_item(
                                customer, variant.pk, count
                            )
                            if response.status_code in (200, 201):
                                cart_changed = True
                                context["cart_id"] = str(customer.cart.pk)
                                text = (
                                    f"Đã thêm {count} × {variant.product.name} · "
                                    f"{variant.color} / {variant.size} vào giỏ hàng."
                                )
                                action = "cart"
                            else:
                                text = response.data["error"]["message"]
                elif (
                    variant
                    and (purchase or context.get("pending_checkout"))
                    and not context.get("last_order")
                ):
                    context.pop("pending_checkout", None)
                    automatic = True
                elif selection_only and draft and not variant:
                    context.pop("checkout", None)
                elif purchase and not variant:
                    context["pending_checkout"] = True
                elif purchase and context.get("last_order"):
                    text = f"Đơn {context['last_order']} đã được ghi nhận."
            elif context.get("slug") and not automatic and not support:
                apply_selection(context)
            if automatic or (ready and not local_selection):
                if customer is None:
                    text = "Bạn đăng nhập để tôi tiếp tục đặt đơn COD cho bạn nhé."
                    action = "login"
                elif not in_checkout and plain in CONFIRM:
                    last = previous.get("last_order")
                    text = (
                        f"Đơn {last} đã được ghi nhận. "
                        "Bạn có thể mở phiếu xác nhận ở trên."
                        if last
                        else "Chưa có báo giá nào để xác nhận. Bạn chọn mẫu trước nhé."
                    )
                else:
                    context.pop("buy_pending", None)
                    text, context = advance(locked, customer, incoming, context)
                    cards = []
                unresolved = False
            private_input = in_checkout and previous["checkout"].get("stage") in {
                "receiver",
                "phone",
                "street",
            }
            private_input = (
                private_input
                or bool(ADDRESS_FIELD.search(incoming))
                or (in_checkout and plain.startswith(("ghi chu", "dia chi")))
            )
            chosen_name = context.get("name", data.get("product", ""))
            Message.objects.create(
                conversation=locked,
                role="customer",
                text=(
                    "[Đã cung cấp thông tin giao hàng]"
                    if private_input
                    else redact(incoming or f"Chọn sản phẩm {chosen_name}")
                ),
            )
            Message.objects.create(
                conversation=locked,
                role="assistant",
                text=text,
                cards=cards,
                unresolved=unresolved,
            )
            if action:
                Message.objects.create(conversation=locked, role="action", text=action)
            locked.context = context
            locked.support_requested = support
            locked.revision += 1
            locked.save(
                update_fields=["context", "support_requested", "revision", "updated_at"]
            )
        confirmation_attempt = bool(in_checkout and plain in CONFIRM)
        record(
            messages=1,
            local=int(not used_ai or trace.cache_hit),
            ai=int(used_ai and not trace.cache_hit),
            cache_hits=int(trace.cache_hit),
            fallback=int(trace.fallback or (consult and not used_ai)),
            confirmations=int(confirmation_attempt),
            orders=int(
                bool(
                    confirmation_attempt
                    and not context.get("checkout")
                    and context.get("last_order") != previous.get("last_order")
                    and context.get("last_order")
                )
            ),
            ms=round((time.monotonic() - started) * 1000),
        )
        return Response(
            {
                **snapshot(locked, customer_view=True),
                **settings_data(config),
                "cart_changed": cart_changed,
            }
        )

    def get_throttles(self) -> list[BaseThrottle]:
        return [AssistantThrottle()] if self.request.method == "POST" else []


class SettingsSerializer(serializers.ModelSerializer[AssistantSettings]):
    suggestions = serializers.ListField(
        child=serializers.CharField(max_length=120), max_length=8, required=False
    )
    policies = serializers.CharField(max_length=8000, allow_blank=True, required=False)

    class Meta:
        model = AssistantSettings
        fields = ["enabled", "greeting", "suggestions", "policies"]


class AdminAssistantView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request: Request) -> Response:
        rows = active()
        messages = Message.objects.filter(conversation__in=rows)
        config = AssistantSettings.objects.first() or AssistantSettings()
        return Response(
            {
                **settings_data(config),
                "total": rows.count(),
                "ai_usage": usage(),
                "orders": messages.filter(role="order")
                .values("text")
                .distinct()
                .count(),
                "unresolved": messages.filter(unresolved=True).count(),
                "conversations": list(
                    rows.order_by("-support_requested", "-updated_at").values(
                        "id", "owner__email", "support_requested", "updated_at"
                    )[:80]
                ),
            }
        )

    def patch(self, request: Request) -> Response:
        config, _ = AssistantSettings.objects.get_or_create(pk=1)
        form = SettingsSerializer(config, data=request.data, partial=True)
        form.is_valid(raise_exception=True)
        return Response(settings_data(form.save()))


class AdminConversationView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request: Request, pk: UUID) -> Response:
        return Response(snapshot(get_object_or_404(active(), pk=pk)))

    def post(self, request: Request, pk: UUID) -> Response:
        text = serializers.CharField(min_length=1, max_length=2000).run_validation(
            request.data.get("text")
        )
        with transaction.atomic():
            conversation = get_object_or_404(active().select_for_update(), pk=pk)
            Message.objects.create(conversation=conversation, role="staff", text=text)
            conversation.support_requested = True
            conversation.revision += 1
            conversation.save(
                update_fields=["support_requested", "revision", "updated_at"]
            )
        return Response(snapshot(conversation))
