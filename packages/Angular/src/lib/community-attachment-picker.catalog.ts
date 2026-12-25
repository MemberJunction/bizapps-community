import { CompositeKey, type RunView, type UserInfo } from '@memberjunction/core';
import {
  AssertValidUUID,
  COMMUNITY_ATTACHMENT_MAX_FILE_BYTES,
  IsAllowedAttachmentMimeType,
  NormalizeAttachmentMimeType,
  SanitizePersistedAttachmentUrl,
  type CommunityAttachmentKind,
} from '@mj-biz-apps/community-core';
import { ResolveArtifactIconClass } from './community-attachment-gallery.ts';
import { InferAttachmentMimeType } from './community-attachment-picker.drafts.ts';
import type {
  AccessibleArtifactCatalogItem,
  ArtifactFiling,
  ArtifactVersionOption,
} from './community-attachment-picker.types.ts';

/**
 * Built-in demo catalog of accessible `MJ: Artifacts` used in offline demo mode (`!Metadata.Provider`).
 */
export const DEMO_ACCESSIBLE_ARTIFACTS: ReadonlyArray<AccessibleArtifactCatalogItem> = [
  {
    artifactId: 'aaaa0000-0000-4000-8000-000000000001',
    name: 'Multi-Region Rollover Latency Report',
    typeName: 'HTML',
    iconClass: ResolveArtifactIconClass('HTML', 'Document'),
    latestVersionId: 'aaaa0000-0000-4000-8000-000000000101',
    latestVersionNumber: 2,
    contentType: 'text/html',
    previewContent: '<div><strong>Zero-Downtime Cutover Telemetry</strong><p>p95 US-East 42ms · EU-West 51ms</p></div>',
    versions: [
      {
        versionId: 'aaaa0000-0000-4000-8000-000000000101',
        versionNumber: 2,
        name: 'v2 Regional Cutover',
        contentType: 'text/html',
        previewContent: '<div><strong>Zero-Downtime Cutover Telemetry</strong><p>p95 US-East 42ms · EU-West 51ms</p></div>',
      },
      {
        versionId: 'aaaa0000-0000-4000-8000-000000000100',
        versionNumber: 1,
        name: 'v1 Baseline',
        contentType: 'text/html',
        previewContent: '<div><strong>Baseline Latency</strong><p>p95 US-East 58ms</p></div>',
      },
    ],
  },
  {
    artifactId: 'aaaa0000-0000-4000-8000-000000000002',
    name: 'Dual-Dialect Schema Parity Pipeline Diagram',
    typeName: 'SVG',
    iconClass: ResolveArtifactIconClass('SVG', 'Presentation'),
    latestVersionId: 'aaaa0000-0000-4000-8000-000000000102',
    latestVersionNumber: 3,
    contentType: 'image/svg+xml',
    previewContent: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 60"><rect width="240" height="60" rx="8" fill="none" stroke="currentColor"/><text x="120" y="34" text-anchor="middle" font-size="12">Parity Gate</text></svg>',
    versions: [
      {
        versionId: 'aaaa0000-0000-4000-8000-000000000102',
        versionNumber: 3,
        name: 'v3 SQL Server + PostgreSQL Gate',
        contentType: 'image/svg+xml',
        previewContent: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 60"><rect width="240" height="60" rx="8" fill="none" stroke="currentColor"/><text x="120" y="34" text-anchor="middle" font-size="12">Parity Gate</text></svg>',
      },
    ],
  },
  {
    artifactId: 'aaaa0000-0000-4000-8000-000000000003',
    name: 'OpenTelemetry Webhook Retry Span Schema',
    typeName: 'JSON',
    iconClass: ResolveArtifactIconClass('JSON', 'Document'),
    latestVersionId: 'aaaa0000-0000-4000-8000-000000000103',
    latestVersionNumber: 1,
    contentType: 'application/json',
    previewContent: '{"schemaVersion":"1.0.0","spanName":"community.webhook.delivery"}',
    versions: [
      {
        versionId: 'aaaa0000-0000-4000-8000-000000000103',
        versionNumber: 1,
        name: 'v1 Span Schema',
        contentType: 'application/json',
        previewContent: '{"schemaVersion":"1.0.0","spanName":"community.webhook.delivery"}',
      },
    ],
  },
  {
    artifactId: 'aaaa0000-0000-4000-8000-000000000004',
    name: 'Verified Key Rotation Cutover Checklist',
    typeName: 'Markdown',
    iconClass: ResolveArtifactIconClass('Markdown', 'Document'),
    latestVersionId: 'aaaa0000-0000-4000-8000-000000000104',
    latestVersionNumber: 4,
    contentType: 'text/markdown',
    previewContent: '### Verified Cutover Sequence\n- Mint secondary key with `Active` lease\n- Revoke legacy key cleanly',
    versions: [
      {
        versionId: 'aaaa0000-0000-4000-8000-000000000104',
        versionNumber: 4,
        name: 'v4 Production Verified',
        contentType: 'text/markdown',
        previewContent: '### Verified Cutover Sequence\n- Mint secondary key with `Active` lease\n- Revoke legacy key cleanly',
      },
      {
        versionId: 'aaaa0000-0000-4000-8000-000000000109',
        versionNumber: 3,
        name: 'v3 Staging Draft',
        contentType: 'text/markdown',
        previewContent: '### Staging Checklist\n- Mint secondary key',
      },
    ],
  },
  {
    artifactId: 'aaaa0000-0000-4000-8000-000000000005',
    name: 'PKCE Partner Integration Readiness Guide',
    typeName: 'Markdown',
    iconClass: ResolveArtifactIconClass('Markdown', 'Document'),
    latestVersionId: 'aaaa0000-0000-4000-8000-000000000105',
    latestVersionNumber: 2,
    contentType: 'text/markdown',
    previewContent: '### OAuth2 PKCE Verification\n- Register exact redirect URIs per tenant\n- Enforce `S256`',
    versions: [
      {
        versionId: 'aaaa0000-0000-4000-8000-000000000105',
        versionNumber: 2,
        name: 'v2 Partner Standard',
        contentType: 'text/markdown',
        previewContent: '### OAuth2 PKCE Verification\n- Register exact redirect URIs per tenant\n- Enforce `S256`',
      },
    ],
  },
];

