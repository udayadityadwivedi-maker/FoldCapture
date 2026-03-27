/**
 * Core fold-by-fold screenshot capture engine
 */

import fs from 'fs';
import {
  launchBrowser,
  openPage,
  navigateWithRetry,
  getPageHeight,
  getViewportHeight,
  scrollTo,
  preScrollPage,
} from './browser.js';
import { createOutputDirs, saveScreenshot } from './storage.js';
import { logger } from './logger.js';
import { pad, sleep } from './utils.js';

// Maximum page height to capture (prevents infinite-scroll runaway)
const MAX_PAGE_HEIGHT = parseInt(process.env.MAX_PAGE_HEIGHT || '30000');

// Delay after each scroll before taking a screenshot (ms)
const SCROLL_DELAY_MIN = parseInt(process.env.SCROLL_DELAY_MIN || '300');
const SCROLL_DELAY_MAX = parseInt(process.env.SCROLL_DELAY_MAX || '600');

function randomDelay() {
  return Math.floor(Math.random() * (SCROLL_DELAY_MAX - SCROLL_DELAY_MIN + 1)) + SCROLL_DELAY_MIN;
}

/**
 * Captures all folds for a single viewport.
 *
 * @param {import('playwright').Browser} browser
 * @param {string} url
 * @param {'desktop'|'mobile'} viewportType
 * @param {string} outputDir
 * @param {string[]|null} semanticNames  - Optional array of semantic labels per fold
 * @param {Function} [onProgress]        - Optional progress callback (message: string) => void
 * @returns {Promise<{ count: number, paths: string[] }>}
 */
async function captureViewport(browser, url, viewportType, outputDir, semanticNames, onProgress) {
  const emit = (msg) => {
    logger.info(msg);
    onProgress?.({ type: 'log', message: msg });
  };

  const { context, page } = await openPage(browser, viewportType);

  try {
    emit(`[${viewportType.toUpperCase()}] Loading page...`);
    await navigateWithRetry(page, url);

    // Pre-scroll to trigger lazy-loaded content
    emit(`[${viewportType.toUpperCase()}] Pre-scrolling to trigger lazy-loaded content...`);
    await preScrollPage(page);

    const totalHeight    = Math.min(await getPageHeight(page), MAX_PAGE_HEIGHT);
    const viewportHeight = await getViewportHeight(page);
    const estimatedFolds = Math.ceil(totalHeight / viewportHeight);

    emit(`[${viewportType.toUpperCase()}] Page height: ${totalHeight}px | ~${estimatedFolds} folds`);
    onProgress?.({ type: 'total', viewport: viewportType, total: estimatedFolds });

    const paths = [];
    let scrollY = 0;
    let foldIndex = 1;

    while (scrollY < totalHeight) {
      await scrollTo(page, scrollY);
      await sleep(randomDelay());

      const filename = buildFilename(foldIndex, semanticNames);
      const buffer   = await page.screenshot({ type: 'png', fullPage: false });
      const filePath = saveScreenshot(buffer, outputDir, filename);

      paths.push(filePath);
      emit(`[${viewportType.toUpperCase()}] Captured fold ${foldIndex}/${estimatedFolds} → ${filename}`);
      onProgress?.({ type: 'fold', viewport: viewportType, fold: foldIndex, total: estimatedFolds, filename });

      scrollY += viewportHeight;
      foldIndex++;

      if (scrollY >= MAX_PAGE_HEIGHT) {
        const msg = `[${viewportType.toUpperCase()}] Reached MAX_PAGE_HEIGHT cap (${MAX_PAGE_HEIGHT}px). Stopping.`;
        logger.warn(msg);
        onProgress?.({ type: 'log', message: msg });
        break;
      }
    }

    emit(`[${viewportType.toUpperCase()}] Done — ${paths.length} screenshot(s) saved.`);
    return { count: paths.length, paths };
  } finally {
    await context.close();
  }
}

/**
 * Builds a filename for the given fold index, incorporating a semantic name if available.
 */
function buildFilename(index, semanticNames) {
  const base = pad(index);
  if (semanticNames && semanticNames[index - 1]) {
    const label = semanticNames[index - 1]
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    return `${base}_${label}.png`;
  }
  return `${base}.png`;
}

/**
 * Main capture orchestrator — captures both desktop and mobile folds.
 *
 * @param {string} url                            - Validated URL to capture
 * @param {object} [options]
 * @param {Function} [options.classifyFolds]      - Optional async fn(page, count, viewportH) → string[]
 * @param {Function} [options.onProgress]         - Optional (event) => void for real-time updates
 * @returns {Promise<{
 *   siteFolder: string,
 *   webDir: string,
 *   mobileDir: string,
 *   web: { count: number, paths: string[] },
 *   mobile: { count: number, paths: string[] }
 * }>}
 */
export async function captureWebsite(url, { classifyFolds, onProgress } = {}) {
  const { webDir, mobileDir, siteFolder } = createOutputDirs(url);

  const emit = (event) => onProgress?.(event);
  const log  = (msg)   => {
    logger.info(msg);
    emit({ type: 'log', message: msg });
  };

  const browser = await launchBrowser();
  try {
    // --- Desktop capture ---
    log('Starting desktop capture...');
    const webResult = await captureViewport(browser, url, 'desktop', webDir, null, onProgress);

    // --- Optional AI classification (needs a live page for DOM extraction) ---
    let semanticNames = null;
    if (classifyFolds) {
      const { context: ctx2, page: page2 } = await openPage(browser, 'desktop');
      try {
        log('Loading page for Claude AI classification...');
        await navigateWithRetry(page2, url);
        const viewportH = await getViewportHeight(page2);

        log('Requesting semantic labels from Claude...');
        emit({ type: 'log', message: '🤖 Claude is analyzing page sections...' });
        semanticNames = await classifyFolds(page2, webResult.count, viewportH);

        log(`Semantic labels: ${semanticNames.join(', ')}`);
        emit({ type: 'log', message: `✓ Labels: ${semanticNames.join(', ')}` });

        renameWithSemanticNames(webDir, webResult.paths, semanticNames);
      } catch (err) {
        const msg = `Claude classification failed, using numeric names: ${err.message}`;
        logger.warn(msg);
        emit({ type: 'log', message: `⚠ ${msg}` });
      } finally {
        await ctx2.close();
      }
    }

    // --- Mobile capture ---
    log('Starting mobile capture...');
    const mobileResult = await captureViewport(browser, url, 'mobile', mobileDir, semanticNames, onProgress);

    return { siteFolder, webDir, mobileDir, web: webResult, mobile: mobileResult };
  } finally {
    await browser.close();
    logger.debug('Browser closed');
  }
}

/**
 * Renames already-saved desktop screenshots to include semantic labels.
 */
function renameWithSemanticNames(dir, existingPaths, semanticNames) {
  for (let i = 0; i < existingPaths.length; i++) {
    const oldPath = existingPaths[i];
    const newName = buildFilename(i + 1, semanticNames);
    const newPath = `${dir}/${newName}`;
    if (oldPath !== newPath) {
      try {
        fs.renameSync(oldPath, newPath);
        existingPaths[i] = newPath;
        logger.debug(`Renamed: ${oldPath} → ${newPath}`);
      } catch (err) {
        logger.warn(`Could not rename ${oldPath}: ${err.message}`);
      }
    }
  }
}
