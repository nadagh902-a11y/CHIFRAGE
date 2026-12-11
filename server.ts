import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import type {NextFunction, Request, Response} from 'express';
import JSZip from 'jszip';
import multer from 'multer';
import nodemailer from 'nodemailer';
import {createServer as createViteServer} from 'vite';
import type {
  AdminRequestItem,
  AppFeature,
  AppInfo,
  PackageEntry,
  PackageInfo,
  RequestStatus,
} from './src/shared/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, 'data');
const PACKAGES_DIR = path.resolve(DATA_DIR, 'packages');
const TMP_UPLOADS_DIR = path.resolve(DATA_DIR, 'tmp-uploads');
const ACTIVE_ZIP_PATH = path.resolve(PACKAGES_DIR, 'active-setup.zip');
const DB_PATH = path.resolve(DATA_DIR, 'db.json');
const ADMIN_PATH = path.resolve(DATA_DIR, 'admin.json');

interface StoredRequest {
  id: string;
  requesterName: string;
  requesterEmail: string;
  organization: string;
  reason: string;
  status: RequestStatus;
  createdAt: string;
  decidedAt: string | null;
  downloadCount: number;
  emailNotificationSent: boolean;
  emailNotificationError: string | null;
  approvalEmailSent: boolean;
  approvalTokenHash: string;
  requesterSecretHash: string;
  downloadToken: string | null;
}

interface DatabaseSchema {
  appInfo: AppInfo;
  currentPackage: PackageInfo;
  requests: StoredRequest[];
}

interface AdminConfig {
  passwordHash: string | null;
  sessionSecret: string;
}

function ensureDirectories(): void {
  fs.mkdirSync(DATA_DIR, {recursive: true});
  fs.mkdirSync(PACKAGES_DIR, {recursive: true});
  fs.mkdirSync(TMP_UPLOADS_DIR, {recursive: true});
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function loadAdminConfig(): AdminConfig {
  ensureDirectories();
  if (fs.existsSync(ADMIN_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(ADMIN_PATH, 'utf8')) as Partial<AdminConfig>;
      if (parsed.sessionSecret) {
        return {
          passwordHash: parsed.passwordHash ?? null,
          sessionSecret: parsed.sessionSecret,
        };
      }
    } catch {
      // Recreate corrupted admin config below
    }
  }
  const initial: AdminConfig = {
    passwordHash: null,
    sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  };
  atomicWriteJson(ADMIN_PATH, initial);
  return initial;
}

function saveAdminConfig(config: AdminConfig): void {
  atomicWriteJson(ADMIN_PATH, config);
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function sha256Hex(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getEffectiveSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  return loadAdminConfig().sessionSecret;
}

function signAdminToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'admin',
      exp: Date.now() + 24 * 60 * 60 * 1000,
    }),
    'utf8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getEffectiveSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string | undefined): boolean {
  if (!token) return false;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return false;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', getEffectiveSessionSecret())
    .update(payload)
    .digest('base64url');
  if (!safeEqualStrings(sig, expectedSig)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function isAdminConfigured(): boolean {
  if (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0) {
    return true;
  }
  const cfg = loadAdminConfig();
  return Boolean(cfg.passwordHash);
}

function extractBearerToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return undefined;
  return authHeader.slice(7).trim();
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!verifyAdminToken(token)) {
    res.status(401).json({error: 'Authentification administrateur requise.'});
    return;
  }
  next();
}

function sanitizeFilename(rawName: string, fallback = 'Application_Setup.zip'): string {
  const base = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!base || base === '.' || base === '..') return fallback;
  return base.toLowerCase().endsWith('.zip') ? base : `${base}.zip`;
}

function sanitizeRelativeZipPath(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const safeParts = normalized
    .split('/')
    .filter((part) => part && part !== '.' && part !== '..')
    .map((part) => part.replace(/[<>:"|?*]/g, '_'));
  return safeParts.join('/') || 'fichier';
}

function isZipMagicBytes(buffer: Buffer): boolean {
  if (buffer.length < 4) return false;
  const b0 = buffer[0];
  const b1 = buffer[1];
  const b2 = buffer[2];
  const b3 = buffer[3];
  return (
    b0 === 0x50 &&
    b1 === 0x4b &&
    ((b2 === 0x03 && b3 === 0x04) || (b2 === 0x05 && b3 === 0x06) || (b2 === 0x07 && b3 === 0x08))
  );
}

async function inspectZipBuffer(buffer: Buffer): Promise<PackageEntry[]> {
  const zip = await JSZip.loadAsync(buffer);
  const entries: PackageEntry[] = [];
  const files = Object.values(zip.files);
  for (const file of files) {
    if (file.dir) continue;
    const uncompressed = (file as unknown as {_data?: {uncompressedSize?: number}})._data
      ?.uncompressedSize;
    let size = typeof uncompressed === 'number' ? uncompressed : 0;
    if (size === 0) {
      const content = await file.async('uint8array');
      size = content.byteLength;
    }
    entries.push({
      name: file.name,
      size,
    });
    if (entries.length >= 40) break;
  }
  return entries;
}

async function isValidZipFile(filePath: string): Promise<{
  valid: boolean;
  buffer?: Buffer;
  entries?: PackageEntry[];
}> {
  try {
    if (!fs.existsSync(filePath)) return {valid: false};
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 22) return {valid: false};
    const buffer = fs.readFileSync(filePath);
    if (!isZipMagicBytes(buffer)) return {valid: false};
    const entries = await inspectZipBuffer(buffer);
    return {valid: true, buffer, entries};
  } catch {
    return {valid: false};
  }
}

function readZipHeaderOk(filePath: string): {ok: boolean; size: number} {
  try {
    if (!fs.existsSync(filePath)) return {ok: false, size: 0};
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 22) return {ok: false, size: 0};
    const fd = fs.openSync(filePath, 'r');
    try {
      const header = Buffer.alloc(4);
      const bytesRead = fs.readSync(fd, header, 0, 4, 0);
      return {ok: bytesRead === 4 && isZipMagicBytes(header), size: stat.size};
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return {ok: false, size: 0};
  }
}

async function createStarterZip(appInfo: AppInfo): Promise<{
  buffer: Buffer;
  entries: PackageEntry[];
  sha256: string;
}> {
  const zip = new JSZip();
  const readmeText = [
    `${appInfo.appName} — Pack d'installation WinZip (${appInfo.version})`,
    '====================================================================',
    '',
    'Ce fichier .zip de démonstration a été généré automatiquement lors de',
    'l’initialisation de votre portail de distribution.',
    '',
    'Pour publier votre véritable installateur :',
    '1. Ouvrez l’onglet "Espace Propriétaire" sur votre site.',
    '2. Importez votre archive WinZip (.zip) ou sélectionnez les fichiers',
    '   de votre application dans l’Exportateur WinZip Setup intégré.',
    '',
    `Contact administrateur : ${appInfo.ownerEmail}`,
    '',
  ].join('\r\n');

  const installerBat = [
    '@echo off',
    `title Installation de ${appInfo.appName} (${appInfo.version})`,
    'echo ======================================================',
    `echo   Assistant d'installation - ${appInfo.appName}`,
    'echo ======================================================',
    'echo.',
    'echo Extraction et verification des fichiers terminees.',
    'echo Consultez LisezMoi_Installation.txt pour les instructions.',
    'pause',
    '',
  ].join('\r\n');

  const manifest = JSON.stringify(
    {
      name: appInfo.appName,
      version: appInfo.version,
      platform: appInfo.platform,
      createdAt: new Date().toISOString(),
      packFormat: 'WinZip Compatible ZIP (DEFLATE)',
    },
    null,
    2,
  );

  zip.file('LisezMoi_Installation.txt', readmeText);
  zip.file('Installer.bat', installerBat);
  zip.file('manifest.json', manifest);

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: {level: 6},
  });

  const entries = await inspectZipBuffer(buffer);
  return {
    buffer,
    entries,
    sha256: sha256Hex(buffer),
  };
}

