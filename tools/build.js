// Build Windows de Vulqen, signé dès qu'une signature est configurée.
//
//   node tools/build.js          build NSIS + portable + MSI (dist/)
//   node tools/build.js --dry    affiche seulement le mode de signature retenu
//
// Signature lue hors du projet, dans %APPDATA%\Vulqen-build\signing.json
// (jamais dans le dépôt). Deux formes acceptées :
//
// 1) Azure Artifact Signing (ex-Trusted Signing, 9,99 $/mois) :
//    {
//      "azure": {
//        "publisherName": "Nom exact du certificat",
//        "endpoint": "https://weu.codesigning.azure.net/",
//        "codeSigningAccountName": "vulqen",
//        "certificateProfileName": "vulqen-public",
//        "tenantId": "...", "clientId": "...", "clientSecret": "..."
//      }
//    }
// 2) Certificat classique (.pfx, OV d'une autorité) :
//    { "pfx": { "path": "C:\\...\\vulqen.pfx", "password": "..." } }
//
// Sans fichier : build non signé (SmartScreen affichera « Windows a protégé
// votre ordinateur » sur toute nouvelle version).
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DRY = process.argv.includes('--dry');
const CFG = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Vulqen-build', 'signing.json');

function readSigning() {
  if (!fs.existsSync(CFG)) return null;
  const raw = JSON.parse(fs.readFileSync(CFG, 'utf8'));
  if (raw.azure) {
    const a = raw.azure;
    for (const k of ['publisherName', 'endpoint', 'codeSigningAccountName', 'certificateProfileName', 'tenantId', 'clientId', 'clientSecret']) {
      if (!a[k]) throw new Error(`signing.json : champ azure.${k} manquant`);
    }
    return { mode: 'azure', a };
  }
  if (raw.pfx) {
    if (!raw.pfx.path || !fs.existsSync(raw.pfx.path)) throw new Error('signing.json : pfx.path introuvable');
    return { mode: 'pfx', p: raw.pfx };
  }
  throw new Error('signing.json : ni "azure" ni "pfx"');
}

const sign = readSigning();
const env = { ...process.env };
const extra = [];

if (!sign) {
  env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
  console.warn('\n[build] AUCUNE SIGNATURE : SmartScreen bloquera l\'installeur chez les nouveaux utilisateurs.');
  console.warn(`[build] Configurer ${CFG} (voir en-tête de tools/build.js).\n`);
} else if (sign.mode === 'azure') {
  const a = sign.a;
  env.AZURE_TENANT_ID = a.tenantId;
  env.AZURE_CLIENT_ID = a.clientId;
  env.AZURE_CLIENT_SECRET = a.clientSecret;
  env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
  extra.push(
    `-c.win.azureSignOptions.publisherName=${a.publisherName}`,
    `-c.win.azureSignOptions.endpoint=${a.endpoint}`,
    `-c.win.azureSignOptions.codeSigningAccountName=${a.codeSigningAccountName}`,
    `-c.win.azureSignOptions.certificateProfileName=${a.certificateProfileName}`
  );
  console.log(`[build] Signature Azure Artifact Signing : ${a.publisherName} (${a.codeSigningAccountName}/${a.certificateProfileName})`);
} else {
  env.CSC_LINK = sign.p.path;
  env.CSC_KEY_PASSWORD = sign.p.password || '';
  console.log(`[build] Signature certificat : ${sign.p.path}`);
}

if (DRY) process.exit(0);

const cli = path.join(ROOT, 'node_modules', 'electron-builder', 'cli.js');
execFileSync(process.execPath, [cli, '--win', '--x64', '--publish', 'never', ...extra], { cwd: ROOT, env, stdio: 'inherit' });

// Contrôle : statut Authenticode de chaque livrable.
const pkg = require(path.join(ROOT, 'package.json'));
const files = [pkg.build.nsis.artifactName, pkg.build.portable.artifactName, pkg.build.msi.artifactName]
  .map(f => path.join(ROOT, 'dist', f)).filter(f => fs.existsSync(f));
let bad = 0;
for (const f of files) {
  const st = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-AuthenticodeSignature -LiteralPath '${f.replace(/'/g, "''")}').Status`], { encoding: 'utf8' }).trim();
  console.log(`[build] ${path.basename(f)} : ${st}`);
  if (st !== 'Valid') bad++;
}
if (sign && bad) { console.error('[build] Signature attendue mais absente ou invalide.'); process.exit(1); }
