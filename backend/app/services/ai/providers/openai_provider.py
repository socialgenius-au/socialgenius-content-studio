"""OpenAI provider; the dedicated creative gateway is the only enabled structured path."""
from app.config import settings

from .base import AIProvider, AIProviderError, AIResult
from . import openai_transport


class OpenAIProvider(AIProvider):
    name = "openai"

    def is_configured(self) -> bool:
        return bool(settings.OPENAI_API_KEY)

    async def generate_text(
        self,
        *,
        system: str,
        prompt: str,
        model: str,
        max_tokens: int,
        temperature: float | None,
    ) -> AIResult:
        raise AIProviderError(
            "AI_TEXT_PROVIDER is set to 'openai', but the OpenAI provider isn't implemented yet "
            "in this project (only its configuration placeholder exists — see "
            "app/services/ai/providers/openai_provider.py for what remains). Set "
            "AI_TEXT_PROVIDER=anthropic (with ANTHROPIC_API_KEY configured) to use AI features "
            "today."
        )

    async def generate_structured(self, *, system, prompt, model, max_tokens, output_model, reasoning=None):
        """Dedicated creative project only; dispatch through the trusted creative gateway."""
        return await openai_transport.responses(
            key=settings.POST_CREATOR_OPENAI_API_KEY, model=model, instructions=system,
            prompt=prompt, max_tokens=max_tokens, output_model=output_model, reasoning=reasoning,
        )
