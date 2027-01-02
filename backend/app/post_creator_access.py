"""Least-privilege Post Creator client permission policy."""
import re
ROLE = "post_creator_client"
_RULES = [
    ({"GET"}, r"/auth/me"),
    ({"GET"}, r"/brand-kits/workspaces"),
    ({"GET"}, r"/commercial-intelligence/(?:reports|context|market|reports/[A-Za-z0-9-]+(?:/download-access|/download|/files/[0-9]+(?:/pages/[0-9]+)?)?)"),
    ({"POST"}, r"/commercial-intelligence/reports/[A-Za-z0-9-]+/(?:refresh|download-requests)"),
    ({"PUT"}, r"/commercial-intelligence/reports/[A-Za-z0-9-]+/updates"),
    ({"GET"}, r"/saas/(?:me|workspaces/[A-Za-z0-9-]+|subscriptions/[A-Za-z0-9-]+)"),
    ({"POST"}, r"/saas/invitations/accept"),
    ({"GET"}, r"/creative-collections/capabilities"),
    ({"POST"}, r"/auth/change-password"),
    ({"POST"}, r"/media/token"),
    ({"GET"}, r"/generate/post-creator/status"),
    ({"GET"}, r"/generate/creative/(?:status|result/[a-f0-9-]{36})"),
    ({"POST"}, r"/generate/creative/(?:quote|confirm)"),
    ({"GET"}, r"/generate/meta-images/status"),
    ({"POST"}, r"/generate/meta-images/generate"),
    ({"POST"}, r"/generate/post-creator/(?:create|strategy|brand-identity|brand-mockup|field-suggestions)"),
    ({"POST"}, r"/generate/gemini-enhance"),
    ({"POST"}, r"/upload"),
    ({"GET"}, r"/assets(?:/integrity)?"),
    ({"GET"}, r"/assets/[0-9]+/(?:audio-stream|download)"),
    ({"POST"}, r"/assets/(?:zip|[0-9]+/(?:auto-enhance|remove-flat-background|remove-complex-background))"),
    # These uploads are temporary local analysis of the caller's own bytes.
    # No stored asset access or broad asset permissions are granted.
    ({"POST"}, r"/assets/(?:analyse-static-creative|separate-static-artwork|prepare-static-layers)"),
    ({"DELETE"}, r"/assets/[0-9]+"),
    ({"GET","POST"}, r"/(?:carousels|brand-kits|carousel-templates|library-items)"),
    ({"GET","PUT","DELETE"}, r"/carousels/[A-Za-z0-9_.-]{1,64}"),
    ({"POST"}, r"/carousels/[A-Za-z0-9_.-]{1,64}/duplicate"),
    ({"GET","PUT","DELETE"}, r"/(?:brand-kits|carousel-templates|library-items)/[0-9]+"),
    ({"POST"}, r"/(?:brand-kits|carousel-templates)/[0-9]+/duplicate"),
    ({"POST"}, r"/brand-kits/fonts"),
    ({"GET"}, r"/virtual-assets/(?:search|collections|availability/[^/]+)"),
    ({"PUT"}, r"/virtual-assets/bookmarks"),
    ({"POST"}, r"/virtual-assets/(?:reference-use|project-media)"),
    ({"GET"}, r"/pixabay/search"),
    ({"POST"}, r"/carousel-video/jobs"),
    ({"PUT"}, r"/carousel-video/jobs/[A-Za-z0-9_.-]+/frames"),
    ({"POST"}, r"/carousel-video/jobs/[A-Za-z0-9_.-]+/render"),
    ({"GET"}, r"/carousel-video/jobs/[A-Za-z0-9_.-]+/download"),
    ({"DELETE"}, r"/carousel-video/jobs/[A-Za-z0-9_.-]+"),
]
def allows_post_creator(method: str, path: str) -> bool:
    return any(method in methods and re.fullmatch(pattern, path.rstrip("/")) for methods, pattern in _RULES)
