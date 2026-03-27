/**
 * FoldCapture AI — CLI Entry Point
 *
 * Usage:
 *   node index.js <url> [--semantic]
 *
 * Options:
 *   --semantic   Use Claude AI to generate semantic folder names (requires ANTHROPIC_API_KEY)
 *   --help       Show help
 *
 * Examples:
 *   node index.js https://example.com
 *   node index.js example.com --semantic
 */

import 'dotenv/config';
import path from 'path';
import { validateURL } from './src/utils.js';
import { captureWebsite } from './src/capture.js';
import { classifyFolds } from './src/classifier.js';
import { logger } from './src/logger.js';
import { getBaseOutputDir } from './src/storage.js';
import { formatDuration } from './src/utils.js';

// ─── Parse CLI arguments ────────────────────────────────────────────────────

const args = process.argv.slice(2);

if (args.includes('--help') || args.length === 0) {
  printHelp();
  process.exit(0);
}

const useSemantic = args.includes('--semantic');
const urlArg      = args.find(a => !a.startsWith('--'));

if (!urlArg) {
  console.error('\x1b[31mError:\x1b[0m No URL provided. Run with --help for usage.');
  process.exit(1);
}

// ─── Validate URL ───────────────────────────────────────────────────────────

const { valid, url, error } = validateURL(urlArg);

if (!valid) {
  console.error(`\x1b[31mError:\x1b[0m ${error}`);
  process.exit(1);
}

// ─── Validate API key if semantic mode requested ─────────────────────────────

if (useSemantic && !process.env.ANTHROPIC_API_KEY) {
  console.error(
    '\x1b[31mError:\x1b[0m --semantic requires ANTHROPIC_API_KEY to be set in your environment or .env file.'
  );
  process.exit(1);
}

// ─── Run ─────────────────────────────────────────────────────────────────────

console.log(`
\x1b[1m╔═════════════════════════════╗
║   FoldCapture AI            ║
╚═════════════════════════════╝\x1b[0m
  URL    : \x1b[36m${url}\x1b[0m
  Mode   : ${useSemantic ? '\x1b[35mSemantic (Claude AI)\x1b[0m' : 'Numeric'}
  Output : ${getBaseOutputDir()}
`);

const startTime = Date.now();
const errors    = [];

try {
  const result = await captureWebsite(url, {
    classifyFolds: useSemantic ? classifyFolds : null,
  });

  const elapsed = formatDuration(Date.now() - startTime);

  logger.summary({
    url,
    totalTime: elapsed,
    webCount:    result.web.count,
    mobileCount: result.mobile.count,
    errors,
  });

  const outputRoot = path.join(getBaseOutputDir(), result.siteFolder);
  console.log(`\n\x1b[32m✓ Screenshots saved to:\x1b[0m ${outputRoot}\n`);
  console.log(`  └── web/    (${result.web.count} files)`);
  console.log(`  └── mobile/ (${result.mobile.count} files)\n`);

} catch (err) {
  logger.error(`Capture failed: ${err.message}`);
  if (process.env.LOG_LEVEL === 'debug') {
    console.error(err.stack);
  }
  process.exit(1);
}

// ─── Help ────────────────────────────────────────────────────────────────────

function printHelp() {
  console.log(`
\x1b[1mFoldCapture AI\x1b[0m — Fold-by-fold webpage screenshot tool

\x1b[1mUSAGE\x1b[0m
  node index.js <url> [options]

\x1b[1mOPTIONS\x1b[0m
  --semantic    Use Claude AI to label folds with semantic names
                (requires ANTHROPIC_API_KEY in environment or .env)
  --help        Show this help message

\x1b[1mEXAMPLES\x1b[0m
  node index.js https://stripe.com
  node index.js notion.so --semantic
  node index.js https://github.com --semantic

\x1b[1mOUTPUT STRUCTURE\x1b[0m
  screenshots/
  └── <site_name>/
      ├── web/          ← Desktop (1440×900)
      │   ├── 01.png
      │   └── 02.png
      └── mobile/       ← iPhone 13 emulation
          ├── 01.png
          └── 02.png

\x1b[1mENVIRONMENT VARIABLES\x1b[0m  (can be set in .env)
  ANTHROPIC_API_KEY     Claude API key (for --semantic mode)
  OUTPUT_DIR            Where to save screenshots (default: ./screenshots)
  DESKTOP_WIDTH         Desktop viewport width  (default: 1440)
  DESKTOP_HEIGHT        Desktop viewport height (default: 900)
  PAGE_LOAD_TIMEOUT     Page load timeout in ms (default: 10000)
  MAX_RETRIES           Navigation retry count  (default: 2)
  MAX_PAGE_HEIGHT       Max capture height in px (default: 30000)
  SCROLL_DELAY_MIN      Min delay after scroll ms (default: 300)
  SCROLL_DELAY_MAX      Max delay after scroll ms (default: 600)
  LOG_LEVEL             debug | info | warn | error (default: info)
`);
}
