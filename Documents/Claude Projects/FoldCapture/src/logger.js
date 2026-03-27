/**
 * Simple structured logger for FoldCapture
 */

const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
const currentLevel = LEVELS[process.env.LOG_LEVEL?.toLowerCase()] ?? LEVELS.info;

function timestamp() {
  return new Date().toISOString();
}

function log(level, message, data) {
  if (LEVELS[level] < currentLevel) return;

  const prefix = {
    debug: '\x1b[90m[DEBUG]\x1b[0m',
    info:  '\x1b[36m[INFO] \x1b[0m',
    warn:  '\x1b[33m[WARN] \x1b[0m',
    error: '\x1b[31m[ERROR]\x1b[0m',
  }[level];

  const ts = `\x1b[90m${timestamp()}\x1b[0m`;
  const line = data
    ? `${ts} ${prefix} ${message} ${JSON.stringify(data)}`
    : `${ts} ${prefix} ${message}`;

  if (level === 'error') {
    process.stderr.write(line + '\n');
  } else {
    process.stdout.write(line + '\n');
  }
}

export const logger = {
  debug: (msg, data) => log('debug', msg, data),
  info:  (msg, data) => log('info',  msg, data),
  warn:  (msg, data) => log('warn',  msg, data),
  error: (msg, data) => log('error', msg, data),

  /** Logs a summary of a completed capture run */
  summary({ url, totalTime, webCount, mobileCount, errors }) {
    const divider = '\x1b[90m' + '─'.repeat(60) + '\x1b[0m';
    process.stdout.write([
      divider,
      `\x1b[1mCapture Summary\x1b[0m`,
      `  URL      : ${url}`,
      `  Duration : ${totalTime}`,
      `  Desktop  : ${webCount} screenshot(s)`,
      `  Mobile   : ${mobileCount} screenshot(s)`,
      errors.length ? `  Errors   : ${errors.join(', ')}` : `  Errors   : none`,
      divider,
    ].join('\n') + '\n');
  },
};