function defaultAppInfo(): AppInfo {
  return {
    appName: 'Aafaaq',
    tagline: 'Solution professionnelle Windows prête à installer via archive WinZip (.zip)',
    description:
      'Téléchargez le pack d’installation complet de notre application. Chaque demande est vérifiée par le propriétaire afin de garantir une distribution maîtrisée et sécurisée de l’archive d’installation.',
    version: '1.0.0',
    platform: 'Windows 10 / Windows 11 (64-bit)',
    ownerName: 'Elouad Mohammed',
    ownerTitle: 'Software & Web Developer',
    ownerEmail: process.env.OWNER_EMAIL || 'salammohamed1888@gmail.com',
    releaseNotes: [
      'Archive WinZip (.zip) compressée avec vérification d’intégrité SHA-256.',
      'Script d’installation rapide inclus et documentation de démarrage.',
      'Distribution contrôlée avec autorisation préalable par e-mail.',
    ],
    features: [
      {
        title: '01. Pack d’installation autonome',
        description:
          'Tous les composants requis sont regroupés dans une seule archive .zip compatible WinZip, Windows Explorer et 7-Zip.',
      },
      {
        title: '02. Validation directe par e-mail',
        description:
          'Dès qu’un utilisateur demande l’accès, le propriétaire reçoit une notification et valide le téléchargement en un clic.',
      },
      {
        title: '03. Intégrité contrôlée SHA-256',
        description:
          'Chaque version publiée dispose d’une empreinte cryptographique unique permettant de vérifier l’authenticité du fichier.',
      },
    ],
  };
}

let dbCache: DatabaseSchema | null = null;

async function initDatabase(): Promise<DatabaseSchema> {
  ensureDirectories();
  if (fs.existsSync(DB_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8')) as DatabaseSchema;
      let needsSave = false;
      if (!parsed.appInfo.appName || parsed.appInfo.appName === 'MonApplication Desktop') {
        parsed.appInfo.appName = 'Aafaaq';
        needsSave = true;
      }
      if (!parsed.appInfo.ownerName) {
        parsed.appInfo.ownerName = 'Elouad Mohammed';
        needsSave = true;
      }
      if (!parsed.appInfo.ownerTitle) {
        parsed.appInfo.ownerTitle = 'Software & Web Developer';
        needsSave = true;
      }
      if (!parsed.currentPackage.isRemoved && !parsed.currentPackage.softwareName) {
        parsed.currentPackage.softwareName = 'Chiffrage elec';
        needsSave = true;
      }
      if (!parsed.currentPackage?.isRemoved) {
        let activeCheck = await isValidZipFile(ACTIVE_ZIP_PATH);

        if (!activeCheck.valid) {
          // Recover from accidentally double-extension or alternate .zip files in PACKAGES_DIR (e.g. active-setup.zip.zip)
          const candidates = fs
            .readdirSync(PACKAGES_DIR)
            .filter((name) => name !== path.basename(ACTIVE_ZIP_PATH) && name.toLowerCase().endsWith('.zip'))
            .map((name) => path.resolve(PACKAGES_DIR, name));

          for (const candidatePath of candidates) {
            const candidateCheck = await isValidZipFile(candidatePath);
            if (candidateCheck.valid && candidateCheck.buffer && candidateCheck.entries) {
              fs.writeFileSync(ACTIVE_ZIP_PATH, candidateCheck.buffer);
              fs.rmSync(candidatePath, {force: true});
              activeCheck = candidateCheck;
              const fallbackLabel = parsed.currentPackage?.softwareName || parsed.appInfo.appName;
              const cleanName = sanitizeFilename(`${fallbackLabel}_Setup_v${parsed.appInfo.version}.zip`);
              parsed.currentPackage = {
                filename:
                  parsed.currentPackage?.isDefaultSample || !parsed.currentPackage?.filename
                    ? cleanName
                    : sanitizeFilename(parsed.currentPackage.filename),
                softwareName: parsed.currentPackage?.softwareName || 'Chiffrage elec',
                sizeBytes: candidateCheck.buffer.byteLength,
                sha256: sha256Hex(candidateCheck.buffer),
                uploadedAt: new Date().toISOString(),
                contentsPreview: candidateCheck.entries,
                downloadCount: parsed.currentPackage?.downloadCount || 0,
                isDefaultSample: false,
                isRemoved: false,
              };
              needsSave = true;
              break;
            }
          }
        }

        if (!activeCheck.valid) {
          const starter = await createStarterZip(parsed.appInfo);
          fs.writeFileSync(ACTIVE_ZIP_PATH, starter.buffer);
          parsed.currentPackage = {
            filename: sanitizeFilename(`${parsed.appInfo.appName}_Setup_v${parsed.appInfo.version}.zip`),
            softwareName: parsed.currentPackage?.softwareName || 'Chiffrage elec',
            sizeBytes: starter.buffer.byteLength,
            sha256: starter.sha256,
            uploadedAt: new Date().toISOString(),
            contentsPreview: starter.entries,
            downloadCount: parsed.currentPackage?.downloadCount || 0,
            isDefaultSample: true,
            isRemoved: false,
          };
          needsSave = true;
        } else if (activeCheck.buffer && activeCheck.entries) {
          const actualSha = sha256Hex(activeCheck.buffer);
          if (parsed.currentPackage.sha256 !== actualSha || parsed.currentPackage.sizeBytes !== activeCheck.buffer.byteLength) {
            const fallbackLabel = parsed.currentPackage?.softwareName || parsed.appInfo.appName;
            parsed.currentPackage = {
              filename:
                parsed.currentPackage?.isDefaultSample || !parsed.currentPackage?.filename
                  ? sanitizeFilename(`${fallbackLabel}_Setup_v${parsed.appInfo.version}.zip`)
                  : sanitizeFilename(parsed.currentPackage.filename),
              softwareName: parsed.currentPackage?.softwareName || 'Chiffrage elec',
              sizeBytes: activeCheck.buffer.byteLength,
              sha256: actualSha,
              uploadedAt: new Date().toISOString(),
              contentsPreview: activeCheck.entries,
              downloadCount: parsed.currentPackage?.downloadCount || 0,
              isDefaultSample: false,
              isRemoved: false,
            };
            needsSave = true;
          }
        }
      }
      if (needsSave) {
        atomicWriteJson(DB_PATH, parsed);
      }
      dbCache = parsed;
      return parsed;
    } catch {
      // Fall through to recreate default db
    }
  }

  const appInfo = defaultAppInfo();
  const starter = await createStarterZip(appInfo);
  fs.writeFileSync(ACTIVE_ZIP_PATH, starter.buffer);

  const initialDb: DatabaseSchema = {
    appInfo,
    currentPackage: {
      filename: 'MonApplication_Setup_v1.0.0.zip',
      softwareName: 'Chiffrage elec',
      sizeBytes: starter.buffer.byteLength,
      sha256: starter.sha256,
      uploadedAt: new Date().toISOString(),
      contentsPreview: starter.entries,
      downloadCount: 0,
      isDefaultSample: true,
    },
    requests: [],
  };
  atomicWriteJson(DB_PATH, initialDb);
  dbCache = initialDb;
  return initialDb;
}

