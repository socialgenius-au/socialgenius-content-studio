"""Safe, fixed diagnostics for Meta model API; never expose raw provider content."""

def provider_error(status: int, body: object) -> str:
    error = body.get("error") if isinstance(body, dict) else None
    code = error.get("code") if isinstance(error, dict) else None
    param = error.get("param") if isinstance(error, dict) else None
    prefix = f"Meta API HTTP {status}: "
    if status == 401:
        return prefix + "API key missing, invalid or revoked. Check the project's Model API key in Railway."
    if status == 402 or code == "billing_not_configured":
        return prefix + "Billing is not configured or the payment account needs attention. Check Meta Model API billing."
    if status == 403:
        return prefix + "API key or team does not have permission for this model or endpoint. Check Muse Image access in Meta."
    if status == 404 or code == "model_not_found":
        return prefix + "Model or endpoint is unavailable to this project. Check Muse Image 2 model access."
    if status == 429:
        return prefix + "Meta rate or usage limit reached. Check the provider's usage and limits before another attempt."
    if code == "content_policy_violation":
        return prefix + "Meta content policy rejected the prompt or reference images. Review the content against its policy."
    if status in (400, 422):
        # Only fixed, known field names are safe to include, never the provider message or user data.
        known = ("model", "prompt", "size", "n", "images", "image", "output_format", "response_format", "safety_identifier")
        field = f" ({param})" if param in known else ""
        return prefix + "Invalid or unsupported request parameter" + field + ". Review model configuration, image references and prompt."
    if status >= 500:
        return prefix + "Meta service failed. Check provider service availability before another attempt."
    return prefix + "Request declined. Check Meta API access and usage before another attempt."

def model_catalog_result(body: object, model: str) -> dict:
    rows = body.get("data") if isinstance(body, dict) else None
    if not isinstance(rows, list):
        return {"ok": False, "message": "Meta returned an unexpected model catalog. Check service availability."}
    if not any(isinstance(row, dict) and row.get("id") == model for row in rows):
        return {"ok": False, "message": "Meta accepted the API key, but Muse Image 2 is not in the returned model catalog."}
    return {"ok": True, "message": "Meta accepted the API key and lists Muse Image 2. Model catalog check passed; billing and actual generation are not yet verified."}


def model_metadata_result(body: object, model: str) -> dict:
    """A successful lookup confirms metadata visibility, not inference entitlement."""
    if not isinstance(body, dict) or body.get("id") != model:
        return {"ok": False, "message": "Meta accepted the API key, but the direct model lookup returned unexpected metadata. Check model access."}
    return {"ok": True, "message": "Meta accepted the API key and confirmed Muse Image 2 by direct model lookup. Billing and actual generation are not yet verified."}
