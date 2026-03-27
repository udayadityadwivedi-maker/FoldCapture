/**
 * FoldCapture AI — Web Server
 *
 * Provides a browser UI for the team. Start with:
 *   node server.js
 */

import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createReadStream, existsSync } from 'fs';
import { createGzip } from 'zlib';
import { pipeline } from 'stream/promises';
import archiver from 'archiver';
import crypto from 'crypto';

import { validateURL } from './src/utils.js';
import { captureWebsite } from './src/capture.js';
import { classifyFolds } from './src/classifier.js';
import { getBaseOutputDir } from './src/storage.js';
import { logger } from './src/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app  = express();
const PORT = parseInt(process.env.PORT || '3000');

// ─── Middleware ──────────────────────────────────────────────────────────────

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─── In-memory job store ─────────────────────────────────────────────────────

/**
 * @type {Map<string, {
 *   status: 'running'|'done'|'failed',
 *   url: string,
 *   siteFolder: string|null,
 *   webCount: number,
 *   mobileCount: number,
 *   error: string|null,
 *   clients: Set<import('express').Response>,
 *   events: Array<object>
 * }>}
 */
const jobs = new Map();

// Clean up finished jobs after 30 minutes
const JOB_TTL_MS = 30 * 60 * 1000;

function createJob(url) {
  const id = crypto.randomUUID();
  jobs.set(id, {
    status: 'running',
    url,
    siteFolder: null,
    webCount: 0,
    mobileCount: 0,
    error: null,
    clients: new Set(),
    events: [],
  });
  setTimeout(() => jobs.delete(id), JOB_TTL_MS);
  return id;
}

function broadcastToJob(jobId, event) {
  const job = jobs.get(jobId);
  if (!job) return;
  job.events.push(event);
  const data = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of job.clients) {
    res.write(data);
  }
}

// ─── Routes ──────────────────────────────────────────────────────────────────

// POST /capture — start a new capture job
app.post('/capture', async (req, res) => {
  const { url: rawUrl, semantic } = req.body;

  const { valid, url, error } = validateURL(rawUrl);
  if (!valid) {
    return res.status(400).json({ error });
  }

  if (semantic && !process.env.ANTHROPIC_API_KEY) {
    return res.status(400).json({
      error: 'Semantic mode requires ANTHROPIC_API_KEY to be configured on the server.',
    });
  }

  const jobId = createJob(url);
  res.json({ jobId });

  // Run capture asynchronously
  runCapture(jobId, url, !!semantic).catch(err => {
    logger.error(`Job ${jobId} uncaught error: ${err.message}`);
  });
});

// GET /events/:jobId — SSE stream for real-time progress
app.get('/events/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  // Replay past events so late-joining clients catch up
  for (const event of job.events) {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  }

  // If already done, no need to keep the connection open
  if (job.status !== 'running') {
    res.end();
    return;
  }

  job.clients.add(res);
  req.on('close', () => job.clients.delete(res));
});

// GET /download/:jobId — download screenshots as a ZIP
app.get('/download/:jobId', async (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.status !== 'done') return res.status(409).json({ error: 'Capture not finished yet' });

  const outputRoot = path.join(getBaseOutputDir(), job.siteFolder);
  if (!existsSync(outputRoot)) {
    return res.status(404).json({ error: 'Screenshot folder not found on disk' });
  }

  const zipName = `${job.siteFolder}.zip`;
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);

  const archive = archiver('zip', { zlib: { level: 6 } });
  archive.pipe(res);
  archive.directory(outputRoot, job.siteFolder);
  await archive.finalize();
});

// GET /status/:jobId — poll job status (for non-SSE fallback)
app.get('/status/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json({
    status: job.status,
    url: job.url,
    webCount: job.webCount,
    mobileCount: job.mobileCount,
    error: job.error,
  });
});

// ─── Capture runner ───────────────────────────────────────────────────────────

async function runCapture(jobId, url, semantic) {
  const broadcast = (event) => broadcastToJob(jobId, event);

  broadcast({ type: 'log', message: `Starting capture for: ${url}` });
  broadcast({ type: 'log', message: `Mode: ${semantic ? 'Semantic (Claude AI)' : 'Numeric'}` });

  try {
    const result = await captureWebsite(url, {
      classifyFolds: semantic ? classifyFolds : null,
      onProgress: broadcast,
    });

    const job = jobs.get(jobId);
    if (job) {
      job.status      = 'done';
      job.siteFolder  = result.siteFolder;
      job.webCount    = result.web.count;
      job.mobileCount = result.mobile.count;
    }

    broadcast({
      type: 'done',
      web: result.web.count,
      mobile: result.mobile.count,
      folder: result.siteFolder,
    });

    // Close all SSE clients
    for (const client of job?.clients ?? []) client.end();

  } catch (err) {
    logger.error(`Job ${jobId} failed: ${err.message}`);
    const job = jobs.get(jobId);
    if (job) {
      job.status = 'failed';
      job.error  = err.message;
    }
    broadcast({ type: 'error', message: err.message });
    for (const client of jobs.get(jobId)?.clients ?? []) client.end();
  }
}

// ─── Start server ─────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  logger.info(`FoldCapture AI server running at http://localhost:${PORT}`);
  if (!process.env.ANTHROPIC_API_KEY) {
    logger.warn('ANTHROPIC_API_KEY not set — semantic mode will be unavailable');
  }
});