/** Resolve only filings visible to this caller. The server still validates each attachment. */
export async function LoadArtifactFilings(
  rv: Pick<RunView, 'RunView'>,
  user: UserInfo,
  entityId: string,
  artifactIds: ReadonlyArray<string>,
): Promise<ReadonlyMap<string, ArtifactFiling>> {
  const records = new Set(artifactIds.map((id) => `'ID|${AssertValidUUID(id, 'artifactId')}'`));
  if (!records.size) return new Map();
  const result = await rv.RunView<ArtifactFiling>(
    {
      EntityName: 'MJ_BizApps_Collaboration: Space Items',
      ExtraFilter: `EntityID = '${AssertValidUUID(entityId, 'entityId')}' AND RecordID IN (${[...records].join(',')})`,
      Fields: ['ID', 'SpaceID', 'Band', 'RecordID', 'ArtifactVersionID'],
      MaxRows: records.size,
      ResultType: 'simple',
      CacheLocal: false,
    },
    user,
  );
  if (!result.Success) throw new Error('Could not check document locations. Try again or insert a link.');
  return new Map(result.Results.map((row) => [row.RecordID.toLowerCase(), row]));
}

interface LiveArtifactCatalogRow {
  ID: string;
  Name: string;
  Type?: string | null;
  Visibility?: 'Always' | 'System Only' | null;
}

interface LiveArtifactVersionCatalogRow {
  ID: string;
  ArtifactID: string;
  VersionNumber: number;
  Name: string | null;
  Content: string | null;
  MimeType: string | null;
}

/**
 * Loads accessible `MJ: Artifacts` and their `MJ: Artifact Versions` for the live Artifact Picker.
 * Excludes `'System Only'` backing artifacts created for raw file attachments.
 */
export async function LoadAccessibleArtifactsCatalog(
  rv: Pick<RunView, 'RunView'>,
  user: UserInfo,
  entityId?: string,
): Promise<AccessibleArtifactCatalogItem[]> {
  const artRes = await rv.RunView<LiveArtifactCatalogRow>(
    {
      EntityName: 'MJ: Artifacts',
      Fields: ['ID', 'Name', 'Type', 'Visibility'],
      OrderBy: 'Name ASC',
      ResultType: 'simple',
      MaxRows: 100,
    },
    user,
  );
  if (!artRes?.Success) throw new Error('Could not load accessible artifacts.');
  if (!artRes.Results?.length) {
    return [];
  }

  const artifacts = artRes.Results.filter((a) => a.Visibility !== 'System Only');
  if (artifacts.length === 0) {
    return [];
  }
  const validIds: string[] = [];
  for (const row of artifacts) {
    try {
      validIds.push(`'${AssertValidUUID(row.ID, 'artifactId')}'`);
    } catch {
      // Skip malformed IDs.
    }
  }

  const versionsByArtifact = new Map<string, ArtifactVersionOption[]>();
  let filings: ReadonlyMap<string, ArtifactFiling> = new Map();
  if (validIds.length > 0) {
    const [verRes, visibleFilings] = await Promise.all([
      rv.RunView<LiveArtifactVersionCatalogRow>(
        {
          EntityName: 'MJ: Artifact Versions',
          ExtraFilter: `ArtifactID IN (${validIds.join(',')})`,
          Fields: ['ID', 'ArtifactID', 'VersionNumber', 'Name', 'Content', 'MimeType'],
          OrderBy: 'VersionNumber DESC',
          ResultType: 'simple',
          MaxRows: 250,
        },
        user,
      ),
      entityId ? LoadArtifactFilings(rv, user, entityId, artifacts.map((art) => art.ID)) : new Map<string, ArtifactFiling>(),
    ]);
    filings = visibleFilings;
    if (!verRes?.Success) throw new Error('Could not load artifact versions.');
    if (verRes.Results) {
      for (const ver of verRes.Results) {
        const key = ver.ArtifactID.toLowerCase();
        const list = versionsByArtifact.get(key) ?? [];
        list.push({
          versionId: ver.ID,
          versionNumber: ver.VersionNumber,
          name: ver.Name,
          contentType: ver.MimeType,
          previewContent: ver.Content,
        });
        versionsByArtifact.set(key, list);
      }
    }
  }

  return artifacts.map((art): AccessibleArtifactCatalogItem => {
    const versions = versionsByArtifact.get(art.ID.toLowerCase()) ?? [];
    const latest = versions[0] ?? null;
    const typeName = art.Type?.trim() || 'Artifact';
    return {
      artifactId: art.ID,
      filing: filings.get(`id|${art.ID.toLowerCase()}`),
      name: art.Name,
      typeName,
      iconClass: ResolveArtifactIconClass(typeName),
      latestVersionId: latest?.versionId ?? null,
      latestVersionNumber: latest?.versionNumber ?? null,
      contentType: latest?.contentType ?? null,
      previewContent: latest?.previewContent ?? null,
      versions,
    };
  });
}

