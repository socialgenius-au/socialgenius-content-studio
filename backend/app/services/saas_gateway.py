"""Server-only integration contract for Meta, Inbox, Lead Hub and other trusted adapters.

Existing provider clients remain the transport. Do not expose settlement or a provider callback
to browser input. Each actual request, including retries, belongs to one reservation. An
ambiguous failure is held for reconciliation rather than retried or misreported as free.
"""
from dataclasses import dataclass
from typing import Awaitable, Callable
from app.services import saas

@dataclass(frozen=True)
class Receipt:
    result_ref: str | None
    units: dict[str,int]
    cost_micros: int | None
    success: bool = True
    error_code: str | None = None

async def execute_generation(session_factory, *, actor_id: int, workspace_id: str, request_key: str,
                             tool: str, units: dict[str,int], alternatives: int, payload: dict,
                             provider: str, ceiling_micros: int,
                             dispatch: Callable[[], Awaitable[Receipt]], retry_of: str|None=None):
    async with session_factory() as db:
        row,fresh=await saas.reserve_generation(db,actor_id=actor_id,workspace_id=workspace_id,
            request_key=request_key,tool=tool,units=units,alternatives=alternatives,
            fingerprint=saas.digest(payload),provider=provider,ceiling_micros=ceiling_micros,retry_of=retry_of)
        id=row.id
        if not fresh:
            return {"id":id,"state":row.state,"result_ref":row.result_ref,"duplicate":True}
        await db.commit()
    try:
        receipt=await dispatch()
    except Exception:
        # Dispatch may already have reached the provider. Never auto-retry or refund a
        # potentially billed request; record an uncertain state with the ceiling retained.
        async with session_factory() as db:
            row=await saas.settle_generation(db,id,state="uncertain",actual={},actual_micros=None,error_code="provider_outcome_unknown")
            await db.commit()
        return {"id":id,"state":"uncertain","result_ref":None,"duplicate":False}
    async with session_factory() as db:
        row=await saas.settle_generation(db,id,state="succeeded" if receipt.success else "failed",
            actual=receipt.units,actual_micros=receipt.cost_micros,result_ref=receipt.result_ref,error_code=receipt.error_code)
        await db.commit()
        return {"id":id,"state":row.state,"result_ref":row.result_ref,"duplicate":False}
