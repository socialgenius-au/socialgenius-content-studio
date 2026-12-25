from app.post_creator_access import allows_post_creator
import pytest

@pytest.mark.parametrize("method,path", [
    ("GET","/auth/me"),("POST","/media/token"),("POST","/generate/post-creator/create"),
    ("POST","/generate/post-creator/strategy"),("GET","/carousels/"),
    ("PUT","/carousels/sg_strategy_room_v1"),("POST","/brand-kits/"),
    ("POST","/carousel-templates/"),("POST","/upload/"),
    ("POST","/assets/analyse-static-creative"),("POST","/assets/separate-static-artwork"),("POST","/assets/prepare-static-layers"),
    ("POST","/carousel-video/jobs"),("POST","/auth/change-password"),
])
def test_allowed(method,path):
    assert allows_post_creator(method,path)

@pytest.mark.parametrize("method,path", [
    ("GET","/assets/prepare-static-layers"),("POST","/assets/other-prepare"),("POST","/assets/123/prepare-static-layers"),
    ("GET","/jobs/"),("GET","/video-studio-drafts/"),("POST","/reference-videos/"),
    ("POST","/generate/image"),("POST","/generate/prompt"),("POST","/generate/chat"),
    ("POST","/publish/gmb"),("GET","/ai/usage"),("GET","/brands/"),
    ("GET","/carousels/abc/anything"),("POST","/carousels/abc/unknown"),
])
def test_denied(method,path):
    assert not allows_post_creator(method,path)
