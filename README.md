# SocialGenius Content Studio

### Common design functionality (CC-01)
Post Creator and Carousel Creator use the same professional canvas, design
tool registry, property panels, catalogues and renderer. Follow
[Common Design Engine guidance and audit](docs/COMMON_DESIGN_ENGINE.md) for
any new common feature. Register common panels once; do not implement
parallel versions in each creator. Preserve the single-post and multi-slide
workflow boundaries.

### UI theme and contrast protection (UI-01)

Use the semantic application tokens and shared components documented in
[UI theme contract](docs/UI_THEME_CONTRACT.md). Keep artwork and Brand Kit
values separate from UI. Run `cd frontend && npm run theme:check` before
introducing or modifying UI, and run the theme acceptance workflow before
deployment. Do not add new hardcoded UI colours to the legacy inventory
without a documented, narrow artwork exception.
