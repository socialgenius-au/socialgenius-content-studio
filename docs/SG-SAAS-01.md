# SG-SAAS-01 — Universal subscription and entitlement foundation

## Status and scope

This is an additive, opt-in foundation on the existing Content Studio authentication,
database and native document architecture. No payment processor, live charges, provider
dispatch or cross-repository identity migration is enabled by this change. Do not enroll
existing customers until their legacy personal projects have an approved transition plan.
Use a dedicated test account in acceptance first.

The database startup creates the nine new `saas_*` tables (plans, subscriptions,
workspaces, seats, enrollment, grants, usage, audit and billing events) through the
existing SQLAlchemy metadata. Initial plans are inserted if missing; an existing
administrator's plan configuration is never reset. A client workspace gets a new disabled
storage identity, not a login credential. Every actual person authenticates normally.
The server validates the active seat and exact workspace grant before mapping a permitted
native endpoint to its storage owner. Existing asset, Brand Kit, strategy/calendar,
PostDocument and Reel master ownership checks then operate inside that namespace.

OpsGenius provides the existing agency/client management pattern. Its optional client
identifier can be attached by an administrator; it is a mapping, not an authorization,
and is not yet synchronized. Do not grant direct database access or implement another
identity system in another Social Genius product.

## Configuration

Free: 5 posts/UTC calendar month; 1 alternative. Pro: 10 posts; 1 alternative.
Plus: 4 alternatives; posts **unconfigured**. Business Single: one seat; Business Team:
five seats. Business limits and paid prices unconfigured. One initial client workspace
per subscription is a conservative default, adjustable by an administrator. Each
native Brand Kit retains its existing storage safety cap even without a commercial
cap. All other generation metrics and provider budgets start unconfigured. Null
generation allowance or spend limit denies that operation. Zero means no allowance.
Promotional amounts are additional recurring monthly allowances only for explicitly
configured base allowances. Seat allowances are per allocated seat by default;
pooled allowance mode is supported by the same ledger. Month boundaries are UTC.

## User-facing and public authenticated API

- `/subscriptions`: administrator, customer and business dashboards; plan configuration,
  explicit enrollment, staff invites, role assignments, client workspaces, billing
  status, task usage, actual expenditure, held exposure and audit history.
- `/subscription-invite#token=...`: one-time link for individual registration or
  existing authenticated, verified-email acceptance. Share links privately.
- GET `/saas/me`: allowed workspaces and membership, admin status.
- GET `/saas/workspaces/{id}`: subscription, plan configuration, role, remaining
  quotas, seat count and usage. The workspace selector is never a credential.
- POST `/saas/workspaces/{id}/check`: advisory check; **does not reserve**. Accepts
  tool, units, alternatives, optional provider and ceiling_micros. A real dispatch
  must still use the trusted reservation contract below.
- GET/POST `/saas/admin/plans`; PUT `/saas/admin/plans/{code}`: admin only;
  updates require expected_revision.
- GET/POST `/saas/admin/subscriptions`; PATCH `/saas/admin/subscriptions/{id}`:
  admin only. Supports activations, trials, expiry, cancellation and plan transitions.
- GET `/saas/subscriptions/{id}`: manager/admin only, aggregated and individual
  current-period usage plus seat, workspace, billing and audit history.
- POST `/saas/subscriptions/{id}/workspaces` and `/seats`;
  PATCH `/seats/{seat_id}`; POST `/seats/{seat_id}/reassign` under subscription:
  manager/admin, with manager privilege changes restricted to global administrators.
- POST `/saas/invitations/accept` or `/register`: expiring one-time token. The
  original email verification/password/recovery system stays in place; no
  additional mail service is introduced.

Pass the existing bearer JWT plus `X-SG-Workspace: <workspace id>` on managed
native requests. Explicit scoped allowlisting prevents unconnected paid endpoints
from bypassing entitlement checks. Legacy, non-enrolled users retain their old
workflow. A disabled/expired subscription cannot start generation, but its
authorized members can still read previously saved projects. Manual changes and
saves do not reserve a further generation. The same native post/carousel create
transaction records creation and logical quotas; Reel master creation similarly
records once. Native duplicate creation counts as a new editable project. The
existing special Strategy Room document does not consume post quota.

## Ayub's Meta image generation integration (trusted backend only)

Use `app.services.saas_gateway.execute_generation` from the existing backend
provider adapter, never from the browser or a settlement endpoint. Derive actor
from verified auth; derive workspace from validated selection; use a stable
idempotency key for a logical generation and canonical request payload. Provider
estimates, prices and actual receipt units must be determined by the trusted
adapter, not submitted by the customer. Suggested contract for four alternatives:

```python
from app.database import AsyncSessionLocal
from app.services.saas_gateway import execute_generation, Receipt

async def dispatch():
    # Invoke the existing approved provider here, only after reservation commits.
    # Normalize the provider response, retain stable result reference, exact units,
    # and attributable API expenditure in integer USD micros.
    return Receipt(result_ref=stored_result_ref,
                   units={"posts": 1, "ai_images": 4, "api_requests": 4},
                   cost_micros=verified_cost_micros)

result = await execute_generation(
    AsyncSessionLocal,
    actor_id=authenticated_user.id, workspace_id=validated_workspace_id,
    request_key=stable_request_id, tool="post_creator",
    units={"posts": 1, "ai_images": 4, "api_requests": 4},
    alternatives=4, payload=canonical_request,
    provider=approved_provider_id, ceiling_micros=worst_case_cost_micros,
    dispatch=dispatch,
)
```

Example is an integration contract, not a live call. Configure the post, image,
request and spend allowances before enabling the adapter. Reserve one logical
post and four distinct image generations. Count actual provider calls separately
(if one request produces four images, use the actual request count). Do not count
a logical post again when attaching its native output: the adapter and native
master persistence must share a single commercial operation; that provider→native
master linking is a required integration step, not yet implemented. For explicit
failed operations only, use a new request key and retry_of pointing to the failed
reservation. A duplicate returns existing status/result_ref without reissuing
the provider call. An ambiguous timeout retains the reservation and worst-case
ceiling (no automatic retry/refund); reconcile via trusted settle_generation
against provider evidence. Unknown-cost receipts are not recorded as zero.
Verified over-ceiling costs are retained and block subsequent spending; the
provider adapter must enforce its own bounded call count/maximum exposure.
All content units and settlement claims are server-only. No public endpoint can
settle provider results.

## Release constraints

The ledger stores separate actor, seat, workspace and subscription identifiers,
operational and commercial units and actual/spend-hold amounts. Existing
`PostCreatorQuota` and `AiCallLedger` operational protections remain for legacy
workflows. Provider adapters and other repositories must adopt this contract
before managing their paid calls or activating their tool features. No network
service, automatic payment, cross-repository single sign-on, legacy data migration
or external Ops client sync is included. Frontend controls cannot prevent a user
from copying artwork already rendered in their own browser. Local native
creation is bound to the server quota; individual creative alternatives preview
is client-side and does not itself dispatch paid AI. Existing project editing
does not charge additional logical generation; further generated carousel slides
or new AI revisions require the trusted adapter. Unintegrated routes fail closed
for managed accounts instead of silently using legacy commercial logic.
