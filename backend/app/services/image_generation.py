"""Legacy image adapter: existing interface and square format, shared transport."""
from app.config import settings
from app.services.ai.providers.openai_transport import images, OpenAIFailure


class ImageGenerationError(Exception):
    pass


async def generate_image_png(prompt: str) -> bytes:
    if not settings.OPENAI_API_KEY and settings.AI_SPEND_ENABLED:
        raise ImageGenerationError("Image provider is not configured (OPENAI_API_KEY missing).")
    try:
        png, _, _ = await images(key=settings.OPENAI_API_KEY, model="gpt-image-1",
                                 prompt=prompt, size="1024x1024")
        return png
    except OpenAIFailure as exc:
        raise ImageGenerationError(str(exc)) from exc
