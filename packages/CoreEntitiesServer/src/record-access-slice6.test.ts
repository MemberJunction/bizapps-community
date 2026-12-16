import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..', '..');
const HIERARCHY_PATH = join(REPO_ROOT, 'metadata', 'entities', '.forum-hierarchy-configuration.json');
const POLICIES_PATH = join(REPO_ROOT, 'metadata', 'entity-access-policies', '.community-entity-access-policies.json');
const RLS_PATH = join(REPO_ROOT, 'metadata', 'row-level-security-filters', '.row-level-security-filters.json');
const PERMS_PATH = join(REPO_ROOT, 'metadata', 'entity-permissions', '.entity-permissions.json');
const SYNC_PATH = join(REPO_ROOT, 'metadata', '.mj-sync.json');
const SQL_PATH = join(REPO_ROOT, 'migrations', 'V202612081000__v0.2.x__RecordAccess_Community_Policies_And_Retire_TVF.sql');
const PG_PATH = join(REPO_ROOT, 'migrations-pg', 'V202612081000__v0.2.x__RecordAccess_Community_Policies_And_Retire_TVF.pg.sql');

const VALID_UUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i;

interface HierarchyEntry {
  fields: { Name: string };
  relatedEntities: {
    'MJ: Entity Fields': Array<{
      primaryKey: { ID: string };
      fields: {
        Configuration: {
          Hierarchy: {
            IsHierarchy: boolean;
            MaintainClosure: boolean;
            ClosureInheritanceScope: string;
            MaxClosureDepth: number;
          };
        };
      };
    }>;
  };
}

interface PolicyEntry {
  primaryKey: { ID: string };
  fields: {
    EntityID: string;
    Name: string;
    PolicyKind: string;
    SourceEntityID?: string;
    TargetRecordField: string;
    PrincipalSourceType?: string;
    PrincipalIDField?: string;
    ParentEntityField?: string;
    VisibilityField?: string;
    VisibilityTierMapJSON?: string;
    ConditionRulesJSON?: string;
    DefaultMaxVisibilityTier: number;
    CanRead: boolean;
    CanUpdate: boolean;
    CanDelete: boolean;
    CanShare: boolean;
  };
}

interface RlsEntry {
  primaryKey: { ID: string };
  fields: {
    Name: string;
    FilterText: string;
    PlatformVariants: string;
  };
}

interface ParsedPlatformVariants {
  FilterText: { postgresql: string };
  _meta: { verified: boolean };
}

interface PermEntry {
  primaryKey: { ID: string };
  fields: {
    EntityID: string;
    ReadRLSFilterID?: string;
  };
}

interface SyncCfg {
  directoryOrder: string[];
}

