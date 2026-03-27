/**
 * Claude AI integration for semantic fold classification and naming
 *
 * Uses claude-opus-4-6 with adaptive thinking to analyze page DOM content
 * and return meaningful section labels for each captured fold.
 */

import Anthropic from '@anthropic-ai/sdk';
import { logger } from './logger.js';

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

/**
 * Classifies page folds using Claude by extracting DOM text hints from the page.
 *
 * @param {import('playwright').Page} page     - An already-loaded Playwright page
 * @param {number} foldCount                   - Number of folds captured
 * @param {number} viewportHeight              - Height of one fold (px)
 * @returns {Promise<string[]>}                - Array of snake_case labels, one per fold
 */
export async function classifyFolds(page, foldCount, viewportHeight) {
  // Extract DOM text snippets per viewport-height band
  const foldSnippets = await extractFoldSnippets(page, foldCount, viewportHeight);

  const prompt = buildPrompt(foldSnippets);

  logger.debug('Sending classification request to Claude...');

  const response = await client.messages.create({
    model: 'claude-opus-4-6',
    max_tokens: 2048,
    thinking: { type: 'adaptive' },
    messages: [{ role: 'user', content: prompt }],
  });

  const textBlock = response.content.find(b => b.type === 'text');
  if (!textBlock) {
    throw new Error('Claude returned no text block');
  }

  return parseLabels(textBlock.text, foldCount);
}

/**
 * Extracts representative text/heading content from each fold band.
 *
 * @param {import('playwright').Page} page
 * @param {number} foldCount
 * @param {number} viewportHeight
 * @returns {Promise<string[]>}
 */
async function extractFoldSnippets(page, foldCount, viewportHeight) {
  return page.evaluate(({ foldCount, viewportHeight }) => {
    const snippets = [];

    for (let i = 0; i < foldCount; i++) {
      const top    = i * viewportHeight;
      const bottom = top + viewportHeight;

      // Collect headings and landmark elements in this viewport band
      const elements = Array.from(document.querySelectorAll(
        'h1, h2, h3, h4, [role="banner"], [role="main"], [role="navigation"], ' +
        '[role="contentinfo"], nav, header, footer, section, article'
      ));

      const texts = elements
        .filter(el => {
          const rect = el.getBoundingClientRect();
          const absTop = rect.top + window.scrollY;
          return absTop >= top && absTop < bottom;
        })
        .map(el => el.innerText?.trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 5);

      snippets.push(texts.length ? texts.join(' | ') : `(fold ${i + 1} — no headings detected)`);
    }

    return snippets;
  }, { foldCount, viewportHeight });
}

/**
 * Builds the prompt to send to Claude.
 *
 * @param {string[]} foldSnippets
 * @returns {string}
 */
function buildPrompt(foldSnippets) {
  const foldList = foldSnippets
    .map((text, i) => `Fold ${i + 1}: ${text}`)
    .join('\n');

  return `You are analyzing a webpage that has been captured fold-by-fold (one viewport height per fold).

Below is extracted text/heading content from each fold:

${foldList}

Your task: Return EXACTLY ${foldSnippets.length} short, descriptive section labels — one per fold, in order.

Rules:
- Each label must be 1–4 words
- Use snake_case (e.g., hero_section, product_grid, pricing_table, footer)
- Be specific: prefer "product_grid" over "content_section"
- Common labels: hero_section, navigation, product_listing, features, testimonials, cta_section, pricing, faq, team, blog_preview, footer
- If a fold has no clear content, use a generic label like section_1, section_2, etc.

Output format — return ONLY a JSON array of strings, nothing else:
["label_1", "label_2", ...]`;
}

/**
 * Parses the Claude response into a string array of labels.
 *
 * @param {string} text
 * @param {number} expectedCount
 * @returns {string[]}
 */
function parseLabels(text, expectedCount) {
  try {
    // Extract JSON array from response (handle potential markdown fences)
    const match = text.match(/\[[\s\S]*?\]/);
    if (!match) throw new Error('No JSON array found in response');

    const labels = JSON.parse(match[0]);
    if (!Array.isArray(labels)) throw new Error('Parsed value is not an array');

    // Ensure correct length — pad or trim as needed
    while (labels.length < expectedCount) {
      labels.push(`section_${labels.length + 1}`);
    }
    return labels.slice(0, expectedCount).map(sanitizeLabel);
  } catch (err) {
    logger.warn(`Failed to parse Claude labels: ${err.message}. Using numeric names.`);
    return Array.from({ length: expectedCount }, (_, i) => `section_${i + 1}`);
  }
}

/**
 * Sanitizes a label to safe snake_case.
 * @param {string} label
 * @returns {string}
 */
function sanitizeLabel(label) {
  return String(label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40) || 'section';
}
