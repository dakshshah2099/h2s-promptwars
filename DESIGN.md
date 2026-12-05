---
world: notation-diagram-systems-orienteering-map
mode: operate
seed: seed:f3ffd7369bfb2e2b
---

# Design System: MedPulse AI (Orienteering Supply Map)

## Visual World & Surface Mode

- **Mode**: `Operate` (clinical supply-chain operations command center).
- **World**: `Orienteering Supply Map` (`notation-diagram-systems-orienteering-map`), where porcelain terrain represents facility inventory levels and **Course Purple (`#7B2CBF`)** legs trace active redistribution routes between numbered facility control circles.

## Color Tokens

| Role | Token | Value | Usage |
|---|---|---|---|
| Canvas Ground | `--surface-porcelain` | `#FBFBF9` | Page background ("Runnable Forest") |
| Card / Sheet | `--surface-paper` | `#FFFFFF` | Primary panels, tables, dialogs |
| Secondary Surface | `--surface-contour` | `#F4F1EA` | Table headers, control bars, legend panel |
| Hairline Border | `--border-contour` | `#E5DFD3` | Inner dividers, table gridlines |
| Outer Border | `--border-ink` | `#D4CBBC` | Card borders, inputs, secondary buttons |
| Primary Ink | `--ink-primary` | `#1C1917` | Headings, table rows, primary copy |
| Secondary Ink | `--ink-secondary` | `#57534E` | Supporting labels, metadata |
| Contour Ink | `--ink-contour` | `#8C5A2B` | Axis ticks, simulation day tags, truck metadata |
| Course Purple | `--course-purple` | `#7B2CBF` | Primary CTAs, active tabs, course legs, control badges |
| Course Purple Hover | `--course-purple-hover` | `#6B21A8` | Button hover state |
| Course Purple Soft | `--course-purple-soft` | `#F5EEFC` | Active pill fills, control circles |
| Critical Stockout | — | `#DC2626` / `#FEF2F2` | `< 5d` or `< leadTime` stockout risk |
| Expiry / Warning | — | `#D97706` / `#FFFBEB` | `5–10d` warning & near-expiry At-Risk Stock |
| Healthy / In-Transit | — | `#15803D` / `#F0FDF4` | Safe buffers, constraint checks, in-transit legs |

## Typography

- **Display / Headings & KPI Numerals**: `Barlow Condensed` (`600`, `700`) with `tabular-nums`.
- **UI & Body**: `Barlow` (`400`, `500`, `600`, `700`).
- **Batch / Lot / Action Codes**: `JetBrains Mono` (`400`, `500`, `600`).

## Structural & Interaction Rules

- **Elevation**: Single `1px` border (`#D4CBBC` / `#E5DFD3`), zero drop-shadow ghosts.
- **Overlays**: Native `<dialog>` (`showModal()`, `overscroll-behavior: contain`, `::backdrop`).
- **Tables**: Semantic `<table>` inside `@container`-queried `.table-wrapper` with sticky headers and `scrollbar-gutter: stable`.
