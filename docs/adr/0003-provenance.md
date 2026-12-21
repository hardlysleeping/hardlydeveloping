# ADR 0003 · Reference provenance and asset licensing

- Status: Accepted
- Date: 2026-12-20
- Applies to: starter code, docs, art and future generated/downloaded content

## Context

The handoff lists projects for design study and optional CC0 asset packs.
HardlyDeveloping must keep its interface, assets and game content original,
avoid unlicensed copied code or art, and record exact versions and licences
for anything third-party that ships.

## Decision

1. **Starter is original.** All code, CSS room art, starter products and docs
   in this repository were written for HardlyDeveloping. No code, assets or
   data from the listed reference projects or storefront packs are bundled.
2. **Study-only references.** Business Tycoon, SimDev, Founder's Way,
   Industry Idle, OpenTTD and Office Tycoon are consulted for concepts only
   (office/economy/research separation, long-running simulation, resource
   reuse). Their licences do not attach to any line of this repository because
   nothing is copied. Office Tycoon's licence is unverified and it is not
   used as a source. Founder's Way (AGPL-3.0), Industry Idle (GPL-3.0) and
   OpenTTD (GPL-2.0) are read-only references; no code is incorporated.
3. **Dependencies are recorded.** Every npm dependency and dev tool that is
   installed is listed with its version and licence in
   `docs/THIRD_PARTY_NOTICES.md`. Adding a dependency requires updating that
   ledger in the same change. Locked versions live in `package-lock.json`.
4. **Optional art is not assumed.** The default art is code-drawn CSS/DOM, so
   no download of external art is required. If DiceBear portraits, Quaternius
   models, Kenney kits or a UI pack are adopted later (HS-085/HS-084/HS-089),
   the asset registry must record role, source URL, author, version, licence
   file, checksum, local path, dimensions, pivot/scale, export permission and
   fallback **before** the asset is committed. Missing optional art must fall
   back to the procedural base.
5. **Generated artifacts carry provenance.** Starter-derived and generated
   products record parent artifact, profile, recipe version, pack versions,
   digest and provenance metadata. Product exports never include game secrets,
   game runtime or customer records. Game art stays out of user products
   unless separately licensed for that use.
6. **No third-party source in generated output.** Model prompts and response
   validation forbid importing external scripts or copying project code;
   recipes use only first-party modules.

## Ledger

See `docs/THIRD_PARTY_NOTICES.md` for the current dependency and reference
register.
