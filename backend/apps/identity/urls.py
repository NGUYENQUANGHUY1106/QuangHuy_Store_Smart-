from django.urls import path

from .admin_views import AdminUserDetail, AdminUserList
from .avatar_views import ProfileAvatarImageView, ProfileAvatarView
from .views import (
    AddressDetailView,
    AddressListCreateView,
    LoginView,
    LogoutView,
    MeView,
    RegisterView,
    ThrottledRefreshView,
)

urlpatterns = [
    path("admin/users", AdminUserList.as_view()),
    path("admin/users/<uuid:pk>", AdminUserDetail.as_view()),
    path("auth/register", RegisterView.as_view()),
    path("auth/login", LoginView.as_view()),
    path("auth/logout", LogoutView.as_view()),
    path("auth/refresh", ThrottledRefreshView.as_view()),
    path("auth/me", MeView.as_view()),
    path("auth/me/avatar", ProfileAvatarView.as_view()),
    path(
        "media/profile-avatars/<uuid:key>",
        ProfileAvatarImageView.as_view(),
        name="profile-avatar-image",
    ),
    path("addresses", AddressListCreateView.as_view()),
    path("addresses/<uuid:pk>", AddressDetailView.as_view()),
]