describe('BizApps Community — Record Access Slice 6A', () => {
  it('configures MaintainClosure Containment on Forum.ParentForumID and orders entity-access-policies in .mj-sync.json', () => {
    const hierarchy = JSON.parse(readFileSync(HIERARCHY_PATH, 'utf8')) as HierarchyEntry[];
    assert.equal(hierarchy.length, 1);
    assert.equal(hierarchy[0].fields.Name, 'MJ_BizApps_Community: Forums');
    const ef = hierarchy[0].relatedEntities['MJ: Entity Fields'][0];
    assert.ok(ef.primaryKey.ID.includes('Name=ParentForumID'));
    assert.equal(ef.fields.Configuration.Hierarchy.IsHierarchy, true);
    assert.equal(ef.fields.Configuration.Hierarchy.MaintainClosure, true);
    assert.equal(ef.fields.Configuration.Hierarchy.ClosureInheritanceScope, 'Containment');
    assert.equal(ef.fields.Configuration.Hierarchy.MaxClosureDepth, 32);

    const sync = JSON.parse(readFileSync(SYNC_PATH, 'utf8')) as SyncCfg;
    assert.ok(sync.directoryOrder.includes('entity-access-policies'));
    assert.ok(
      sync.directoryOrder.indexOf('row-level-security-filters') <
        sync.directoryOrder.indexOf('entity-permissions'),
    );
  });

  it('declares valid Slice 3 EntityAccessPolicy metadata for Forums, Forum Posts, and Post Children', () => {
    const policies = JSON.parse(readFileSync(POLICIES_PATH, 'utf8')) as PolicyEntry[];
    assert.ok(policies.length >= 14);
    for (const p of policies) {
      assert.match(p.primaryKey.ID, VALID_UUID);
      assert.equal('ConditionSQL' in p.fields, false);
      assert.ok([0, 1, 2, 3].includes(p.fields.DefaultMaxVisibilityTier));
      if (p.fields.PolicyKind === 'ParentInherit') {
        assert.equal(typeof p.fields.ParentEntityField, 'string');
        assert.equal(p.fields.PrincipalIDField, undefined);
      } else {
        assert.equal(p.fields.ParentEntityField, undefined);
        if (p.fields.PrincipalSourceType !== 'Public') {
          assert.equal(typeof p.fields.PrincipalIDField, 'string');
        }
      }
      if (p.fields.VisibilityTierMapJSON) {
        assert.equal(typeof p.fields.VisibilityField, 'string');
        const map = JSON.parse(p.fields.VisibilityTierMapJSON) as Record<string, number>;
        for (const tier of Object.values(map)) {
          assert.ok([0, 1, 2, 3].includes(tier));
        }
      }
    }

    const interactivePolicy = policies.find((p) => p.primaryKey.ID === 'BF5130D9-A6F2-41ED-87E3-D208B9A0385B');
    const ideaAllocPolicy = policies.find((p) => p.primaryKey.ID === 'B37FF249-C824-4373-B61C-799835025227');
    assert.equal(
      interactivePolicy?.fields.SourceEntityID,
      '@lookup:MJ: Entities.Name=MJ_BizApps_Community: Forum Interactive Posts',
    );
    assert.equal(
      ideaAllocPolicy?.fields.SourceEntityID,
      '@lookup:MJ: Entities.Name=MJ_BizApps_Community: Forum Idea Posts',
    );
  });

  it('retires fnCommunityForumAccess from all Community RLS filters and emits Native/Native SQL + PG', () => {
    const filters = JSON.parse(readFileSync(RLS_PATH, 'utf8')) as RlsEntry[];
    assert.equal(filters.length, 5);
    for (const f of filters) {
      assert.match(f.primaryKey.ID, VALID_UUID);
      assert.equal(f.fields.FilterText.includes('fnCommunityForumAccess'), false);
      assert.equal(f.fields.FilterText.includes('fnCollaborationAccess'), false);
      assert.ok(f.fields.FilterText.includes('[__mj].[RecordAccessGrant]'));
      assert.ok(f.fields.FilterText.includes('[__mj].[vwUserEffectivePrincipals]'));
      assert.ok(f.fields.FilterText.includes("'{{IsAnonymous}}' <> '1'"));

      const pv = JSON.parse(f.fields.PlatformVariants) as ParsedPlatformVariants;
      assert.equal(pv._meta.verified, true);
      assert.equal(pv.FilterText.postgresql.includes('fnCommunityForumAccess'), false);
      assert.ok(pv.FilterText.postgresql.includes('"__mj"."RecordAccessGrant"'));
      assert.ok(pv.FilterText.postgresql.includes('"__mj"."vwUserEffectivePrincipals"'));
      assert.ok(pv.FilterText.postgresql.includes('NOW()'));
      assert.equal(pv.FilterText.postgresql.includes('GETUTCDATE()'), false);
    }

    const perms = JSON.parse(readFileSync(PERMS_PATH, 'utf8')) as PermEntry[];
    const interactivePerm = perms.find((p) => p.primaryKey.ID === 'C8A17500-4E12-4B8F-9A10-100000000013');
    const ideaAllocPerm = perms.find((p) => p.primaryKey.ID === 'C8A17500-4E12-4B8F-9A10-100000000017');
    // Pinned by ID: RLS filter names are not unique in MJ (scripts/metadata-sync-lookups.test.mjs).
    assert.equal(interactivePerm?.fields.ReadRLSFilterID, 'C8A17400-4E12-4B8F-9A10-100000000004'); // Community: Visible Forum Interactive Sessions
    assert.equal(ideaAllocPerm?.fields.ReadRLSFilterID, 'C8A17400-4E12-4B8F-9A10-100000000005'); // Community: Visible Forum Idea Allocations
  });

  it('maintains dual-DB migration parity with backfill-before-flip AND RLS cutover strictly BEFORE dropping fnCommunityForumAccess', () => {
    assert.equal(existsSync(SQL_PATH), true);
    assert.equal(existsSync(PG_PATH), true);

    const sql = readFileSync(SQL_PATH, 'utf8');
    const pg = readFileSync(PG_PATH, 'utf8');

    for (const trig of [
      'trgForum_ParentForumID_HierarchyClosure',
      'trgForumMember_ProjectPrincipalGroupMember',
      'trgForum_ProjectEntityAccessPolicy',
      'trgForumPost_ProjectEntityAccessPolicy',
    ]) {
      assert.ok(sql.includes(trig), `SQL missing ${trig}`);
      assert.ok(pg.includes(`${trig}_func`), `PG missing ${trig}_func`);
      assert.ok(pg.includes(`${trig}_ins`), `PG missing ${trig}_ins`);
      assert.ok(pg.includes(`${trig}_upd`), `PG missing ${trig}_upd`);
      assert.ok(pg.includes(`${trig}_del`), `PG missing ${trig}_del`);
    }

    assert.ok(sql.includes("WITH EXECUTE AS N'mj_rls_trigger_exec'"));
    assert.ok(pg.includes('OWNER TO mj_rls_bypass'));

    // Backfill strictly before RecordAccessModel flip
    const sqlBackfill = sql.indexOf('-- 4c. Backfill RecordAccessGrant');
    const sqlFlip = sql.indexOf("SET [RecordAccessModel] = N'RecordGrant'");
    const sqlRlsUpdate = sql.indexOf('-- 4e. Update RowLevelSecurityFilter rows');
    const sqlDropFn = sql.indexOf('DROP FUNCTION IF EXISTS [${flyway:defaultSchema}].[fnCommunityForumAccess]');
    assert.ok(sqlBackfill > 0 && sqlFlip > sqlBackfill, 'SQL must backfill before flipping RecordAccessModel');
    assert.ok(sqlRlsUpdate > sqlFlip && sqlDropFn > sqlRlsUpdate, 'SQL must update RLS filters BEFORE dropping fnCommunityForumAccess');

    const pgBackfill = pg.indexOf('-- 4c. Backfill RecordAccessGrant');
    const pgFlip = pg.indexOf(`SET "RecordAccessModel" = 'RecordGrant'`);
    const pgRlsUpdate = pg.indexOf('-- 4e. Update RowLevelSecurityFilter rows');
    const pgDropFn = pg.indexOf('DROP FUNCTION IF EXISTS __mj_bizappscommunity."fnCommunityForumAccess"(UUID)');
    assert.ok(pgBackfill > 0 && pgFlip > pgBackfill, 'PG must backfill before flipping RecordAccessModel');
    assert.ok(pgRlsUpdate > pgFlip && pgDropFn > pgRlsUpdate, 'PG must update RLS filters BEFORE dropping fnCommunityForumAccess');

    // Security hardening: Forum -> ForumPost cascade refresh, Shared-only Public guard, ANONYMOUS_USER_ID exclusion, lowercase PG schema
    assert.ok(sql.includes('Cascade-refresh child ForumPost Space/Public grants'));
    assert.ok(pg.includes('Cascade-refresh child ForumPost Space/Public grants'));
    assert.ok(sql.includes("i.[UserID] <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'"));
    assert.ok(sql.includes("fm.[UserID] <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'"));
    assert.ok(pg.includes(`i."UserID" <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'::uuid`));
    assert.ok(pg.includes(`fm."UserID" <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'::uuid`));
    assert.equal(pg.includes('"__mj_BizAppsCommunity"'), false, 'PG migration must use lowercase __mj_bizappscommunity schema');

    const sqlSha = createHash('sha256').update(readFileSync(SQL_PATH)).digest('hex');
    const firstLine = pg.split('\n', 1)[0];
    assert.equal(
      firstLine,
      `-- @mj-pg-provenance: split-bake v1 source=V202612081000__v0.2.x__RecordAccess_Community_Policies_And_Retire_TVF.sql source-sha256=${sqlSha} mode=baked`,
    );
  });
});