/**
 * Helper to look up `CompositeKey.FromID` safely for SpaceItem resolution if needed.
 */
export function BuildSpaceItemCompositeKey(spaceItemId: string): CompositeKey {
  return CompositeKey.FromID(AssertValidUUID(spaceItemId, 'spaceItemId'));
}

function encodeBytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(''));
}

function normalizeDataUrlMime(dataUrl: string, resolvedMimeType?: string, fileType?: string): string {
  const targetMime = NormalizeAttachmentMimeType(resolvedMimeType || fileType);
  if (!targetMime) {
    return dataUrl;
  }
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx <= 5) {
    return dataUrl;
  }
  const header = dataUrl.slice(5, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  const currentMime = header.split(';')[0].trim().toLowerCase();
  if (!currentMime || currentMime === 'application/octet-stream') {
    return `data:${targetMime};base64,${payload}`;
  }
  return dataUrl;
}

/**
 * Reads every accepted browser `File` (up to `COMMUNITY_ATTACHMENT_MAX_FILE_BYTES`, 10 MiB) into
 * a durable `data:<mime>;base64,...` URL so uploaded files survive persistence and cold reload.
 * Never falls back to transient `blob:` URLs or unbacked `https://attachments.local/...` placeholders;
 * rejects with a descriptive Error if reading fails or validation rejects the payload.
 */
export async function ReadBrowserFilePreviewUrl(
  file: File,
  kind: CommunityAttachmentKind,
  resolvedMimeType?: string,
): Promise<string> {
  if (kind === 'artifact') {
    throw new Error(`Cannot read MJ Artifact "${file.name}" as a raw file data URL.`);
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw new Error(`File "${file.name}" is empty and cannot be attached.`);
  }
  if (file.size > COMMUNITY_ATTACHMENT_MAX_FILE_BYTES) {
    throw new Error(
      `File "${file.name}" (${file.size} bytes) exceeds the ${COMMUNITY_ATTACHMENT_MAX_FILE_BYTES}-byte upload limit.`,
    );
  }

  if (typeof FileReader !== 'undefined') {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
          const dataUrl = normalizeDataUrlMime(reader.result, resolvedMimeType, file.type);
          const durable = SanitizePersistedAttachmentUrl(dataUrl, kind);
          if (durable) {
            resolve(durable);
            return;
          }
        }
        reject(new Error(`Failed to validate durable data payload for "${file.name}".`));
      };
      reader.onerror = () => {
        reject(new Error(`Failed to read "${file.name}" into a durable attachment payload.`));
      };
      reader.onabort = () => {
        reject(new Error(`Reading "${file.name}" was aborted before completion.`));
      };
      reader.readAsDataURL(file);
    });
  }

  if (typeof file.arrayBuffer === 'function') {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const targetMime = NormalizeAttachmentMimeType(resolvedMimeType || file.type) || InferAttachmentMimeType(file.type, file.name);
    if (!targetMime || !IsAllowedAttachmentMimeType(targetMime)) {
      throw new Error(`File "${file.name}" does not have an allowed MIME type.`);
    }
    const dataUrl = `data:${targetMime};base64,${encodeBytesToBase64(bytes)}`;
    const durable = SanitizePersistedAttachmentUrl(dataUrl, kind);
    if (!durable) {
      throw new Error(`Failed to validate durable data payload for "${file.name}".`);
    }
    return durable;
  }

  throw new Error(`Browser file reader is unavailable — cannot durably read "${file.name}".`);
}
