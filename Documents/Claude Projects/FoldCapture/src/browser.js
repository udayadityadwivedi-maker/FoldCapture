/**
 * Playwright browser and page configuration
 */

import { chromium, devices } from 'playwright';
import { logger } from './logger.js';

// Viewport presets
export const VIEWPORTS = {
  desktop: {
    width:  parseInt(process.env.DESKTOP_WIDTH  || '1440'),
    height: parseInt(process.env.DESKTOP_HEIGHT || '900'),
  },
  mobile: devices['iPhone 13'],
};

const PAGE_LOAD_TIMEOUT = parseInt(process.env.PAGE_LOAD_TIMEOUT || '10000');
const MAX_RETRIES       = parseInt(process.env.MAX_RETRIES       || '2');

/**
 * Launches a Chromium browser instance.
 * @returns {Promise<import('playwright').Browser>}
 */
export async function launchBrowser() {
  const browser = await chromium.launch({ headless: true });
  logger.debug('Browser launched');
  return browser;
}

/**
 * Opens a new browser context and page configured for the given viewport type.
 *
 * @param {import('playwright').Browser} browser
 * @param {'desktop'|'mobile'} viewportType
 * @returns {Promise<{ context: import('playwright').BrowserContext, page: import('playwright').Page }>}
 */
export async function openPage(browser, viewportType) {
  const contextOptions = viewportType === 'mobile'
    ? { ...VIEWPORTS.mobile }
    : { viewport: VIEWPORTS.desktop };

  const context = await browser.newContext({
    ...contextOptions,
    // Disable resource types that slow loading without adding visual content
    // (handled in page.route below)
  });

  const page = await context.newPage();
  page.setDefaultTimeout(PAGE_LOAD_TIMEOUT);

  return { context, page };
}

/**
 * Navigates to the URL and waits for the page to be ready.
 * Retries up to MAX_RETRIES times on failure.
 *
 * @param {import('playwright').Page} page
 * @param {string} url
 * @returns {Promise<void>}
 */
export async function navigateWithRetry(page, url) {
  let lastError;
  for (let attempt = 1; attempt <= MAX_RETRIES + 1; attempt++) {
    try {
      logger.debug(`Navigation attempt ${attempt} for ${url}`);
      await page.goto(url, {
        waitUntil: 'networkidle',
        timeout: PAGE_LOAD_TIMEOUT,
      });
      logger.debug('Page loaded successfully');
      return;
    } catch (err) {
      lastError = err;
      logger.warn(`Navigation attempt ${attempt} failed: ${err.message}`);
      if (attempt <= MAX_RETRIES) {
        await page.waitForTimeout(1000); // brief pause before retry
      }
    }
  }
  throw new Error(`Failed to load page after ${MAX_RETRIES + 1} attempts: ${lastError?.message}`);
}

/**
 * Returns the full scrollable height of the page.
 * @param {import('playwright').Page} page
 * @returns {Promise<number>}
 */
export async function getPageHeight(page) {
  return page.evaluate(() => document.documentElement.scrollHeight);
}

/**
 * Returns the current viewport height.
 * @param {import('playwright').Page} page
 * @returns {Promise<number>}
 */
export async function getViewportHeight(page) {
  return page.evaluate(() => window.innerHeight);
}

/**
 * Scrolls the page to the given Y position.
 * @param {import('playwright').Page} page
 * @param {number} y
 */
export async function scrollTo(page, y) {
  await page.evaluate(scrollY => window.scrollTo(0, scrollY), y);
}

/**
 * Performs a full-page pre-scroll pass to trigger lazy-loaded content,
 * then scrolls back to the top.
 * @param {import('playwright').Page} page
 */
export async function preScrollPage(page) {
  const pageHeight    = await getPageHeight(page);
  const viewportHeight = await getViewportHeight(page);
  const DELAY_MS = 200;

  logger.debug('Pre-scrolling page to trigger lazy-load');

  let y = 0;
  while (y < pageHeight) {
    await scrollTo(page, y);
    await page.waitForTimeout(DELAY_MS);
    y += viewportHeight;
  }
  await scrollTo(page, 0);
  await page.waitForTimeout(500); // allow final render
}

export { PAGE_LOAD_TIMEOUT, MAX_RETRIES };
