/**
 * Folder creation and file storage management
 */

import fs from 'fs';
import path from 'path';
import { urlToFolderName } from './utils.js';
import { logger } from './logger.js';

const BASE_OUTPUT_DIR = process.env.OUTPUT_DIR
  ? path.resolve(process.env.OUTPUT_DIR)
  : path.resolve('screenshots');

/**
 * Creates the output folder structure for a given URL:
 *   screenshots/<site_folder>/web/
 *   screenshots/<site_folder>/mobile/
 *
 * @param {string} url
 * @returns {{ webDir: string, mobileDir: string, siteFolder: string }}
 */
export function createOutputDirs(url) {
  const siteFolder = urlToFolderName(url);
  const siteDir    = path.join(BASE_OUTPUT_DIR, siteFolder);
  const webDir     = path.join(siteDir, 'web');
  const mobileDir  = path.join(siteDir, 'mobile');

  for (const dir of [webDir, mobileDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  logger.debug('Output directories created', { webDir, mobileDir });
  return { webDir, mobileDir, siteFolder };
}

/**
 * Saves a screenshot buffer to disk.
 *
 * @param {Buffer} buffer     - PNG image buffer from Playwright
 * @param {string} dir        - Target directory
 * @param {string} filename   - e.g. "01.png" or "01_hero_section.png"
 * @returns {string}          - Absolute path to the saved file
 */
export function saveScreenshot(buffer, dir, filename) {
  const filePath = path.join(dir, filename);
  fs.writeFileSync(filePath, buffer);
  logger.debug(`Saved screenshot: ${filePath}`);
  return filePath;
}

/**
 * Returns the base output directory (for display purposes).
 */
export function getBaseOutputDir() {
  return BASE_OUTPUT_DIR;
}