function getDb(): DatabaseSchema {
  if (!dbCache) {
    throw new Error('Database not initialized');
  }
  return dbCache;
}

function saveDb(db: DatabaseSchema): void {
  dbCache = db;
  atomicWriteJson(DB_PATH, db);
}

function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

function createSmtpTransporter() {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || '465');
  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.slice(0, 2);
  return `${visible}***@${domain}`;
}

function resolveBaseUrl(req: Request): string {
  const envUrl = process.env.APP_URL;
  if (envUrl && envUrl !== 'MY_APP_URL' && envUrl.startsWith('http')) {
    return envUrl.replace(/\/+$/, '');
  }
  const forwardedProto = req.headers['x-forwarded-proto'];
  const proto =
    typeof forwardedProto === 'string'
      ? forwardedProto.split(',')[0].trim()
      : req.protocol || 'http';
  const forwardedHost = req.headers['x-forwarded-host'];
  const host =
    typeof forwardedHost === 'string'
      ? forwardedHost.split(',')[0].trim()
      : req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

async function sendOwnerNotificationEmail(params: {
  ownerEmail: string;
  appName: string;
  version: string;
  packageFilename: string;
  requesterName: string;
  requesterEmail: string;
  organization: string;
  reason: string;
  approveUrl: string;
  rejectUrl: string;
  adminUrl: string;
}): Promise<{sent: boolean; error: string | null}> {
  if (!isSmtpConfigured()) {
    return {sent: false, error: 'SMTP non configuré sur le serveur.'};
  }
  try {
    const transporter = createSmtpTransporter();
    const subject = `[Demande de téléchargement] ${params.requesterName} — ${params.appName} v${params.version}`;
    const textBody = [
      `Nouvelle demande de téléchargement pour ${params.appName} (v${params.version})`,
      '',
      `Demandeur : ${params.requesterName}`,
      `Email : ${params.requesterEmail}`,
      params.organization ? `Organisation : ${params.organization}` : '',
      params.reason ? `Message : ${params.reason}` : '',
      `Fichier demandé : ${params.packageFilename}`,
      '',
      `Pour ACCEPTER le téléchargement : ${params.approveUrl}`,
      `Pour REFUSER : ${params.rejectUrl}`,
      `Console Propriétaire : ${params.adminUrl}`,
    ]
      .filter(Boolean)
      .join('\n');

    const htmlBody = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #0f172a; background: #f8fafc;">
        <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px;">
          <p style="margin: 0 0 8px; font-size: 13px; color: #1d4ed8; font-weight: 600;">Demande d'accès au fichier d'installation</p>
          <h2 style="margin: 0 0 16px; font-size: 20px; color: #0f172a;">${escapeHtml(params.appName)} (${escapeHtml(params.version)})</h2>
          <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #475569;">
            Un visiteur souhaite télécharger l'archive WinZip <strong>${escapeHtml(params.packageFilename)}</strong> depuis votre site.
          </p>
          <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 14px;">
            <tr>
              <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; color: #64748b; width: 130px;">Nom</td>
              <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; font-weight: 600;">${escapeHtml(params.requesterName)}</td>
            </tr>
            <tr>
              <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; color: #64748b;">E-mail</td>
              <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; font-weight: 600;">${escapeHtml(params.requesterEmail)}</td>
            </tr>
            ${
              params.organization
                ? `<tr>
                    <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; color: #64748b;">Société</td>
                    <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9;">${escapeHtml(params.organization)}</td>
                  </tr>`
                : ''
            }
            ${
              params.reason
                ? `<tr>
                    <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; color: #64748b;">Message</td>
                    <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9;">${escapeHtml(params.reason)}</td>
                  </tr>`
                : ''
            }
          </table>
          <div style="display: flex; gap: 12px; flex-wrap: wrap;">
            <a href="${escapeHtml(params.approveUrl)}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 20px; border-radius: 8px; margin-right: 10px;">
              Accepter le téléchargement
            </a>
            <a href="${escapeHtml(params.rejectUrl)}" style="display: inline-block; background: #f1f5f9; color: #334155; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 20px; border-radius: 8px;">
              Refuser
            </a>
          </div>
          <p style="margin: 24px 0 0; font-size: 12px; color: #94a3b8;">
            Vous pouvez aussi gérer toutes les demandes depuis votre <a href="${escapeHtml(params.adminUrl)}" style="color: #1d4ed8;">Espace Propriétaire</a>.
          </p>
        </div>
      </div>
    `;

    await transporter.sendMail({
      from: `"${params.appName} Portail" <${process.env.SMTP_USER}>`,
      to: params.ownerEmail,
      replyTo: params.requesterEmail,
      subject,
      text: textBody,
      html: htmlBody,
    });
    return {sent: true, error: null};
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erreur SMTP inconnue';
    return {sent: false, error: message};
  }
}

async function sendRequesterApprovalEmail(params: {
  requesterEmail: string;
  requesterName: string;
  appName: string;
  version: string;
  packageFilename: string;
  downloadUrl: string;
}): Promise<boolean> {
  if (!isSmtpConfigured()) return false;
  try {
    const transporter = createSmtpTransporter();
    const subject = `Accès accepté — Téléchargez ${params.appName} (${params.version})`;
    const textBody = [
      `Bonjour ${params.requesterName},`,
      '',
      `Votre demande de téléchargement pour ${params.appName} (v${params.version}) a été acceptée.`,
      '',
      `Téléchargez votre archive WinZip (${params.packageFilename}) ici :`,
      params.downloadUrl,
      '',
    ].join('\n');

    const htmlBody = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #0f172a; background: #f8fafc;">
        <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px;">
          <p style="margin: 0 0 8px; font-size: 13px; color: #15803d; font-weight: 600;">Demande acceptée</p>
          <h2 style="margin: 0 0 16px; font-size: 20px;">Téléchargement autorisé : ${escapeHtml(params.appName)}</h2>
          <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #475569;">
            Bonjour ${escapeHtml(params.requesterName)},<br/>
            Le propriétaire a accepté votre demande. Vous pouvez maintenant télécharger l'archive WinZip d'installation <strong>${escapeHtml(params.packageFilename)}</strong>.
          </p>
          <a href="${escapeHtml(params.downloadUrl)}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 22px; border-radius: 8px;">
            Télécharger ${escapeHtml(params.packageFilename)}
          </a>
        </div>
      </div>
    `;

    await transporter.sendMail({
      from: `"${params.appName} Portail" <${process.env.SMTP_USER}>`,
      to: params.requesterEmail,
      subject,
      text: textBody,
      html: htmlBody,
    });
    return true;
  } catch {
    return false;
  }
}

function toAdminRequestItem(r: StoredRequest): AdminRequestItem {
  return {
    id: r.id,
    requesterName: r.requesterName,
    requesterEmail: r.requesterEmail,
    organization: r.organization,
    reason: r.reason,
    status: r.status,
    createdAt: r.createdAt,
    decidedAt: r.decidedAt,
    downloadCount: r.downloadCount,
    emailNotificationSent: r.emailNotificationSent,
    emailNotificationError: r.emailNotificationError,
    approvalEmailSent: r.approvalEmailSent,
  };
}

const adminEventClients = new Set<Response>();
const requesterEventClients = new Map<string, Set<Response>>();

function broadcastAdminEvent(eventName: string, payload: unknown): void {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of adminEventClients) {
    try {
      client.write(data);
    } catch {
      adminEventClients.delete(client);
    }
  }
}

