# RC-21–RC-38 acceptance increment (2026-12-22)

Baseline: aa1663156c4e04334f9cf070c5c2786ac1e5f872. V3 already embeds the existing editor DOM via a same-origin iframe, using authenticated Asset Library uploads/downloads, V3 server drafts, the V2 FFmpeg timeline export and Universal Live Preview bridge. V2/CDE motion integration is still a separate proposed architecture (docs/CDE_13_19_MOTION_INTEGRATION_PROPOSAL.md). This increment does not replace that architecture or change schemas, services or paid AI integrations.

- RC-21/22: native opt-in screen/camera/microphone capture, countdown, pause/resume, time, level, requested quality/device, retake, preview, existing asset upload. Screen selection and system audio depend on browser/OS. Background removal/replacement, exposure/hardware controls and reliable display capture on mobile remain unimplemented.
- RC-23: independent video/audio streams, recorded monotonic start offsets, separate editor tracks, linked numeric move/trim/unlink, presenter overlay playback and editable placement. Calibrated sync, real capture and export need acceptance testing. A recording is bounded to five minutes and 100 MB per source. Audio-only recordings require video for existing MP4 exporter.
- RC-24/25: recorder with monitor, editable script, scroll controls, size, mirroring, scene markers and take preview. Retake replaces the unsaved preview; saved assets remain reusable. No automatic crash recovery, multi-take manager or separate screenplay persistence yet. For clean capture, share the target surface, not recorder UI.
- RC-26/27: 15 style families, 5 storyboard/title variations apiece (75 starters). Four editable scene titles per starter, with style-specific text colour background and an editable opening fade. These are not complete media-filled professional templates. No paid imagery or AI generation.
- RC-28–31: style-specific editable scene/title starters only (including news, influencer, culinary, medical, technical, training); advanced broadcast, diagram/animation, product overlay and educational visual libraries still pending. Titles default to neutral content and do not imply a live or clinically verified production.
- RC-32/33: seven contrast/saturation combinations (including neutral), independently editable using current properties and existing text/transition controls. Presenter placement uses V3's existing additional-video export geometry. No new procedural Hollywood VFX or stack/keyframe engine; 2-region independently cropped true split remains pending.
- RC-34/35: existing audio volume/fades and track movement retained; no new sound library or automatic tracking.
- RC-36: uses current master draft and live preview, existing platform ratios and renderer. No new platform adaptation algorithm.
- RC-37: run syntax checks on both extension scripts, and real acceptance tests below. Local browser attempt may be blocked by unavailable Chromium binary; do not report capture or MP4 as verified unless actual acceptance evidence exists.
- RC-38: no backend schema, provider, credentials or infrastructure changes; existing acceptance branch only. Do not merge or deploy to production.

## Practical UAT

1. Sign in to the existing preview and open Video Studio V3. Use an empty isolated project, rename before saving.
2. Record a screen and microphone for 5–10 s. Stop, preview and save & insert; check Video 1/Audio 1.
3. In a separate project record screen+camera+microphone (enable system audio if browser offers). Pause, resume, add a scene marker, stop, save & insert. Verify separate tracks, silent embedded video audio, preview both sources, V2 overlay placement and linked numeric movement/trim/unlink. Confirm no duplicate upload when pressing save again.
4. Open Production styles and select each family/variation. Apply one and confirm four editable title clips, editable text and scene timings; assign licensed assets to the video and audio tracks.
5. Select a video clip, choose a colour grade preset and verify contrast and saturation are editable. Check normal and Universal Live Preview playback.
6. Cloud save and reopen the isolated project, verifying source IDs, track placement, markers and group properties; render MP4 and check audio offset, dimensions, title timing, overlay geometry. Repeat with 9:16 and 16:9.
7. Run existing V3 and CDE regression checks before expanding the motion architecture.

No live recording or export should be marked verified merely because code compiles.
