# AI Content Enhancer

A Node.js CLI tool that rewrites tour category page copy in your local MySQL database into structured, design-system HTML using the [Anthropic Claude API](https://docs.anthropic.com/). Output is consumed by the Private Tours Cape Town / Kabura Simba Next.js destination pages via `dangerouslySetInnerHTML`.

## What it does

1. Connects to your local `tbl_tour_categories` table.
2. Selects active categories (`isDeleted = '0'`) that have not yet been enhanced (`ai_enhanced = 0`), unless you override with env flags.
3. Sends each row’s existing `contents` (plus metadata) to Claude with a fixed system prompt that encodes your destination-page UI standard.
4. Writes the returned HTML fragment back to `contents` and sets `ai_enhanced = 1`.

The script **enhances** existing copy—it does not invent destinations, prices, or facts beyond what the source content implies. Thin content may be expanded slightly, but the category name, heading, and meta fields anchor the narrative.

## How it fits in the stack

```
┌─────────────────────┐     ┌──────────────────────────┐
│  enhance-tour-      │     │  tbl_tour_categories     │
│  categories.js      │────▶│  (contents, ai_enhanced) │
└─────────────────────┘     └────────────┬─────────────┘
         │                               │
         │ Anthropic API                 │ API / backend
         ▼                               ▼
   Claude (HTML fragment)      privatetourscapetown-frontend
                               destination/[...destination_slug].jsx
                               └── <div class="destination-cms">
                                     dangerouslySetInnerHTML
```

Styling for generated markup lives in `ui-development/destinations/destination-pages.css` (mirrored in `privatetourscapetown-frontend/src/styles/destination-pages.css`). See `ui-development/destinations/DESTINATION-PAGE-UI.md` for the human-authored reference.

## Requirements

- **Node.js** 20+ (uses native `--env-file`; ES modules via `"type": "module"`)
- **MySQL** 5.7+ (local dump of the app database)
- **Anthropic API key** with access to the configured model

## Installation

```bash
cd ai-content-enhancer
npm install
cp .env.example .env
# Edit .env with your database credentials and API key
```

## Configuration

Copy `.env.example` to `.env` and set:

| Variable | Required | Description |
|----------|----------|-------------|
| `APP_DB_HOST` | Yes | MySQL host (e.g. `127.0.0.1`) |
| `APP_DB_PORT` | No | Port (default `3306`) |
| `APP_DB_NAME` | Yes | Database name |
| `APP_DB_USER` | Yes | MySQL user |
| `APP_DB_PASSWORD` | No | MySQL password |
| `ANTHROPIC_API_KEY` | Yes | API key from [console.anthropic.com](https://console.anthropic.com/) |
| `CATEGORY_IDS` | No | Comma-separated IDs to process only those rows (still respects `ai_enhanced` unless `FORCE`) |
| `FORCE` | No | Set to `true` to re-process categories already marked `ai_enhanced = 1` |

`.env` is gitignored—never commit API keys or database passwords.

## Usage

Process all pending categories:

```bash
npm start
```

Equivalent:

```bash
node --env-file=.env enhance-tour-categories.js
```

### Examples

**Specific categories only:**

```bash
CATEGORY_IDS=3,7,12 npm start
```

**Re-run enhancement on already-processed rows:**

```bash
FORCE=true npm start
```

**Combine filters:**

```bash
FORCE=true CATEGORY_IDS=5 npm start
```

### Console output

For each category you’ll see progress, token usage (including prompt-cache hits), and success/failure counts. A **1.5 second delay** runs between API calls to reduce rate-limit risk.

## Database behaviour

### `ai_enhanced` column

On first run, if `ai_enhanced` does not exist on `tbl_tour_categories`, the script adds:

```sql
ALTER TABLE tbl_tour_categories
  ADD COLUMN ai_enhanced TINYINT(1) NOT NULL DEFAULT 0;
```

After a successful enhancement:

```sql
UPDATE tbl_tour_categories
SET contents = ?, ai_enhanced = 1
WHERE id = ?;
```

### Row selection

| Condition | Effect |
|-----------|--------|
| Default | `isDeleted = '0'` AND `ai_enhanced = 0` |
| `FORCE=true` | All active categories (ignores `ai_enhanced`) |
| `CATEGORY_IDS=1,2` | Further restricts to those IDs |

Rows with empty API responses are **not** updated and do not get `ai_enhanced = 1`.

## Generated HTML structure

Claude is instructed to output a **raw HTML fragment only**—no `<!DOCTYPE>`, `<html>`, `<head>`, `<body>`, `<style>`, or `<script>`. The page wrapper already provides `.destination-cms` and layout containers.

Sections are produced in this order:

1. **Hero** — `hero-destination dp-hero` with H1, overview, two CTAs  
2. **Highlights** — 4–6 `highlight-item` cards  
3. **Why Choose** — `dp-panel` with `why-go-card` items  
4. **Featured experiences** — `dest-region-card` blocks in `dp-zone`  
5. **When to book** — `timing-card` columns (`--peak`, `--shoulder`, `--green`)  
6. **Final CTA** — `value-strip` callout  

### Design constraints (enforced in the system prompt)

- **Bootstrap 4.6** utilities only (no BS5 `g-*`, `gap-*`, `fs-*`)
- **Font Awesome 6** icons (`fas fa-*`)
- Approved classes: `dp-*`, `why-go-card`, `lever-card`, `dest-region-card`, `value-strip`, etc.
- No inline `style=""` unless unavoidable
- British English, luxury safari tone, ~600–900 words
- Operator voice: “We arrange…”, “Our guides…”

## Claude API details

| Setting | Value |
|---------|--------|
| Model | `claude-opus-4-7` |
| Max tokens | 8000 |
| Thinking | `adaptive` |
| Effort | `high` |
| System prompt | Cached with `cache_control: { type: 'ephemeral' }` to lower cost across many categories |

Input per category includes: `name`, `heading`, `slug`, `meta_description`, `meta_keywords`, and the full existing `contents` field.

## Project layout

```
ai-content-enhancer/
├── enhance-tour-categories.js   # Main script
├── package.json
├── .env.example                 # Template for local config
├── .gitignore                   # node_modules, .env
└── README.md
```

## Safety and workflow tips

1. **Work on a local database dump**, not production, until you’ve reviewed output in the browser.
2. **Back up** `tbl_tour_categories` (or the whole DB) before bulk runs—`FORCE=true` overwrites `contents`.
3. **Spot-check** a few slugs in the frontend after a batch; verify Bootstrap 4 classes render and links/CTAs make sense.
4. **Costs**: Opus with high effort and long outputs can add up; use `CATEGORY_IDS` for pilots before processing every category.
5. **Secrets**: Keep `ANTHROPIC_API_KEY` in `.env` only.

## Troubleshooting

| Issue | What to check |
|-------|----------------|
| `Missing required env vars` | Copy `.env.example` → `.env` and fill `APP_DB_*` + `ANTHROPIC_API_KEY` |
| `Nothing to do` | All active rows may already have `ai_enhanced = 1`; try `FORCE=true` or confirm IDs with `CATEGORY_IDS` |
| Empty response / skip | API or model issue; row left unchanged; check console error |
| DB connection refused | MAMP/MySQL running, host/port/credentials in `.env` |
| Broken layout on site | Generated HTML may use disallowed classes; compare with `DESTINATION-PAGE-UI.md` and `destination-pages.css` |

## Related files in the monorepo

- `privatetourscapetown-frontend/src/pages/destination/[...destination_slug].jsx` — renders `contents`
- `ui-development/destinations/destination-pages.css` — component styles
- `ui-development/destinations/DESTINATION-PAGE-UI.md` — UI authoring guide (source of the system prompt rules)

## License

Internal Kabura / Private Tours tooling—use within this project’s workflow unless otherwise agreed.
