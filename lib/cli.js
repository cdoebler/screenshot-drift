const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const COMMANDS = ['init', 'install', 'test', 'baseline', 'report', 'help'];
const OWN_FLAGS = ['config', 'target', 'url'];

const HELP = `Usage: screenshot-drift <command> [--target <name> | --url <url>] [--config <file>] [playwright args...]

Commands:
  init       Create screenshot-drift.config.js in the current directory
  install    Download Chromium for Playwright (once per machine)
  baseline   Take reference screenshots for the target
  test       Compare the target against its baseline, run health checks and custom specs
  report     Open the HTML report (side-by-side / diff images)

Any other argument goes to Playwright, e.g.:
  screenshot-drift test --target prod --project=mobile -g "home"
  screenshot-drift test --last-failed`;

// Pure: argv → { command, flags, rest }. Unknown arguments pass through to Playwright untouched.
function parseArgs(argv) {
  const [command = 'help', ...args] = argv;
  if (!COMMANDS.includes(command)) throw new Error(`Unknown command "${command}".\n\n${HELP}`);
  const flags = {};
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    const m = args[i].match(/^--([\w-]+)(?:=(.*))?$/);
    if (!m || !OWN_FLAGS.includes(m[1])) {
      rest.push(args[i]);
      continue;
    }
    const value = m[2] ?? args[++i];
    if (value === undefined || value === '') throw new Error(`--${m[1]} needs a value`);
    flags[m[1]] = value;
  }
  if (flags.target && flags.url) throw new Error('Use either --target or --url, not both');
  return { command, flags, rest };
}

function playwright(args, env) {
  const cli = require.resolve('@playwright/test/cli');
  const res = spawnSync(process.execPath, [cli, ...args], { stdio: 'inherit', env });
  if (res.error) throw res.error;
  return res.status ?? 1;
}

function init(cwd) {
  const dest = path.join(cwd, 'screenshot-drift.config.js');
  if (fs.existsSync(dest)) throw new Error(`${dest} already exists`);
  fs.copyFileSync(path.join(ROOT, 'templates', 'screenshot-drift.config.js'), dest);
  console.log(`Created ${dest}\nEdit targets and pages, add ".screenshot-drift/" to .gitignore, then run: screenshot-drift install && screenshot-drift baseline`);
  return 0;
}

// The page list is fixed at baseline time and stored with the baselines: "test" checks the same pages,
// so a page that vanished fails instead of silently dropping out.
async function withSitemap(cfg, childEnv, command) {
  if (!cfg.sitemap) return cfg;
  const file = path.join(cfg.outDir, 'baselines', cfg.target, 'sitemap.json');
  if (command === 'baseline') {
    const { loadSitemapPaths } = require('./sitemap');
    const paths = await loadSitemapPaths(cfg);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(paths, null, 2));
  } else if (!fs.existsSync(file)) {
    throw new Error(`screenshot-drift: no sitemap page list for "${cfg.target}" (${file}). Run "screenshot-drift baseline" first.`);
  }
  childEnv.SCREENSHOT_DRIFT_SITEMAP_PAGES = file;
  const merged = require('./config').readConfig(childEnv);
  if (!merged.pages.length) throw new Error(`screenshot-drift: sitemap ${cfg.sitemap.path} gave no pages (check include/exclude)`);
  return merged;
}

async function run(argv, { cwd = process.cwd(), env = process.env } = {}) {
  const { command, flags, rest } = parseArgs(argv);
  if (command === 'help') {
    console.log(HELP);
    return 0;
  }
  if (command === 'init') return init(cwd);
  if (command === 'install') return playwright(['install', 'chromium', ...rest], env);

  const childEnv = {
    ...env,
    SCREENSHOT_DRIFT_CONFIG: path.resolve(cwd, flags.config || env.SCREENSHOT_DRIFT_CONFIG || 'screenshot-drift.config.js'),
    ...(flags.target && { SCREENSHOT_DRIFT_TARGET: flags.target }),
    ...(flags.url && { SCREENSHOT_DRIFT_URL: flags.url }),
  };
  // Validate before Playwright starts: its own error output for a broken config is hard to read.
  const { readConfig } = require('./config');
  let cfg = readConfig(childEnv);

  if (command === 'report') return playwright(['show-report', path.join(cfg.outDir, 'report'), ...rest], childEnv);
  cfg = await withSitemap(cfg, childEnv, command);
  console.log(`screenshot-drift: ${command} "${cfg.target}" (${cfg.baseURL}), ${cfg.pages.length} pages × ${cfg.viewports.length} viewports`);
  const args = ['test', '--config', path.join(ROOT, 'playwright.config.js'), ...rest];
  if (command === 'baseline') args.push('--update-snapshots');
  return playwright(args, childEnv);
}

module.exports = { parseArgs, run, HELP };
