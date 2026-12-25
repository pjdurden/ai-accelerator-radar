# AI Accelerator Radar

An investment-committee style dashboard on the AI companies coming out of Y Combinator
and peer accelerators: how big the wave got, what kind of company is actually in it,
and what happened to the ones already funded.

**Live: https://pjdurden.github.io/ai-accelerator-radar/**

Not affiliated with Y Combinator. Built from public data.

## What it answers

- How much of each YC batch is AI, computed the same way for every batch since 2005
- Which of seven AI categories the cohort is drifting into, batch by batch
- The outcome mix (exited / growth stage / still early / dead) per category, on cohorts
  old enough to judge
- AI vs non-AI outcomes, **age-matched** so neither group gets extra years to exit
- How long a cohort takes before the answer is knowable
- Crowding now vs breakout rate then — the "where would I even apply" quadrant
- Market benchmarks for what a round is worth, and terms across five accelerators
- A searchable explorer over all 2,691 AI companies YC has funded

## Method

Every chart except the two curated tables in section 4 is computed from the full
6,150-company YC dataset published by [yc-oss/api](https://github.com/yc-oss/api).

**What counts as an AI company.** A company counts as AI-native if its own one-liner or
description matches an AI vocabulary (AI, LLM, GPT, machine learning, generative,
agentic, neural, foundation model, copilot), or it carries one of YC's AI tags. This is
deliberately *not* tag-only: YC's own tags are missing on roughly 80% of the Winter 2026
and Spring 2026 companies, which would have produced a fake collapse in the trend line.
Text matching over-counts companies that merely mention AI in passing — the number is a
ceiling, and a ceiling is the honest thing to plot when every company now claims AI.

**Categories** are assigned by a priority-ordered rule over tags, industry and
description text, first match wins. Boundary cases exist. Use the explorer to check any
category before acting on it.

**"Breakout"** means a company has reached YC's `Growth` stage, been acquired, or gone
public. It is a coarse proxy — the public dataset carries no revenue, no funding and no
valuation. Team size is the only traction number available.

**Outcome charts** are restricted to Winter 2024 and earlier so every company has had at
least 2½ years. Categories with fewer than 30 seasoned companies are drawn faded.

## Rebuilding

```sh
mkdir -p /tmp/yc
curl -fsSL https://yc-oss.github.io/api/companies/all.json -o /tmp/yc/all.json
curl -fsSL https://yc-oss.github.io/api/meta.json -o /tmp/yc/meta.json
node build.js /tmp/yc/all.json /tmp/yc/meta.json   # → data.json and index.html
node --test test/*.test.js
```

`meta.json` supplies the snapshot date. `.github/workflows/refresh.yml` does the same on the
2nd of each month and pushes the result to a `refresh/...` branch for review.

`index.html` is fully self-contained — the dataset is inlined, there is no build step,
no dependencies and no network calls at runtime. Open the file directly if you prefer.
