# Council Meeting: can we use Archify to diagram our ERP?
**Date:** 2026-12-04
**Panel:** Scout, Architect, Skeptic, Guardian, Strategist, Chronicler (sequential backend: agent teams not enabled)
**Mode:** meeting (analysis only, no build)

## Topic
Can github.com/tt-a1i/archify (v3.3.4, commit 3dccf81, 1 Dec 2026) produce an architecture diagram of CORE (repo root) and ATLAS (lms/)? Fit, licence, dependencies, risks, and how it would map our code.

## Verdict
Yes, it can be built, and the panel is unanimous on doing it as a private pilot with conditions. Nothing ships, is committed or shared before the 9 Dec event.

## Opening perspectives (summary; full text in round1.md)
- Scout: fits our stack (agent reads source; renderer Node 18+, framework-agnostic). Size is fine as several diagrams, not one map. Better than GitDiagram (sends code to a hosted LLM) and repoarch (imports only).
- Architect: both apps are server.js → api.js → ~50 route modules → one JSON DB. Use a C4 split: context, then ~12 domain groups. Six diagrams proposed. ERDs must mark keys "inferred" (no declared FKs) and be one per domain (45+ collections).
- Skeptic: Archify's code is careful. Risks are the -g global skill, the update nudge, writes to ~/.claude/CLAUDE.md, and the output as an attacker's map. Also, "verified" only proves the cited lines exist.
- Guardian: licence is low risk (Apache-2.0; keep the embedded notices). Brand marks are not cleared for commercial use. Our source goes to the model provider. Keep seed/.env out of scope.
- Strategist: the readers are new developers and bid evaluators, neither urgent. Attention before the freeze is the cost.
- Chronicler: developer docs, not in-app Help. docs/architecture/ holds the source JSON; the HTML is a regenerable output.

## Cross-examination highlights
1. Redaction (Skeptic + Guardian → Architect): two editions. Internal: all diagrams, evidence-pinned, private. External: context + container only, as a hand-redacted static SVG with no paths, evidence or logos. ERDs and dataflows never leave the company.
2. Committing the JSON (Chronicler → Skeptic): acceptable if it cites only what is in the code (no hosts, env/secret names, rate limits, sample values, or "weak point" notes). The HTML is the copy that travels, so it is reviewed before sharing.
3. Setup cost (Strategist → Scout): near zero. The renderer runs from a scratch clone with Node built-ins only, and the browser check takes ARCHIFY_CHROME = Playwright's Chromium. The real value over hand-written Mermaid is evidence checking plus SVG export, and only if the drift check exists.
4. Drift check (Architect, Strategist, Skeptic → Chronicler): file level only, internal edition only, reading our own evidence.json (not Archify's schema). A warning in npm test after 9 Dec, a failure once an owner signs off.

## Key insights
- Scout: the cost is review time, not setup; the value is evidence pinned to code.
- Architect: the candidate JSON is the module map; the HTML is disposable.
- Skeptic: the risk is where the output travels, not Archify's code.
- Guardian: the licence was never the risk; exposure is.
- Strategist: without an owner, Archify is ceremony on top of one hand-drawn diagram.
- Chronicler: the drift check is what makes it worth more than Mermaid.

## Unresolved tensions
- Reviewers for the diagrams are the same people busy before every freeze.
- The file-level drift check can't catch a diagram that is semantically stale; only human review can.
- A committed JSON is readable by everyone with repo access, without the review applied to shared HTML.
- Nobody decides yet who may share a diagram outside the company.

## Questions for you
1. Who owns and signs off the diagrams (and can turn the drift warning into a failure)?
2. Who is the first real reader: an upcoming bid with a technical-document deadline, or a developer joining soon?
3. Who decides whether a diagram showing SSO, payroll or guest flows may leave the company?
4. Are the seed/demo guest, HR and payroll records synthetic, or copies of real client data?

## Recommended next steps
1. Pilot now (no commits): a scratch clone pinned to a full SHA, run as `node bin/archify.mjs finalize` (never `npx skills add -g`), with ARCHIFY_UPDATE_CHECK_DISABLED=1, link_mode local-only, output in the scratchpad, and no seed/.env files read. Diagrams: (1) CORE containers, (2) event check-in sequence (verbs, not endpoints). Share only as a private Artifact labelled "automated checks passed; not reviewed by a person".
2. After 9 Dec: docs/architecture/ (README with owner and "as of" commit, candidate JSON, evidence.json, an ADR), the drift check as a warning, then ATLAS, payroll dataflow and domain ERDs.
3. For bids: a redacted static SVG of the context and container diagrams only, with no logos, no paths and no Code Analysis.
