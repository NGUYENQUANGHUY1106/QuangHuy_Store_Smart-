import re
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

from apps.identity.models import User
from apps.identity.permissions import IsAdminRole
from apps.orders.models import Order

from .catalog import normalize, search_cards, text_field
from .checkout import BUY, CONFIRM, advance, requested_quantity
from .models import AssistantSettings, Conversation, Message, conversation_cutoff
from .provider import redact, select_tool

SUGGESTIONS = [
    "Kiểm tra sản phẩm còn hàng",
    "Tìm giày theo kích thước",
    "Tư vấn chọn giày",
    "Kiểm tra tình trạng đơn hàng",
    "Chính sách đổi trả",
    "Hướng dẫn đặt hàng",
]
ORDER_NUMBER = re.compile(r"\bQHS-[A-Z0-9]+(?:-[A-Z0-9]+)*\b", re.I)
STATUS = {
    "PENDING": "Chờ xác nhận",
    "CONFIRMED": "Đã xác nhận",
    "SHIPPING": "Đang giao",
    "COMPLETED": "Hoàn thành",
    "CANCELLED": "Đã hủy",
}


def active() -> QuerySet[Conversation]:
    return Conversation.objects.filter(updated_at__gte=conversation_cutoff())


def settings_data(config: AssistantSettings) -> dict[str, Any]:
    return {
        "enabled": config.enabled,
        "greeting": config.greeting,
        "suggestions": config.suggestions or SUGGESTIONS,
        "policies": config.policies,
    }


def snapshot(conversation: Conversation | None) -> dict[str, Any]:
    if conversation is None:
        return {"id": None, "messages": [], "support_requested": False}
    messages = conversation.messages.order_by("-id").values(
        "id", "role", "text", "cards", "created_at"
    )[:80]
    return {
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
    use_ai = serializers.BooleanField(default=False)
    new = serializers.BooleanField(default=False)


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
            config.policies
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
    # Send catalog questions only. Django handles checkout details separately.
    safe_for_provider = redact(text) == text and not any(
        word in plain
        for word in ("dia chi", "so dien thoai", "nguoi nhan", "ma otp", "mat khau")
    )
    args = (
        select_tool(text, context)
        if data["use_ai"]
        and text
        and not slug
        and not availability
        and safe_for_provider
        else None
    )
    args = args or {}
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
        r"dat hang|mua|xem)\s*",
        "",
        local_query,
    ).strip()
    if BUY.search(plain):
        local_query = re.sub(r"^\d{1,4}\s+(?:doi|cai|san pham)\s*", "", local_query)
    local_query = (
        local_query
        if local_query not in {"san pham", "giay", "", "theo kich thuoc", "giay duoi"}
        else ""
    )
    query = text_field(args, "query", 100) or ("" if followup or slug else local_query)
    same = not query and not slug and followup
    size = (
        size_match.group(1).upper() if size_match else text_field(args, "size", 16)
    ) or (context.get("size", "") if same else "")
    color = (
        color_match.group(1) if color_match else text_field(args, "color", 32)
    ) or (context.get("color", "") if same and "con mau" not in plain else "")
    limit = args.get("max_price")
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
    qty = requested_quantity(plain)
    if qty is None and next_context.get("buy_pending") and (same or slug):
        qty = context.get("quantity")
    if qty is not None:
        next_context["quantity"] = qty
        for card in cards:
            card["requested_qty"] = next_context["quantity"]
    filters = (f" size {size}" if size else "") + (f" màu {color}" if color else "")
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
        return Response({**snapshot(owned(request)), **settings_data(config)})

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
        if not data.get("text") and not data.get("product"):
            return Response({"detail": "Nhập câu hỏi hoặc chọn sản phẩm."}, status=400)
        conversation = owned(request) or Conversation.objects.create(
            owner=owner(request)
        )
        customer = owner(request)
        incoming = data.get("text", "")
        plain = normalize(incoming)
        previous = conversation.context
        in_checkout = bool(previous.get("checkout")) and not data.get("product")
        start_with_selection = bool(
            previous.get("variant_id")
            and re.fullmatch(
                r"(?:mua ngay|dat hang|dat mua|muon mua|toi muon mua|cho toi mua|"
                r"(?:lay|mua)(?: cho toi)? \d+(?: doi)?)",
                plain,
            )
        )
        automatic = not conversation.support_requested and (
            in_checkout or start_with_selection or plain in CONFIRM
        )
        cards: list[dict[str, Any]]
        if automatic:
            text, cards, context, support, unresolved = (
                "",
                [],
                dict(previous),
                False,
                False,
            )
        else:
            text, cards, context, support, unresolved = reply(
                request, config, data, previous, conversation.support_requested
            )
        with transaction.atomic():
            if customer and (automatic or context.get("buy_pending")):
                User.objects.select_for_update().only("pk").get(pk=customer.pk)
            locked = Conversation.objects.select_for_update().get(pk=conversation.pk)
            if locked.revision != conversation.revision:
                return Response(
                    {"detail": "Hội thoại vừa cập nhật. Hãy gửi lại câu hỏi."},
                    status=409,
                )
            ready = context.get("buy_pending") and context.get("variant_id")
            if automatic or ready:
                if customer is None:
                    text = "Bạn đăng nhập để tôi tiếp tục đặt đơn COD cho bạn nhé."
                elif not in_checkout and plain in CONFIRM and not start_with_selection:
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
            private_input = private_input or (
                in_checkout and plain.startswith("ghi chu")
            )
            Message.objects.create(
                conversation=locked,
                role="customer",
                text=(
                    "[Đã cung cấp thông tin giao hàng]"
                    if private_input
                    else redact(incoming or f"Chọn sản phẩm {data['product']}")
                ),
            )
            Message.objects.create(
                conversation=locked,
                role="assistant",
                text=text,
                cards=cards,
                unresolved=unresolved,
            )
            locked.context = context
            locked.support_requested = support
            locked.revision += 1
            locked.save(
                update_fields=["context", "support_requested", "revision", "updated_at"]
            )
        return Response({**snapshot(locked), **settings_data(config)})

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