function broadcastRequesterEvent(requestId: string, eventName: string, payload: unknown): void {
  const clients = requesterEventClients.get(requestId);
  if (!clients || clients.size === 0) return;
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    try {
      client.write(data);
    } catch {
      clients.delete(client);
    }
  }
}

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 150 * 1024 * 1024,
    files: 100,
  },
});

async function startServer() {
  await initDatabase();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({limit: '2mb'}));

  // Public portal info
  app.get('/api/public/info', (_req: Request, res: Response) => {
    const db = getDb();
    res.json({
      appInfo: db.appInfo,
      currentPackage: db.currentPackage,
      smtpConfigured: isSmtpConfigured(),
    });
  });

  // Create download request + email owner
  app.post('/api/requests', async (req: Request, res: Response) => {
    const body = req.body as Partial<{
      requesterName: string;
      requesterEmail: string;
      organization: string;
      reason: string;
    }>;

    const requesterName = typeof body.requesterName === 'string' ? body.requesterName.trim() : '';
    const requesterEmail =
      typeof body.requesterEmail === 'string' ? body.requesterEmail.trim().toLowerCase() : '';
    const organization = typeof body.organization === 'string' ? body.organization.trim() : '';
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

    if (requesterName.length < 2 || requesterName.length > 100) {
      res.status(400).json({error: 'Veuillez indiquer votre nom complet (2 à 100 caractères).'});
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requesterEmail) || requesterEmail.length > 160) {
      res.status(400).json({error: 'Veuillez saisir une adresse e-mail valide.'});
      return;
    }
    if (organization.length > 120 || reason.length > 500) {
      res.status(400).json({error: 'Les champs texte dépassent la taille autorisée.'});
      return;
    }

    const db = getDb();
    if (db.currentPackage.isRemoved || !fs.existsSync(ACTIVE_ZIP_PATH)) {
      res.status(409).json({
        error: 'Aucune archive WinZip n’est actuellement disponible au téléchargement.',
      });
      return;
    }
    const requestId = `req_${crypto.randomBytes(8).toString('hex')}`;
    const approvalToken = crypto.randomBytes(24).toString('hex');
    const requesterSecret = crypto.randomBytes(24).toString('hex');

    const baseUrl = resolveBaseUrl(req);
    const approveUrl = `${baseUrl}/?action=approve&requestId=${encodeURIComponent(requestId)}&token=${encodeURIComponent(approvalToken)}`;
    const rejectUrl = `${baseUrl}/?action=reject&requestId=${encodeURIComponent(requestId)}&token=${encodeURIComponent(approvalToken)}`;
    const adminUrl = `${baseUrl}/?view=admin`;

    const mailResult = await sendOwnerNotificationEmail({
      ownerEmail: db.appInfo.ownerEmail,
      appName: db.currentPackage.softwareName
        ? `${db.currentPackage.softwareName} (${db.appInfo.appName})`
        : db.appInfo.appName,
      version: db.appInfo.version,
      packageFilename: db.currentPackage.filename,
      requesterName,
      requesterEmail,
      organization,
      reason,
      approveUrl,
      rejectUrl,
      adminUrl,
    });

    const newRequest: StoredRequest = {
      id: requestId,
      requesterName,
      requesterEmail,
      organization,
      reason,
      status: 'pending',
      createdAt: new Date().toISOString(),
      decidedAt: null,
      downloadCount: 0,
      emailNotificationSent: mailResult.sent,
      emailNotificationError: mailResult.error,
      approvalEmailSent: false,
      approvalTokenHash: sha256Hex(approvalToken),
      requesterSecretHash: sha256Hex(requesterSecret),
      downloadToken: null,
    };

    db.requests.unshift(newRequest);
    if (db.requests.length > 500) {
      db.requests = db.requests.slice(0, 500);
    }
    saveDb(db);
    broadcastAdminEvent('request:created', {
      request: toAdminRequestItem(newRequest),
    });

    res.status(201).json({
      requestId,
      requesterSecret,
      status: newRequest.status,
      emailNotificationSent: mailResult.sent,
      emailNotificationError: mailResult.error,
      ownerEmailMasked: maskEmail(db.appInfo.ownerEmail),
    });
  });

  // Poll requester status
  app.get('/api/requests/:requestId/status', (req: Request, res: Response) => {
    const requestId = String(req.params.requestId || '');
    const secret = typeof req.query.secret === 'string' ? req.query.secret : '';
    if (!/^[a-zA-Z0-9_-]+$/.test(requestId) || !secret) {
      res.status(400).json({error: 'Paramètres de suivi invalides.'});
      return;
    }

    const db = getDb();
    const record = db.requests.find((r) => r.id === requestId);
    if (!record || !safeEqualStrings(sha256Hex(secret), record.requesterSecretHash)) {
      res.status(404).json({error: 'Demande introuvable ou accès non autorisé.'});
      return;
    }

    const downloadUrl =
      record.status === 'approved' && record.downloadToken
        ? `/api/package/download/${encodeURIComponent(record.id)}?token=${encodeURIComponent(record.downloadToken)}`
        : null;

    res.json({
      id: record.id,
      requesterName: record.requesterName,
      requesterEmail: record.requesterEmail,
      status: record.status,
      createdAt: record.createdAt,
      decidedAt: record.decidedAt,
      downloadUrl,
      packageFilename: db.currentPackage.filename,
    });
  });

  // Real-time SSE stream for requester waiting for approval/rejection
  app.get('/api/requests/:requestId/events', (req: Request, res: Response) => {
    const requestId = String(req.params.requestId || '');
    const secret = typeof req.query.secret === 'string' ? req.query.secret : '';
    if (!/^[a-zA-Z0-9_-]+$/.test(requestId) || !secret) {
      res.status(400).json({error: 'Paramètres de suivi invalides.'});
      return;
    }

    const db = getDb();
    const record = db.requests.find((r) => r.id === requestId);
    if (!record || !safeEqualStrings(sha256Hex(secret), record.requesterSecretHash)) {
      res.status(404).json({error: 'Demande introuvable ou accès non autorisé.'});
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const downloadUrl =
      record.status === 'approved' && record.downloadToken
        ? `/api/package/download/${encodeURIComponent(record.id)}?token=${encodeURIComponent(record.downloadToken)}`
        : null;

    res.write(
      `event: status:updated\ndata: ${JSON.stringify({
        id: record.id,
        requesterName: record.requesterName,
        requesterEmail: record.requesterEmail,
        status: record.status,
        createdAt: record.createdAt,
        decidedAt: record.decidedAt,
        downloadUrl,
        packageFilename: db.currentPackage.filename,
      })}\n\n`,
    );

    let set = requesterEventClients.get(requestId);
    if (!set) {
      set = new Set();
      requesterEventClients.set(requestId, set);
    }
    set.add(res);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
        set?.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      const clients = requesterEventClients.get(requestId);
      if (clients) {
        clients.delete(res);
        if (clients.size === 0) {
          requesterEventClients.delete(requestId);
        }
      }
    });
  });

  // Read-only preview for email approval link (safe against email scanner pre-fetchers)
  app.get('/api/requests/preview-token', (req: Request, res: Response) => {
    const requestId = typeof req.query.requestId === 'string' ? req.query.requestId : '';
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    if (!/^[a-zA-Z0-9_-]+$/.test(requestId) || !token) {
      res.status(400).json({error: 'Lien de validation invalide.'});
      return;
    }

    const db = getDb();
    const record = db.requests.find((r) => r.id === requestId);
    if (!record || !safeEqualStrings(sha256Hex(token), record.approvalTokenHash)) {
      res.status(404).json({error: 'Jeton de validation invalide ou expiré.'});
      return;
    }

    res.json({
      id: record.id,
      requesterName: record.requesterName,
      requesterEmail: record.requesterEmail,
      organization: record.organization,
      reason: record.reason,
      status: record.status,
      createdAt: record.createdAt,
      decidedAt: record.decidedAt,
      appName: db.appInfo.appName,
      packageFilename: db.currentPackage.filename,
    });
  });

  // Execute email link approval/rejection
  app.post('/api/requests/decide-by-token', async (req: Request, res: Response) => {
    const body = req.body as Partial<{
      requestId: string;
      token: string;
      decision: 'approved' | 'rejected';
    }>;

    const requestId = typeof body.requestId === 'string' ? body.requestId : '';
    const token = typeof body.token === 'string' ? body.token : '';
    const decision = body.decision;

    if (
      !/^[a-zA-Z0-9_-]+$/.test(requestId) ||
      !token ||
      (decision !== 'approved' && decision !== 'rejected')
    ) {
      res.status(400).json({error: 'Requête de validation invalide.'});
      return;
    }

    const db = getDb();
    const record = db.requests.find((r) => r.id === requestId);
    if (!record || !safeEqualStrings(sha256Hex(token), record.approvalTokenHash)) {
      res.status(404).json({error: 'Jeton de validation invalide ou expiré.'});
      return;
    }

    record.status = decision;
    record.decidedAt = new Date().toISOString();
    if (decision === 'approved') {
      if (!record.downloadToken) {
        record.downloadToken = crypto.randomBytes(24).toString('hex');
      }
      const baseUrl = resolveBaseUrl(req);
      const fullDownloadUrl = `${baseUrl}/api/package/download/${encodeURIComponent(record.id)}?token=${encodeURIComponent(record.downloadToken)}`;
      const sent = await sendRequesterApprovalEmail({
        requesterEmail: record.requesterEmail,
        requesterName: record.requesterName,
        appName: db.appInfo.appName,
        version: db.appInfo.version,
        packageFilename: db.currentPackage.filename,
        downloadUrl: fullDownloadUrl,
      });
      if (sent) record.approvalEmailSent = true;
    } else {
      record.downloadToken = null;
    }

    saveDb(db);
    broadcastAdminEvent('request:updated', {
      request: toAdminRequestItem(record),
    });
    const requesterDownloadUrl =
      record.status === 'approved' && record.downloadToken
        ? `/api/package/download/${encodeURIComponent(record.id)}?token=${encodeURIComponent(record.downloadToken)}`
        : null;
    broadcastRequesterEvent(record.id, 'status:updated', {
      id: record.id,
      requesterName: record.requesterName,
      requesterEmail: record.requesterEmail,
      status: record.status,
      createdAt: record.createdAt,
      decidedAt: record.decidedAt,
      downloadUrl: requesterDownloadUrl,
      packageFilename: db.currentPackage.filename,
    });
    res.json({
      id: record.id,
      status: record.status,
      decidedAt: record.decidedAt,
      approvalEmailSent: record.approvalEmailSent,
    });
  });

  // Gated WinZip .zip file download
  app.get('/api/package/download/:requestId', (req: Request, res: Response) => {
    const requestId = String(req.params.requestId || '');
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    if (!/^[a-zA-Z0-9_-]+$/.test(requestId) || !token) {
      res.status(403).send('Accès refusé : jeton de téléchargement manquant.');
      return;
    }

    const db = getDb();
    const record = db.requests.find((r) => r.id === requestId);
    if (
      !record ||
      record.status !== 'approved' ||
      !record.downloadToken ||
      !safeEqualStrings(token, record.downloadToken)
    ) {
      res
        .status(403)
        .send('Téléchargement non autorisé. Cette demande doit être acceptée par le propriétaire.');
      return;
    }

    const zipCheck = readZipHeaderOk(ACTIVE_ZIP_PATH);
    if (!zipCheck.ok) {
      res.status(404).send('Archive d’installation introuvable ou endommagée sur le serveur.');
      return;
    }

    record.downloadCount += 1;
    db.currentPackage.downloadCount += 1;
    saveDb(db);

    const safeName = sanitizeFilename(db.currentPackage.filename);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', String(zipCheck.size));
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(ACTIVE_ZIP_PATH).pipe(res);
  });

  // Admin auth status
  app.get('/api/auth/status', (req: Request, res: Response) => {
    const db = getDb();
    const token = extractBearerToken(req);
    res.json({
      configured: isAdminConfigured(),
      authenticated: verifyAdminToken(token),
      ownerEmail: db.appInfo.ownerEmail,
      smtpConfigured: isSmtpConfigured(),
    });
  });

  // First-time admin password setup
  app.post('/api/auth/setup', (req: Request, res: Response) => {
    if (isAdminConfigured()) {
      res.status(409).json({error: 'Le mot de passe propriétaire est déjà configuré.'});
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({error: 'Le mot de passe doit contenir entre 6 et 128 caractères.'});
      return;
    }
    const cfg = loadAdminConfig();
    cfg.passwordHash = hashPassword(password);
    saveAdminConfig(cfg);
    res.json({token: signAdminToken()});
  });

  // Admin login
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({error: 'Veuillez saisir votre mot de passe.'});
      return;
    }

    const envPass = process.env.ADMIN_PASSWORD?.trim();
    if (envPass) {
      if (!safeEqualStrings(password, envPass)) {
        res.status(401).json({error: 'Mot de passe incorrect.'});
        return;
      }
      res.json({token: signAdminToken()});
      return;
    }

    const cfg = loadAdminConfig();
    if (!cfg.passwordHash || !verifyPasswordHash(password, cfg.passwordHash)) {
      res.status(401).json({error: 'Mot de passe incorrect.'});
      return;
    }
    res.json({token: signAdminToken()});
  });

  // Admin: real-time SSE stream for new download requests & status updates
  app.get('/api/admin/events', (req: Request, res: Response) => {
    const token =
      extractBearerToken(req) || (typeof req.query.token === 'string' ? req.query.token : undefined);
    if (!verifyAdminToken(token)) {
      res.status(401).json({error: 'Authentification administrateur requise.'});
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const db = getDb();
    const pendingCount = db.requests.filter((r) => r.status === 'pending').length;
    res.write(`event: connected\ndata: ${JSON.stringify({pendingCount})}\n\n`);

    adminEventClients.add(res);
    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
        adminEventClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      adminEventClients.delete(res);
    });
  });

  // Admin: list requests
  app.get('/api/admin/requests', requireAdmin, (_req: Request, res: Response) => {
    const db = getDb();
    res.json({
      requests: db.requests.map(toAdminRequestItem),
    });
  });

  // Admin: approve or reject request
  app.post('/api/admin/requests/:id/decide', requireAdmin, async (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const decision = req.body?.decision as RequestStatus | undefined;
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || (decision !== 'approved' && decision !== 'rejected')) {
      res.status(400).json({error: 'Décision invalide.'});
      return;
    }

    const db = getDb();
    const record = db.requests.find((r) => r.id === id);
    if (!record) {
      res.status(404).json({error: 'Demande introuvable.'});
      return;
    }

    record.status = decision;
    record.decidedAt = new Date().toISOString();
    let downloadUrl: string | null = null;

    if (decision === 'approved') {
      if (!record.downloadToken) {
        record.downloadToken = crypto.randomBytes(24).toString('hex');
      }
      const baseUrl = resolveBaseUrl(req);
      downloadUrl = `${baseUrl}/api/package/download/${encodeURIComponent(record.id)}?token=${encodeURIComponent(record.downloadToken)}`;
      const sent = await sendRequesterApprovalEmail({
        requesterEmail: record.requesterEmail,
        requesterName: record.requesterName,
        appName: db.appInfo.appName,
        version: db.appInfo.version,
        packageFilename: db.currentPackage.filename,
        downloadUrl,
      });
      if (sent) record.approvalEmailSent = true;
    } else {
      record.downloadToken = null;
    }

    saveDb(db);
    broadcastAdminEvent('request:updated', {
      request: toAdminRequestItem(record),
    });
    const requesterDownloadUrl =
      record.status === 'approved' && record.downloadToken
        ? `/api/package/download/${encodeURIComponent(record.id)}?token=${encodeURIComponent(record.downloadToken)}`
        : null;
    broadcastRequesterEvent(record.id, 'status:updated', {
      id: record.id,
      requesterName: record.requesterName,
      requesterEmail: record.requesterEmail,
      status: record.status,
      createdAt: record.createdAt,
      decidedAt: record.decidedAt,
      downloadUrl: requesterDownloadUrl,
      packageFilename: db.currentPackage.filename,
    });
    res.json({
      request: toAdminRequestItem(record),
      downloadUrl,
    });
  });

  // Admin: delete request
  app.delete('/api/admin/requests/:id', requireAdmin, (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const db = getDb();
    const before = db.requests.length;
    db.requests = db.requests.filter((r) => r.id !== id);
    if (db.requests.length === before) {
      res.status(404).json({error: 'Demande introuvable.'});
      return;
    }
    saveDb(db);
    broadcastAdminEvent('request:deleted', {id});
    broadcastRequesterEvent(id, 'status:deleted', {id});
    res.json({ok: true});
  });

  // Admin: update app showcase metadata
  app.put('/api/admin/app-info', requireAdmin, (req: Request, res: Response) => {
    const body = req.body as Partial<AppInfo> & {softwareName?: string};
    const db = getDb();

    const appName =
      typeof body.appName === 'string' && body.appName.trim().length >= 2
        ? body.appName.trim().slice(0, 80)
        : db.appInfo.appName;
    const tagline =
      typeof body.tagline === 'string' && body.tagline.trim().length >= 2
        ? body.tagline.trim().slice(0, 180)
        : db.appInfo.tagline;
    const description =
      typeof body.description === 'string' && body.description.trim().length >= 2
        ? body.description.trim().slice(0, 1000)
        : db.appInfo.description;
    const version =
      typeof body.version === 'string' && body.version.trim().length >= 1
        ? body.version.trim().slice(0, 32)
        : db.appInfo.version;
    const platform =
      typeof body.platform === 'string' && body.platform.trim().length >= 2
        ? body.platform.trim().slice(0, 80)
        : db.appInfo.platform;
    const ownerEmail =
      typeof body.ownerEmail === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.ownerEmail.trim())
        ? body.ownerEmail.trim().toLowerCase().slice(0, 160)
        : db.appInfo.ownerEmail;
    const ownerName =
      typeof body.ownerName === 'string'
        ? body.ownerName.trim().slice(0, 80)
        : (db.appInfo.ownerName ?? 'Elouad Mohammed');
    const ownerTitle =
      typeof body.ownerTitle === 'string'
        ? body.ownerTitle.trim().slice(0, 100)
        : (db.appInfo.ownerTitle ?? 'Software & Web Developer');
    if (typeof body.softwareName === 'string' && !db.currentPackage.isRemoved) {
      const cleaned = body.softwareName.trim().slice(0, 80);
      if (cleaned) {
        db.currentPackage.softwareName = cleaned;
      }
    }

    const releaseNotes = Array.isArray(body.releaseNotes)
      ? body.releaseNotes
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim().slice(0, 200))
          .slice(0, 10)
      : db.appInfo.releaseNotes;

    const features: AppFeature[] = Array.isArray(body.features)
      ? body.features
          .filter(
            (f): f is AppFeature =>
              Boolean(f) &&
              typeof f.title === 'string' &&
              typeof f.description === 'string' &&
              f.title.trim().length > 0,
          )
          .map((f) => ({
            title: f.title.trim().slice(0, 90),
            description: f.description.trim().slice(0, 280),
          }))
          .slice(0, 6)
      : db.appInfo.features;

    db.appInfo = {
      appName,
      tagline,
      description,
      version,
      platform,
      ownerName,
      ownerTitle,
      ownerEmail,
      releaseNotes,
      features,
    };
    saveDb(db);
    res.json({appInfo: db.appInfo, currentPackage: db.currentPackage});
  });

  // Admin: chunked .zip upload (bypasses 32MB reverse-proxy body limits)
  app.post('/api/admin/package/chunk-init', requireAdmin, (req: Request, res: Response) => {
    ensureDirectories();
    const totalSize = Number(req.body?.totalSize || 0);
    const totalChunks = Number(req.body?.totalChunks || 0);
    if (
      !Number.isFinite(totalSize) ||
      totalSize <= 0 ||
      totalSize > 250 * 1024 * 1024 ||
      !Number.isInteger(totalChunks) ||
      totalChunks < 1 ||
      totalChunks > 200
    ) {
      res.status(400).json({error: 'Taille de fichier invalide (maximum 250 Mo).'});
      return;
    }

    const uploadId = `up_${crypto.randomBytes(12).toString('hex')}`;
    const dir = path.resolve(TMP_UPLOADS_DIR, uploadId);
    fs.mkdirSync(dir, {recursive: true});
    res.json({uploadId});
  });

  app.post(
    '/api/admin/package/chunk-part',
    requireAdmin,
    express.raw({type: 'application/octet-stream', limit: '8mb'}),
    (req: Request, res: Response) => {
      const uploadId = typeof req.query.uploadId === 'string' ? req.query.uploadId : '';
      const chunkIndex = Number(req.query.chunkIndex);
      if (
        !/^up_[a-f0-9]+$/.test(uploadId) ||
        !Number.isInteger(chunkIndex) ||
        chunkIndex < 0 ||
        chunkIndex >= 200
      ) {
        res.status(400).json({error: 'Paramètres de bloc invalides.'});
        return;
      }

      const dir = path.resolve(TMP_UPLOADS_DIR, uploadId);
      if (!fs.existsSync(dir)) {
        res.status(404).json({error: 'Session d’envoi expirée ou introuvable.'});
        return;
      }

      const chunkBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (chunkBuf.length === 0) {
        res.status(400).json({error: 'Bloc de données vide.'});
        return;
      }

      fs.writeFileSync(path.resolve(dir, `${chunkIndex}.part`), chunkBuf);
      res.json({ok: true, chunkIndex});
    },
  );

  app.post('/api/admin/package/chunk-complete', requireAdmin, async (req: Request, res: Response) => {
    const uploadId = typeof req.body?.uploadId === 'string' ? req.body.uploadId : '';
    const totalChunks = Number(req.body?.totalChunks || 0);
    const rawFilename = typeof req.body?.filename === 'string' ? req.body.filename : '';
    const optionalVersion =
      typeof req.body?.version === 'string' ? req.body.version.trim().slice(0, 32) : '';
    const optionalSoftwareName =
      typeof req.body?.softwareName === 'string' ? req.body.softwareName.trim().slice(0, 80) : '';

    if (
      !/^up_[a-f0-9]+$/.test(uploadId) ||
      !Number.isInteger(totalChunks) ||
      totalChunks < 1 ||
      totalChunks > 200
    ) {
      res.status(400).json({error: 'Paramètres de finalisation invalides.'});
      return;
    }

    const dir = path.resolve(TMP_UPLOADS_DIR, uploadId);
    if (!fs.existsSync(dir)) {
      res.status(404).json({error: 'Session d’envoi introuvable.'});
      return;
    }

    const assembledTmp = path.resolve(TMP_UPLOADS_DIR, `${uploadId}.zip.tmp`);
    try {
      const writeFd = fs.openSync(assembledTmp, 'w');
      try {
        for (let i = 0; i < totalChunks; i += 1) {
          const partPath = path.resolve(dir, `${i}.part`);
          if (!fs.existsSync(partPath)) {
            res.status(400).json({error: `Bloc manquant (${i + 1}/${totalChunks}).`});
            return;
          }
          const partBuf = fs.readFileSync(partPath);
          fs.writeSync(writeFd, partBuf);
        }
      } finally {
        fs.closeSync(writeFd);
      }

      const fileBuffer = fs.readFileSync(assembledTmp);
      if (!isZipMagicBytes(fileBuffer)) {
        res
          .status(400)
          .json({error: 'Le fichier envoyé n’est pas une archive .zip WinZip valide.'});
        return;
      }

      let entries: PackageEntry[] = [];
      try {
        entries = await inspectZipBuffer(fileBuffer);
      } catch {
        res.status(400).json({error: 'Impossible de lire le contenu de cette archive .zip.'});
        return;
      }

      const db = getDb();
      const safeName = sanitizeFilename(rawFilename, `${db.appInfo.appName}_Setup.zip`);
      fs.renameSync(assembledTmp, ACTIVE_ZIP_PATH);

      if (optionalVersion) {
        db.appInfo.version = optionalVersion;
      }

      const derivedSoftwareName =
        optionalSoftwareName ||
        db.currentPackage.softwareName ||
        safeName.replace(/\.zip$/i, '').replace(/[_-]+/g, ' ').trim() ||
        db.appInfo.appName;

      db.currentPackage = {
        filename: safeName,
        softwareName: derivedSoftwareName,
        sizeBytes: fileBuffer.byteLength,
        sha256: sha256Hex(fileBuffer),
        uploadedAt: new Date().toISOString(),
        contentsPreview: entries,
        downloadCount: db.currentPackage.downloadCount,
        isDefaultSample: false,
        isRemoved: false,
      };
      saveDb(db);

      res.json({currentPackage: db.currentPackage, appInfo: db.appInfo});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erreur lors de l’assemblage du ZIP.';
      res.status(500).json({error: message});
    } finally {
      fs.rmSync(dir, {recursive: true, force: true});
      fs.rmSync(assembledTmp, {force: true});
    }
  });

  // Admin: upload existing WinZip .zip setup file (single-request fallback)
  app.post(
    '/api/admin/package/upload',
    requireAdmin,
    uploadMemory.single('packageFile'),
    async (req: Request, res: Response) => {
      try {
        const file = req.file;
        if (!file) {
          res.status(400).json({error: 'Aucun fichier .zip reçu.'});
          return;
        }
        if (!isZipMagicBytes(file.buffer)) {
          res.status(400).json({error: 'Le fichier envoyé n’est pas une archive .zip WinZip valide.'});
          return;
        }

        let entries: PackageEntry[];
        try {
          entries = await inspectZipBuffer(file.buffer);
        } catch {
          res.status(400).json({error: 'Impossible de lire le contenu de cette archive .zip.'});
          return;
        }

        const db = getDb();
        const safeName = sanitizeFilename(file.originalname, `${db.appInfo.appName}_Setup.zip`);
        const rawSoftwareName =
          typeof req.body?.softwareName === 'string' ? req.body.softwareName.trim().slice(0, 80) : '';
        fs.writeFileSync(ACTIVE_ZIP_PATH, file.buffer);

        db.currentPackage = {
          filename: safeName,
          softwareName:
            rawSoftwareName ||
            db.currentPackage.softwareName ||
            safeName.replace(/\.zip$/i, '').replace(/[_-]+/g, ' ').trim(),
          sizeBytes: file.buffer.byteLength,
          sha256: sha256Hex(file.buffer),
          uploadedAt: new Date().toISOString(),
          contentsPreview: entries,
          downloadCount: db.currentPackage.downloadCount,
          isDefaultSample: false,
          isRemoved: false,
        };
        saveDb(db);

        res.json({currentPackage: db.currentPackage});
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Erreur lors de l’envoi du fichier.';
        res.status(500).json({error: message});
      }
    },
  );

  // Admin: build & export a new WinZip .zip setup from raw app files
  app.post(
    '/api/admin/package/build',
    requireAdmin,
    uploadMemory.array('files', 100),
    async (req: Request, res: Response) => {
      try {
        const files = req.files as Express.Multer.File[] | undefined;
        if (!files || files.length === 0) {
          res.status(400).json({error: 'Veuillez sélectionner au moins un fichier d’application.'});
          return;
        }

        const db = getDb();
        const rawName = typeof req.body?.packageName === 'string' ? req.body.packageName : '';
        const version =
          typeof req.body?.version === 'string' && req.body.version.trim()
            ? req.body.version.trim().slice(0, 32)
            : db.appInfo.version;
        const includeInstaller = req.body?.includeInstaller === 'true';
        const installNotes =
          typeof req.body?.installNotes === 'string' ? req.body.installNotes.trim().slice(0, 2000) : '';

        let relativePaths: string[] = [];
        if (typeof req.body?.relativePaths === 'string') {
          try {
            const parsed = JSON.parse(req.body.relativePaths) as unknown;
            if (Array.isArray(parsed)) {
              relativePaths = parsed.map((p) => (typeof p === 'string' ? p : ''));
            }
          } catch {
            relativePaths = [];
          }
        }

        const zip = new JSZip();
        for (let i = 0; i < files.length; i += 1) {
          const f = files[i];
          const rel = relativePaths[i] || f.originalname;
          const safeRel = sanitizeRelativeZipPath(rel);
          zip.file(safeRel, f.buffer);
        }

        if (installNotes) {
          zip.file('LisezMoi_Installation.txt', installNotes);
        } else {
          zip.file(
            'LisezMoi_Installation.txt',
            [
              `${db.appInfo.appName} — Version ${version}`,
              '=========================================',
              '1. Extrayez tout le contenu de cette archive WinZip (.zip) dans un dossier.',
              '2. Lancez le fichier exécutable principal ou Installer.bat.',
              `Support : ${db.appInfo.ownerEmail}`,
            ].join('\r\n'),
          );
        }

        if (includeInstaller) {
          const exeCandidate = files.find((f) => f.originalname.toLowerCase().endsWith('.exe'));
          const launchLine = exeCandidate
            ? `start "" "%~dp0${path.basename(exeCandidate.originalname)}"`
            : 'echo Consultez LisezMoi_Installation.txt pour demarrer l application.';
          const batContent = [
            '@echo off',
            `title Installation de ${db.appInfo.appName} (${version})`,
            'echo Installation et lancement en cours...',
            launchLine,
            '',
          ].join('\r\n');
          zip.file('Installer.bat', batContent);
        }

        const buffer = await zip.generateAsync({
          type: 'nodebuffer',
          compression: 'DEFLATE',
          compressionOptions: {level: 6},
        });

        const entries = await inspectZipBuffer(buffer);
        const safeZipName = sanitizeFilename(
          rawName || `${db.appInfo.appName}_Setup_v${version}.zip`,
        );

        fs.writeFileSync(ACTIVE_ZIP_PATH, buffer);
        const rawSoftwareName =
          typeof req.body?.softwareName === 'string' ? req.body.softwareName.trim().slice(0, 80) : '';
        db.appInfo.version = version;
        db.currentPackage = {
          filename: safeZipName,
          softwareName:
            rawSoftwareName ||
            db.currentPackage.softwareName ||
            safeZipName.replace(/\.zip$/i, '').replace(/[_-]+/g, ' ').trim(),
          sizeBytes: buffer.byteLength,
          sha256: sha256Hex(buffer),
          uploadedAt: new Date().toISOString(),
          contentsPreview: entries,
          downloadCount: db.currentPackage.downloadCount,
          isDefaultSample: false,
          isRemoved: false,
        };
        saveDb(db);

        res.json({currentPackage: db.currentPackage, appInfo: db.appInfo});
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Erreur lors de la création du ZIP.';
        res.status(500).json({error: message});
      }
    },
  );

  // Admin: direct download of active .zip for owner verification/export
  app.get('/api/admin/package/download', requireAdmin, (_req: Request, res: Response) => {
    const db = getDb();
    const zipCheck = readZipHeaderOk(ACTIVE_ZIP_PATH);
    if (db.currentPackage.isRemoved || !zipCheck.ok) {
      res.status(404).json({error: 'Aucune archive valide disponible.'});
      return;
    }
    const safeName = sanitizeFilename(db.currentPackage.filename);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', String(zipCheck.size));
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(ACTIVE_ZIP_PATH).pipe(res);
  });

  // Admin: delete current active .zip so the owner can replace it cleanly
  app.delete('/api/admin/package', requireAdmin, (_req: Request, res: Response) => {
    const db = getDb();
    fs.rmSync(ACTIVE_ZIP_PATH, {force: true});
    db.currentPackage = {
      filename: 'Aucune archive en ligne',
      softwareName: '',
      sizeBytes: 0,
      sha256: '',
      uploadedAt: new Date().toISOString(),
      contentsPreview: [],
      downloadCount: db.currentPackage.downloadCount,
      isDefaultSample: false,
      isRemoved: true,
    };
    saveDb(db);
    res.json({currentPackage: db.currentPackage});
  });

  // Ensure unknown /api/* routes always return JSON instead of falling through to SPA HTML
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({error: 'Point d’accès API introuvable.'});
  });

  // Multer & API error handler
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof multer.MulterError) {
      res.status(400).json({error: `Erreur d’envoi de fichier : ${err.message}`});
      return;
    }
    if (err instanceof Error) {
      res.status(500).json({error: err.message});
      return;
    }
    next();
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
