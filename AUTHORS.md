# Authors and provenance

## Maintainer

**Ken M. Richter** (Richter, K. M.) – concept, requirements, design decisions, review, tests with AQUASIM.

## AI tools used in development

Large parts of the code, tests and documentation were written with AI assistants under the maintainer's direction. Every substantially AI-generated or AI-assisted file carries a provenance line near the top that names the tool and model actually used (see [docs/provenance.md](docs/provenance.md)). The table lists the tools and versions recorded so far.

| Tool | Model / version (as recorded) | Contribution |
|---|---|---|
| OpenAI ChatGPT | GPT-6 | First version of the Python interface (October 2026): `parameters.py`, `definitions.py`, `results.py`, `runner.py` |
| Anthropic Claude (claude.ai, with code execution; Claude Agent SDK) | Claude Opus 5.5 (`claude-opus-5-5`) | `aqu_file.py`, `batch.py`, `listing.py`, `aqu_tree.py`, `study.py`, `benchmark.py`, model viewer, study builder, tests and documentation (December 2026) |

Contributions from further tools (for example OpenAI Codex or Claude Code) are added here, with tool and model, when they are made.

## Third-party material

None. AQUASIM itself is **not** part of this repository: it is developed by Peter Reichert at Eawag and must be obtained from Eawag. References to the AQUASIM manual: Reichert, P. (1998), *AQUASIM 2.0 – User Manual*, Eawag, Dübendorf.

## How to cite

Richter, K. M. (2026): *AQUASIM Tools – model viewer, study builder and Python interface for AQUASIM 2.1g*. https://github.com/MilanRadko/aquasim-tools
