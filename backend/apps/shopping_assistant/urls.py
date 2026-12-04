from django.urls import path

from .views import AdminAssistantView, AdminConversationView, ConversationView

urlpatterns = [
    path("shopping-assistant", ConversationView.as_view()),
    path("admin/shopping-assistant", AdminAssistantView.as_view()),
    path("admin/shopping-assistant/<uuid:pk>", AdminConversationView.as_view()),
]
