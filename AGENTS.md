# Rules for contributors and AI assistants

These rules apply to every person and every AI assistant (ChatGPT, Codex, Claude, Claude Code, Gemini, Copilot, local models …) that changes this repository. Decisions of the maintainer (Ken M. Richter) take precedence.

## 1. Purpose
General, openly published tools for AQUASIM 2.1g: an `.aqu` model viewer and editor, a study builder that writes Python run scripts, and the Python interface behind them. **AQUASIM is the solver; Python orchestrates and processes data.** Do not re-implement AQUASIM numerics.

## 2. Public repository – no confidential content
Everything pushed here is public, including branches. Never add:
- unpublished models, data or results of anyone, theses, internal project names or notes;
- full texts or PDFs of publications;
- AQUASIM executables, `aquasim.ini`, credentials, large binaries;
- third-party code or models without documented authorship and permission.

Built-in reference values come only from **published** sources, with full citation and table/page, and only after the maintainer has checked them against the publication.

## 3. Provenance (mandatory)
- One provenance line near the top of every substantially AI-generated or AI-assisted file, with the **actual** tool and model, e.g.
  `# AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-16T12:00:00Z | Human review: pending`
- Unknown model: `Model: not recorded`. Never invent a version.
- When you change a file that already has a provenance line from another tool, keep it and add your own line.
- Only the maintainer sets `Human review: completed`.
- New tools or models are added to [AUTHORS.md](AUTHORS.md).
- Commit messages end with `AI: <tool / model>` when an AI assistant wrote the change.

## 4. Git
- Work on a branch, open a pull request; the maintainer merges. No force-push to `main`.
- Small commits: `[area] short description` (areas: `interface`, `viewer`, `builder`, `tests`, `docs`, `examples`).

## 5. Tests and claims
- State in every pull request which checks ran (and where) and which must be run on Windows with AQUASIM 2.1g.
- Prefer tests that run without AQUASIM (file writers and parsers with small fixtures).
- Something "works" only when a test or a run has shown it; report numbers. Passing tests are not scientific validation of a model.

## 6. Language
Code, comments and documentation in English.
