# Isolated Reel acceptance (existing environment only)

## Provision once, through the existing authentication system

The application currently scopes private brands, drafts, Calendar/strategy documents and owned media to the authenticated user; it has no separate workspace entity. A fresh non-admin owner is the existing private workspace boundary. No new registration route, shared password, service, database or production deployment is required. Shared published libraries remain available under their existing permissions.

1. The Railway operator opens the existing project `313d324c-9076-4ca3-bcc4-c49fe91587f9`, acceptance environment `a2b1fad2-b0db-4fc3-a42e-b6ebb1d0c4a3`, **v3-acceptance-api** service. Verify the existing service uses its intended acceptance database; do not change variables, capacity or credentials. Wait for the provisioning script commit to be deployed.
2. Use the existing authenticated Railway service shell (e.g. the Railway CLI SSH command for that exact service/environment). Run:
   ```sh
   cd /app
   python -m scripts.provision_reel_acceptance_user sg_reel_acceptance_primary
   python -m scripts.provision_reel_acceptance_user sg_reel_acceptance_isolation
   ```
   Enter different unique passwords and confirmations at the hidden prompt; keep them in your approved password manager, never in chat, shell arguments, commits or logs. No real email is configured. The command checks all three project/environment/service identifiers, accepts only dedicated test usernames, uses the existing password hash and editor role, and refuses to alter an existing account. It does not seed, delete, reset or change any other user. Do not override the environment identifiers manually.
3. Open https://v3-acceptance-web-preview.up.railway.app/reel-creator in a separate browser profile from any customer session. Sign in as the primary test owner using the normal login. For agent-assisted acceptance, sign in privately using secure browser takeover when requested. Use a second isolated browser profile for the isolation owner.
4. Confirm My Reel masters starts empty and the account is the named test owner. Create only test-owned brand(s), strategy/calendar and assets through the normal app. Prefix names **SG REEL ACCEPTANCE —**; use fictional brand details, owned test media and no customer/personally identifying content. Confirm the second owner cannot list/open these private records or read their media, including through the existing direct-ID API checks. No new tenant schema is introduced.
5. Test the six workflows below. Keep the projects for repeat testing; no customer data deletion; no paid providers. If a workflow requires a provider not confirmed free/local, record a blocker instead of invoking it.

| Workflow | Isolated project and checks |
|---|---|
| A Educational | TEST — Paper Bag Process: test Brand Kit, Calendar approved topic, storyboard/script, licensed footage, native editable graphics, captions/motion, preview, approved MP4, Calendar return. Not the original Smplee master. |
| B Talking head | TEST — Presenter: independent project; teleprompter/camera/mic, multiple takes, replace, subtitles, independent tracks and playable synchronised export. |
| C Screen tutorial | TEST — Tutorial: share a non-sensitive test tab, camera overlay and mic, optionally system sound; linked edit, captions, presenter layout and MP4. |
| D Product | TEST — Product: owned test assets, style comparison, composition, effects comparison, motion, transitions and CTA, owned audio if available, export. |
| E Photo/text | TEST — Stills: no base video; photo/mask/text/brand, keyframes/timing, adaptation preview, optional owned audio, export. |
| F Reference | TEST — Reference: clearly licensed or owned reference, existing rights-approved Reconstructor handoff, no paid analysis, editable native scenes, save/reopen, preview/export. |

Record exact revision, master ID, actual checks and any error; use the existing acceptance register unchanged. Actual browser device permissions and recording verification need an operator and compatible desktop browser. No practical pass can be inferred solely from a passing build.

## PostgreSQL integration checks

The existing backend integration module requires `SG_REEL_ISOLATED_TEST_DB=1` and a local PostgreSQL test database (already provisioned, not customer/production/hosted acceptance). Run the targeted module only within that authorised isolated environment: `cd backend && python -m pytest tests/test_reel_master_integration.py`. Do not point it at the hosted shared database. The acceptance account is separate from the isolated integration database and does not waive this guard.
