// Liest Zugangsdaten für die lokalen Dev-Skripte aus .env (Projektwurzel, nicht im Git) bzw. aus Umgebungsvariablen.
const fs = require('fs');
const path = require('path');

function loadEnv() {
  const file = path.join(__dirname, '..', '.env');
  const env = { ...process.env };
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !line.trim().startsWith('#')) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  const need = ['JIRA_URL', 'JIRA_EMAIL', 'JIRA_API_TOKEN', 'TEMPO_API_TOKEN', 'TIMEBUTLER_API_KEY'];
  const missing = need.filter((k) => !env[k]);
  if (missing.length) {
    console.error(`Fehlende Einstellungen: ${missing.join(', ')} – siehe .env.example`);
    process.exit(1);
  }
  return {
    jiraUrl: env.JIRA_URL.replace(/\/$/, ''),
    jiraAuth: `Basic ${Buffer.from(`${env.JIRA_EMAIL}:${env.JIRA_API_TOKEN}`).toString('base64')}`,
    tempoToken: env.TEMPO_API_TOKEN,
    timebutlerKey: env.TIMEBUTLER_API_KEY,
  };
}

module.exports = { loadEnv };
