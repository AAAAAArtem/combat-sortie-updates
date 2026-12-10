const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = process.cwd();
const ENV_SIGNING_PATH = path.join(ROOT, '.env.signing');
const BASE_CONFIG_PATH = path.join(ROOT, 'electron-builder.yml');
const TEMP_CONFIG_PATH = path.join(ROOT, '.electron-builder-signed.json');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key] && val) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(ENV_SIGNING_PATH);

const extraArgs = process.argv.slice(2);

const trustedEndpoint = (process.env.TRUSTED_SIGNING_ENDPOINT || '').trim();
const trustedAccount = (process.env.TRUSTED_SIGNING_ACCOUNT || '').trim();
const trustedProfile = (process.env.TRUSTED_SIGNING_PROFILE || '').trim();
const trustedPublisher = (process.env.TRUSTED_SIGNING_PUBLISHER || '').trim();
const hasAzureCreds = Boolean(
  process.env.AZURE_TENANT_ID &&
    process.env.AZURE_CLIENT_ID &&
    process.env.AZURE_CLIENT_SECRET
);
const hasTrustedSigning = Boolean(
  trustedEndpoint &&
    trustedAccount &&
    trustedProfile &&
    trustedPublisher &&
    hasAzureCreds
);

const hasPfxSigning = Boolean(
  (process.env.CSC_LINK && process.env.CSC_KEY_PASSWORD) ||
    process.env.CSC_NAME ||
    process.env.WIN_CSC_LINK
);

let configArg = BASE_CONFIG_PATH;
let createdTempConfig = false;

if (hasTrustedSigning) {
  console.log(
    '[Signing] Активовано підпис Microsoft Trusted Signing (Azure) для:',
    trustedPublisher
  );
  const overrideConfig = {
    extends: './electron-builder.yml',
    win: {
      signingHashAlgorithms: ['sha256'],
      azureSignOptions: {
        endpoint: trustedEndpoint,
        codeSigningAccountName: trustedAccount,
        certificateProfileName: trustedProfile,
        publisherName: trustedPublisher,
      },
    },
  };
  fs.writeFileSync(TEMP_CONFIG_PATH, JSON.stringify(overrideConfig, null, 2), 'utf8');
  configArg = TEMP_CONFIG_PATH;
  createdTempConfig = true;
} else if (hasPfxSigning) {
  console.log('[Signing] Активовано підпис сертифікатом коду (CSC_LINK / CSC_NAME).');
} else {
  console.log(
    '[Signing] Цифровий підпис не налаштовано (не знайдено .env.signing або змінних середовища).'
  );
  console.log(
    '[Signing] Збірка виконується БЕЗ підпису. Щоб підписати .exe, заповніть .env.signing за зразком .env.signing.example.'
  );
}

try {
  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const args = [
    'electron-builder',
    '--win',
    'nsis',
    'zip',
    '--config',
    configArg,
    ...extraArgs,
  ];
  const result = spawnSync(npxCmd, args, {
    stdio: 'inherit',
    env: process.env,
    shell: process.platform === 'win32',
  });
  if (result.error) {
    console.error('[Signing] Помилка запуску electron-builder:', result.error.message);
    process.exit(1);
  }
  process.exit(typeof result.status === 'number' ? result.status : 1);
} finally {
  if (createdTempConfig && fs.existsSync(TEMP_CONFIG_PATH)) {
    try {
      fs.unlinkSync(TEMP_CONFIG_PATH);
    } catch {
      // ignore cleanup error
    }
  }
}
