# Post Creator — one-click OpenAI pilot

The dedicated API key is configured server-side on the **existing backend** only.
It must be scoped to the dedicated OpenAI project. Do not use the legacy AI key,
expose the secret in browser code, or enable auto-reload.

## Deployment settings
- `POST_CREATOR_OPENAI_API_KEY`: required secret (provided by administrator).
- `POST_CREATOR_AI_ENABLED`: dedicated kill switch; defaults to true, but the route cannot call the provider without the dedicated key. Set false to stop new requests without affecting other AI tools.
- `POST_CREATOR_AI_IMAGE_ENABLED`: defaults true; set false to permit text-only creation.
- `POST_CREATOR_AI_TEXT_MODEL`: gpt-6.1-terra; structured Responses API, 1600 output-token maximum.
- `POST_CREATOR_AI_IMAGE_MODEL`: gpt-image-2.6-flare; one medium quality PNG, square/portrait/landscape; no partial images or automatic retries.
- `POST_CREATOR_AI_DAILY_LIMIT`: 3 text attempts per user per UTC day.
- `POST_CREATOR_AI_MONTHLY_LIMIT`: 30 text attempts across all users per UTC month.
- `POST_CREATOR_AI_IMAGE_DAILY_LIMIT`: 3 image attempts per user per UTC day.
- `POST_CREATOR_AI_IMAGE_MONTHLY_LIMIT`: 20 image attempts across all users per UTC month.

The database atomically reserves attempts before calling the provider. Failures
and interrupted calls count conservatively; image reservations are not released
if text fails. The counts are not exact dollar charges. Keep the OpenAI project
and key spend limits, prepaid balance, and auto-reload disabled; provider
enforcement may be delayed. Check actual spending in OpenAI's usage dashboard.

## Workflow
Click **Create with ChatGPT** on the Post Creator header. Enter the brief,
optional brand/audience, choose a design or Auto, and choose generated art, an uploaded
photo, or text with an image placeholder. Brand kit colours/fonts/logo apply if attached.
Only the brief (not a photograph, library image, or personal account credentials) goes
to OpenAI. Visual artwork is saved as a user-owned asset. Native post layers
are built by the existing editor, not by painting text into the image.
A successful creation saves a new project, leaving the prior document intact.
The social caption and hashtags are saved separately and can be edited and copied.

If artwork generation fails, the valid text can be saved with a replaceable
placeholder; no automatic paid retry. If draft storage fails after generation,
the modal retains the draft for a save-only retry. This pilot does not publish
or schedule posts, and does not consume a user's ChatGPT subscription allowance.
Future approved Sign in with ChatGPT integration can replace the provider
adapter while retaining the layout pipeline and editor.

No additional Railway service is needed.
