import Anthropic from '@anthropic-ai/sdk';
import mysql from 'mysql2/promise';
import 'dotenv/config';

// ---------------------------------------------------------------------------
// System prompt — cached across all category calls to save API costs.
// Encodes the full UI/design standard from ui-development/destinations/.
// ---------------------------------------------------------------------------
const SYSTEM_PROMPT = `You are an expert travel content writer and UI developer specialising in luxury African safari and adventure tourism.

Your task is to ENHANCE EXISTING content for a tour category page on a private tours website (Private Tours Cape Town / Kabura Simba).

You will receive the current \`contents\` field value (plain text or raw HTML). Your job is to:
1. Extract all meaningful information, facts, and copy from the existing content — do not discard any key details.
2. Re-present that content using the approved UI components and theme below.
3. Fill gaps naturally if the existing content is thin, but stay true to what is already there.
Do NOT invent destinations, prices, or facts not implied by the existing content.

## Output rules — CRITICAL
- Output a **raw HTML fragment only** — no \`<!DOCTYPE>\`, no \`<html>\`, no \`<head>\`, no \`<body>\`, no \`<style>\`, no \`<script>\` tags.
- The fragment is injected via \`dangerouslySetInnerHTML\` inside an existing \`<div class="destination-cms">\` wrapper in a Next.js app.
- Do NOT wrap everything in \`<div class="container dp-shell">\` — the page already has a container. Output sections/cards only.
- Do NOT add inline \`style=""\` attributes unless absolutely unavoidable.
- All class names must come from the approved list below (Bootstrap 4.6 utilities + dp-* + content block names).

## Tech stack
- **Bootstrap 4.6.2** — use BS4 utilities only: \`mb-4\`, \`py-5\`, \`row\`, \`col-lg-4\`, \`font-weight-bold\`, \`text-center\`, \`d-flex\`, \`align-items-center\`, etc.
- **Font Awesome 6** — e.g. \`<i class="fas fa-binoculars"></i>\`. Use valid FA6 icon names.
- **NO Bootstrap 5** utilities (no \`g-4\`, \`gap-*\`, \`fs-*\`).

## Approved CSS classes (from destination-pages.css)

### Layout & typography
- \`dp-page\` — cream gradient body (on <body>, not needed in fragment)
- \`dp-shell\` — max-width ~1120px shell (DO NOT use in fragment — already applied)
- \`dp-hero\` / \`hero-destination\` — hero band
- \`dp-head text-center mb-4\` — section title wrapper (icon disc + H2 + rule)
- \`dp-head__icon\` — circle disc behind FA icon
- \`dp-head__rule\` — gold→forest gradient bar under H2
- \`dp-panel\` — large rounded card panel (use for Why Go, When to Go, etc.)
- \`dp-zone py-4 mb-5\` — open layout section with vertical padding only
- \`dp-surface\` — plain white bordered card

### Colour & text tokens (reference CSS vars — do NOT output var() in HTML attrs)
- \`text-safari-ink\` — dark green heading colour (#1c2b24)
- \`font-display\` — Playfair Display for H1/H2

### Buttons
- \`btn btn-safari-primary\` or \`btn dp-btn-primary\` — gold pill CTA
- \`btn btn-safari-outline\` or \`btn dp-btn-outline\` — forest outline pill CTA

### Content block patterns (reuse these before inventing new names)
| Pattern | Classes |
|---------|---------|
| Numbered/icon row card | \`why-go-card\` |
| Three equal columns | \`lever-card\` + \`lever-icon\` |
| Small comparison tiles | \`mini-tile\` + \`tile-icon\` |
| Region/destination block | \`dest-region-card\` + \`dest-icon\` + \`dest-tagline\` + \`dest-meta-line\` |
| Dark callout | \`value-strip\` + \`value-icon\` |
| Checklist | \`daily-covers-panel\` + \`cover-item\` |
| Numbered tips | \`optimize-tip\` + \`tip-num\` |
| Season columns | \`timing-card\` + \`timing-card--peak\` / \`--shoulder\` / \`--green\` |
| Highlight grid | \`highlight-item\` + \`highlight-icon\` |
| Insight callout | \`dp-surface\` or \`welcome-safari .insight-panel\` |

## Required sections (in this order)

1. **Hero band** — \`<header class="hero-destination dp-hero mb-4">\`
   - H1 with category name + tagline (\`font-display\`)
   - 2–3 sentence overview paragraph
   - Two CTA buttons: "Explore [Category] Tours" (primary) + "Tailor My Journey" (outline)

2. **Highlights** — 4–6 icon cards in a Bootstrap row (\`highlight-item\` + \`highlight-icon\`)
   - Each: FA icon + bold title + 1-line description

3. **Why Choose This Experience** — \`dp-panel mb-5\` with \`dp-head\`
   - 3–4 \`why-go-card\` items with icon + title + 2-sentence description

4. **Featured Experiences / Where to Go** — \`dp-zone py-4 mb-5\`
   - 3–4 \`dest-region-card\` blocks: destination/experience name + short description

5. **When to Book** — \`dp-panel mb-5\` with timing cards (\`timing-card\` + \`--peak\`/\`--shoulder\`/\`--green\`)
   - 3 season/timing columns with months + what to expect

6. **Final CTA block** — \`value-strip\` dark callout panel
   - Bold headline + 1-sentence pitch + "Start Planning" primary button

## Tone & copy guidelines
- Luxury, aspirational, personal — avoid generic phrases like "world-class" or "unforgettable"
- First-person plural from the tour operator: "We arrange…", "Our guides…"
- SEO-friendly: naturally weave in the category name and related keywords
- British English spelling (specialise, colour, travelling)
- Aim for ~600–900 words of visible copy across all sections
`;

// ---------------------------------------------------------------------------
// Generate enhanced HTML for one category row
// ---------------------------------------------------------------------------
async function enhanceCategoryContent(category, client) {
  const existingContent = category.contents
    ? category.contents.trim()
    : '(no existing content — build sections from the category name, heading, and meta fields provided)';

  const userPrompt = `Enhance the existing contents for this tour category into a polished HTML fragment.

--- CATEGORY METADATA ---
Name:             ${category.name}
Heading/tagline:  ${category.heading || category.name}
Slug:             ${category.slug}
Meta description: ${category.meta_description || ''}
Meta keywords:    ${category.meta_keywords || ''}

--- EXISTING CONTENTS (enhance this — preserve all facts, re-skin the UI) ---
${existingContent}
--- END OF EXISTING CONTENTS ---

Instructions:
- Use the existing text/HTML above as the source of truth for copy and facts.
- Re-present it using the required sections and CSS classes from your system instructions.
- Follow the section order: Hero → Highlights → Why Choose → Featured Experiences → When to Book → CTA.
- Output only the raw HTML fragment — no \`<html>\`, \`<head>\`, \`<body>\`, or \`<style>\` tags.`;


  console.log(`  → Calling Claude API for "${category.name}"…`);

  const stream = client.messages.stream({
    model: 'claude-opus-4-7',
    max_tokens: 8000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high' },
    system: [
      {
        type: 'text',
        text: SYSTEM_PROMPT,
        cache_control: { type: 'ephemeral' },
      },
    ],
    messages: [
      {
        role: 'user',
        content: userPrompt,
      },
    ],
  });

  const message = await stream.finalMessage();

  const html = message.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')
    .trim();

  const usage = message.usage;
  console.log(
    `  ✓ Done — input: ${usage.input_tokens} tokens (cache hit: ${usage.cache_read_input_tokens ?? 0}), output: ${usage.output_tokens} tokens`
  );

  return html;
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------
async function main() {
  // Validate required env vars
  const required = ['APP_DB_HOST', 'APP_DB_NAME', 'APP_DB_USER', 'ANTHROPIC_API_KEY'];
  const missing = required.filter((k) => !process.env[k]);
  if (missing.length) {
    console.error(`Missing required env vars: ${missing.join(', ')}`);
    console.error('Copy .env.example → .env and fill in the values.');
    process.exit(1);
  }

  // Parse optional category ID filter
  const filterIds = process.env.CATEGORY_IDS
    ? process.env.CATEGORY_IDS.split(',').map((id) => parseInt(id.trim(), 10)).filter(Boolean)
    : [];

  // Connect to MySQL
  const db = await mysql.createConnection({
    host: process.env.APP_DB_HOST,
    port: parseInt(process.env.APP_DB_PORT || '3306', 10),
    database: process.env.APP_DB_NAME,
    user: process.env.APP_DB_USER,
    password: process.env.APP_DB_PASSWORD || '',
    charset: 'utf8mb4',
  });

  console.log(`Connected to database "${process.env.APP_DB_NAME}" on ${process.env.APP_DB_HOST}`);

  // Ensure ai_enhanced column exists (MySQL 5.7 compatible)
  const [cols] = await db.execute(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'tbl_tour_categories' AND COLUMN_NAME = 'ai_enhanced'`,
    [process.env.APP_DB_NAME]
  );
  if (!cols.length) {
    await db.execute(
      `ALTER TABLE tbl_tour_categories ADD COLUMN ai_enhanced TINYINT(1) NOT NULL DEFAULT 0`
    );
    console.log('Added ai_enhanced column to tbl_tour_categories');
  }

  const forceAll = process.env.FORCE === 'true';

  // Fetch active categories — skip already-enhanced unless FORCE=true
  let query = `
    SELECT id, name, slug, heading, contents, meta_title, meta_description, meta_keywords, ai_enhanced
    FROM tbl_tour_categories
    WHERE isDeleted = '0'
  `;
  const params = [];

  if (!forceAll) {
    query += ` AND ai_enhanced = 0`;
  }

  if (filterIds.length) {
    query += ` AND id IN (${filterIds.map(() => '?').join(',')})`;
    params.push(...filterIds);
  }

  query += ' ORDER BY id ASC';

  if (forceAll) console.log('FORCE mode — re-processing all categories including already-enhanced ones.');

  const [categories] = await db.query(query, params);
  console.log(`Found ${categories.length} active categor${categories.length === 1 ? 'y' : 'ies'} to process.\n`);

  if (!categories.length) {
    console.log('Nothing to do.');
    await db.end();
    return;
  }

  // Initialise Anthropic client
  const client = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
  });

  let processed = 0;
  let failed = 0;

  for (const category of categories) {
    console.log(`[${processed + 1}/${categories.length}] Processing: ${category.name} (id=${category.id})`);

    try {
      const html = await enhanceCategoryContent(category, client);

      if (!html) {
        console.warn(`  ⚠ Empty response for "${category.name}" — skipping DB update.`);
        failed++;
        continue;
      }

      await db.execute(
        'UPDATE tbl_tour_categories SET contents = ?, ai_enhanced = 1 WHERE id = ?',
        [html, category.id]
      );

      console.log(`  ✓ Updated contents for "${category.name}" [ai_enhanced = 1]\n`);
      processed++;
    } catch (err) {
      console.error(`  ✗ Error processing "${category.name}": ${err.message}`);
      failed++;
    }

    // Polite delay between API calls to avoid rate limits
    if (processed + failed < categories.length) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }

  await db.end();

  console.log('─'.repeat(50));
  console.log(`Finished. Updated: ${processed}  |  Failed: ${failed}`);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
