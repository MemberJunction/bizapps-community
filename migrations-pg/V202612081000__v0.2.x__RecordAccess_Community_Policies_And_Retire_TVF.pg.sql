-- @mj-pg-provenance: split-bake v1 source=V202612081000__v0.2.x__RecordAccess_Community_Policies_And_Retire_TVF.sql source-sha256=2885e823c1eeb22b9c1bfc842788e2a15be04f483422db803d9515661dbffa13 mode=baked
-- ============================================================================
-- MemberJunction PostgreSQL Migration — V202612081000__v0.2.x__RecordAccess_Community_Policies_And_Retire_TVF.sql
-- ============================================================================
-- BizApps Community v0.2.x — Record Access Slice 6A: MaintainClosure on
-- Forum.ParentForumID, ForumMember -> PrincipalGroupMember, Forum/ForumPost
-- RecordAccessGrant Triggers, Atomic Backfill-Before-Flip, Native RLS Cutover,
-- and Clean Retirement of fnCommunityForumAccess
-- Plan: plans/mj-core-record-access-framework.md (Sections 6.1, 6.4, 7 Slice 6)
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS __mj_bizappscommunity;
SET search_path TO __mj_bizappscommunity, __mj, public;
SET standard_conforming_strings = on;

-- -----------------------------------------------------------------------------
-- 1. Least-privilege SELECT grants for mj_rls_bypass on source tables
-- -----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'mj_rls_bypass') THEN
        GRANT USAGE ON SCHEMA __mj_bizappscommunity TO mj_rls_bypass;
        GRANT SELECT ON __mj_bizappscommunity."Forum" TO mj_rls_bypass;
        GRANT SELECT ON __mj_bizappscommunity."ForumMember" TO mj_rls_bypass;
        GRANT SELECT ON __mj_bizappscommunity."ForumRoleType" TO mj_rls_bypass;
        GRANT SELECT ON __mj_bizappscommunity."ForumPost" TO mj_rls_bypass;
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2a. Trigger: Forum (ParentForumID) -> RecordHierarchyClosure (Containment)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION __mj_bizappscommunity."trgForum_ParentForumID_HierarchyClosure_func"()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, __mj, pg_temp
AS $fn$
DECLARE
    v_deleted_ids UUID[] := ARRAY[]::uuid[];
    v_inserted_ids UUID[] := ARRAY[]::uuid[];
    v_inserted_parents UUID[] := ARRAY[]::uuid[];
    v_moved_ids UUID[] := ARRAY[]::uuid[];
    v_moved_parents UUID[] := ARRAY[]::uuid[];
BEGIN
    IF TG_OP = 'DELETE' THEN
        SELECT COALESCE(array_agg(o."ID"), ARRAY[]::uuid[])
        INTO v_deleted_ids
        FROM old_tbl AS o;
    ELSIF TG_OP = 'INSERT' THEN
        SELECT
            COALESCE(array_agg(n."ID"), ARRAY[]::uuid[]),
            COALESCE(array_agg(n."ParentForumID"), ARRAY[]::uuid[])
        INTO v_inserted_ids, v_inserted_parents
        FROM new_tbl AS n;
    ELSIF TG_OP = 'UPDATE' THEN
        SELECT
            COALESCE(array_agg(n."ID"), ARRAY[]::uuid[]),
            COALESCE(array_agg(n."ParentForumID"), ARRAY[]::uuid[])
        INTO v_moved_ids, v_moved_parents
        FROM new_tbl AS n
        INNER JOIN old_tbl AS o ON o."ID" = n."ID"
        WHERE n."ParentForumID" IS DISTINCT FROM o."ParentForumID";
    END IF;

    IF COALESCE(array_length(v_deleted_ids, 1), 0) = 0
       AND COALESCE(array_length(v_inserted_ids, 1), 0) = 0
       AND COALESCE(array_length(v_moved_ids, 1), 0) = 0 THEN
        RETURN NULL;
    END IF;

    PERFORM "__mj"."fn_mj_rls_apply_hierarchy_closure_delta"(
        '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid,
        'Containment',
        32,
        'MJ_BizApps_Community: Forums (ParentForumID)',
        v_deleted_ids,
        v_inserted_ids,
        v_inserted_parents,
        v_moved_ids,
        v_moved_parents
    );

    RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION __mj_bizappscommunity."trgForum_ParentForumID_HierarchyClosure_func"() FROM PUBLIC;
DROP TRIGGER IF EXISTS "trgForum_ParentForumID_HierarchyClosure_ins" ON __mj_bizappscommunity."Forum";
DROP TRIGGER IF EXISTS "trgForum_ParentForumID_HierarchyClosure_upd" ON __mj_bizappscommunity."Forum";
DROP TRIGGER IF EXISTS "trgForum_ParentForumID_HierarchyClosure_del" ON __mj_bizappscommunity."Forum";

CREATE TRIGGER "trgForum_ParentForumID_HierarchyClosure_ins"
AFTER INSERT ON __mj_bizappscommunity."Forum"
REFERENCING NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommunity."trgForum_ParentForumID_HierarchyClosure_func"();

CREATE TRIGGER "trgForum_ParentForumID_HierarchyClosure_upd"
AFTER UPDATE ON __mj_bizappscommunity."Forum"
REFERENCING OLD TABLE AS old_tbl NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommunity."trgForum_ParentForumID_HierarchyClosure_func"();

CREATE TRIGGER "trgForum_ParentForumID_HierarchyClosure_del"
AFTER DELETE ON __mj_bizappscommunity."Forum"
REFERENCING OLD TABLE AS old_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommunity."trgForum_ParentForumID_HierarchyClosure_func"();

-- -----------------------------------------------------------------------------
-- 2b. Trigger: ForumMember & ForumRoleType -> PrincipalGroupMember (Forum)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION __mj_bizappscommunity."trgForumMember_ProjectPrincipalGroupMember_func"()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, __mj, pg_temp
AS $fn$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NOT EXISTS (
            SELECT 1
            FROM new_tbl AS n
            INNER JOIN old_tbl AS o ON o."ID" = n."ID"
            WHERE n."ID" IS DISTINCT FROM o."ID"
               OR n."ForumID" IS DISTINCT FROM o."ForumID"
               OR n."UserID" IS DISTINCT FROM o."UserID"
               OR n."ForumRoleTypeID" IS DISTINCT FROM o."ForumRoleTypeID"
               OR n."Status" IS DISTINCT FROM o."Status"
        ) THEN
            RETURN NULL;
        END IF;
    END IF;

    IF TG_OP = 'DELETE' THEN
        DELETE FROM "__mj"."PrincipalGroupMember" AS pgm
        WHERE pgm."SourceEntityID" = 'E16910A4-D686-467C-9F0F-2592EA4C0BDF'::uuid
          AND pgm."PrincipalType" = 'Forum'
          AND pgm."SourceRecordKey" IN (SELECT DISTINCT lower(o."ID"::text) FROM old_tbl AS o);
        RETURN NULL;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        DELETE FROM "__mj"."PrincipalGroupMember" AS pgm
        WHERE pgm."SourceEntityID" = 'E16910A4-D686-467C-9F0F-2592EA4C0BDF'::uuid
          AND pgm."PrincipalType" = 'Forum'
          AND pgm."SourceRecordKey" IN (
              SELECT lower(o."ID"::text) FROM old_tbl AS o
              UNION
              SELECT lower(n."ID"::text) FROM new_tbl AS n
          );
    ELSE
        DELETE FROM "__mj"."PrincipalGroupMember" AS pgm
        WHERE pgm."SourceEntityID" = 'E16910A4-D686-467C-9F0F-2592EA4C0BDF'::uuid
          AND pgm."PrincipalType" = 'Forum'
          AND pgm."SourceRecordKey" IN (SELECT DISTINCT lower(n."ID"::text) FROM new_tbl AS n);
    END IF;

    INSERT INTO "__mj"."PrincipalGroupMember"
        ("PrincipalType", "PrincipalID", "PrincipalHierarchyEntityID", "PrincipalHierarchyScope",
         "MemberType", "MemberID", "TierLevel", "SourceEntityID", "SourceRecordKey", "IsActive", "ExpiresAt")
    SELECT
        'Forum'::varchar(50),
        i."ForumID",
        '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid,
        'Containment'::varchar(30),
        'User'::varchar(20),
        i."UserID",
        (CASE WHEN fr."CanModerateQueue" IS TRUE THEN 0 ELSE 1 END)::smallint,
        'E16910A4-D686-467C-9F0F-2592EA4C0BDF'::uuid,
        lower(i."ID"::text),
        TRUE,
        NULL::timestamptz
    FROM new_tbl AS i
    INNER JOIN __mj_bizappscommunity."ForumRoleType" AS fr ON fr."ID" = i."ForumRoleTypeID"
    WHERE i."Status" = 'Active'
      AND i."UserID" <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'::uuid;

    RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION __mj_bizappscommunity."trgForumMember_ProjectPrincipalGroupMember_func"() FROM PUBLIC;
DROP TRIGGER IF EXISTS "trgForumMember_ProjectPrincipalGroupMember_ins" ON __mj_bizappscommunity."ForumMember";
DROP TRIGGER IF EXISTS "trgForumMember_ProjectPrincipalGroupMember_upd" ON __mj_bizappscommunity."ForumMember";
DROP TRIGGER IF EXISTS "trgForumMember_ProjectPrincipalGroupMember_del" ON __mj_bizappscommunity."ForumMember";

CREATE TRIGGER "trgForumMember_ProjectPrincipalGroupMember_ins"
AFTER INSERT ON __mj_bizappscommunity."ForumMember"
REFERENCING NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommunity."trgForumMember_ProjectPrincipalGroupMember_func"();

CREATE TRIGGER "trgForumMember_ProjectPrincipalGroupMember_upd"
AFTER UPDATE ON __mj_bizappscommunity."ForumMember"
REFERENCING OLD TABLE AS old_tbl NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommunity."trgForumMember_ProjectPrincipalGroupMember_func"();

CREATE TRIGGER "trgForumMember_ProjectPrincipalGroupMember_del"
AFTER DELETE ON __mj_bizappscommunity."ForumMember"
REFERENCING OLD TABLE AS old_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommunity."trgForumMember_ProjectPrincipalGroupMember_func"();

CREATE OR REPLACE FUNCTION __mj_bizappscommunity."trgForumRoleType_RefreshPrincipalGroupMember_func"()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, __mj, pg_temp
AS $fn$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM new_tbl AS n
        INNER JOIN old_tbl AS o ON o."ID" = n."ID"
        WHERE n."CanModerateQueue" IS DISTINCT FROM o."CanModerateQueue"
    ) THEN
        RETURN NULL;
    END IF;

    UPDATE "__mj"."PrincipalGroupMember" AS pgm
       SET "TierLevel" = (CASE WHEN n."CanModerateQueue" IS TRUE THEN 0 ELSE 1 END)::smallint
      FROM __mj_bizappscommunity."ForumMember" AS fm
      INNER JOIN new_tbl AS n ON n."ID" = fm."ForumRoleTypeID"
     WHERE pgm."SourceEntityID" = 'E16910A4-D686-467C-9F0F-2592EA4C0BDF'::uuid
       AND pgm."PrincipalType" = 'Forum'
       AND pgm."SourceRecordKey" = lower(fm."ID"::text);

    RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION __mj_bizappscommunity."trgForumRoleType_RefreshPrincipalGroupMember_func"() FROM PUBLIC;
DROP TRIGGER IF EXISTS "trgForumRoleType_RefreshPrincipalGroupMember_upd" ON __mj_bizappscommunity."ForumRoleType";

CREATE TRIGGER "trgForumRoleType_RefreshPrincipalGroupMember_upd"
AFTER UPDATE ON __mj_bizappscommunity."ForumRoleType"
REFERENCING OLD TABLE AS old_tbl NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommunity."trgForumRoleType_RefreshPrincipalGroupMember_func"();

-- -----------------------------------------------------------------------------
-- 2c. Trigger: Forum -> RecordAccessGrant (Forum + Space + Public broadcast)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION __mj_bizappscommunity."trgForum_ProjectEntityAccessPolicy_func"()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, __mj, pg_temp
AS $fn$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NOT EXISTS (
            SELECT 1
            FROM new_tbl AS n
            INNER JOIN old_tbl AS o ON o."ID" = n."ID"
            WHERE n."ID" IS DISTINCT FROM o."ID"
               OR n."SpaceID" IS DISTINCT FROM o."SpaceID"
               OR n."VisibilityBand" IS DISTINCT FROM o."VisibilityBand"
               OR n."InheritsSpaceMembers" IS DISTINCT FROM o."InheritsSpaceMembers"
               OR n."AnonymousReadMode" IS DISTINCT FROM o."AnonymousReadMode"
        ) THEN
            RETURN NULL;
        END IF;
    END IF;

    IF TG_OP = 'DELETE' THEN
        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."SourceEntityID" = '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."SourceRecordKey" IN (SELECT DISTINCT lower(o."ID"::text) FROM old_tbl AS o);

        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."EntityID" = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid
          AND rag."SourceEntityID" = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."PrincipalType" IN ('Space', 'Public')
          AND rag."SourceRecordKey" IN (
              SELECT DISTINCT lower(fp."ID"::text)
              FROM __mj_bizappscommunity."ForumPost" AS fp
              INNER JOIN old_tbl AS o ON o."ID" = fp."ForumID"
          );
        RETURN NULL;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."SourceEntityID" = '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."SourceRecordKey" IN (
              SELECT lower(o."ID"::text) FROM old_tbl AS o
              UNION
              SELECT lower(n."ID"::text) FROM new_tbl AS n
          );
    ELSE
        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."SourceEntityID" = '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."SourceRecordKey" IN (SELECT DISTINCT lower(n."ID"::text) FROM new_tbl AS n);
    END IF;

    INSERT INTO "__mj"."RecordAccessGrant"
        ("EntityID", "RecordUUID", "RecordKey", "PrincipalType", "PrincipalID",
         "CanRead", "CanUpdate", "CanDelete", "CanShare",
         "MaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
         "SourceKind", "SourceEntityID", "SourceRecordKey", "ExpiresAt")
    SELECT
        u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID",
        BOOL_OR(u."CanRead"), BOOL_OR(u."CanUpdate"), BOOL_OR(u."CanDelete"), BOOL_OR(u."CanShare"),
        MAX(u."MaxVisibilityTier")::smallint,
        BOOL_OR(u."InheritUpHierarchy"), BOOL_OR(u."PropagatesToLinked"),
        u."SourceKind", u."SourceEntityID", u."SourceRecordKey", MAX(u."ExpiresAt")
    FROM (
        SELECT
            '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid AS "EntityID",
            i."ID" AS "RecordUUID", lower(i."ID"::text) AS "RecordKey",
            'Forum'::varchar(50) AS "PrincipalType", i."ID" AS "PrincipalID",
            TRUE AS "CanRead", TRUE AS "CanUpdate", FALSE AS "CanDelete", FALSE AS "CanShare",
            (CASE i."VisibilityBand" WHEN 'PrivateForum' THEN 1 WHEN 'Team' THEN 1 ELSE 2 END)::smallint AS "MaxVisibilityTier",
            FALSE AS "InheritUpHierarchy", TRUE AS "PropagatesToLinked",
            'Owner'::varchar(30) AS "SourceKind",
            '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid AS "SourceEntityID",
            lower(i."ID"::text) AS "SourceRecordKey", NULL::timestamptz AS "ExpiresAt"
        FROM new_tbl AS i

        UNION ALL

        SELECT
            '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid,
            i."ID", lower(i."ID"::text),
            'Space'::varchar(50), i."SpaceID",
            TRUE, FALSE, FALSE, FALSE,
            (CASE i."VisibilityBand" WHEN 'Team' THEN 1 ELSE 2 END)::smallint,
            FALSE, TRUE,
            'Owner'::varchar(30),
            '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid,
            lower(i."ID"::text), NULL::timestamptz
        FROM new_tbl AS i
        WHERE i."InheritsSpaceMembers" IS TRUE
          AND i."VisibilityBand" <> 'PrivateForum'
          AND i."SpaceID" IS NOT NULL

        UNION ALL

        SELECT
            '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid,
            i."ID", lower(i."ID"::text),
            'Public'::varchar(50), NULL::uuid,
            TRUE, FALSE, FALSE, FALSE,
            3::smallint, FALSE, TRUE,
            'Owner'::varchar(30),
            '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid,
            lower(i."ID"::text), NULL::timestamptz
        FROM new_tbl AS i
        WHERE i."AnonymousReadMode" = 'Full Read'
          AND i."VisibilityBand" = 'Shared'
    ) AS u
    GROUP BY u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID", u."SourceKind", u."SourceEntityID", u."SourceRecordKey";

    -- Cascade-refresh child ForumPost Space/Public grants on UPDATE so flipping VisibilityBand/AnonymousReadMode/InheritsSpaceMembers immediately revokes stale grants
    IF TG_OP = 'UPDATE' THEN
        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."EntityID" = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid
          AND rag."SourceEntityID" = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."PrincipalType" IN ('Space', 'Public')
          AND rag."SourceRecordKey" IN (
              SELECT DISTINCT lower(fp."ID"::text)
              FROM __mj_bizappscommunity."ForumPost" AS fp
              WHERE fp."ForumID" IN (
                  SELECT o."ID" FROM old_tbl AS o
                  UNION
                  SELECT n."ID" FROM new_tbl AS n
              )
          );

        INSERT INTO "__mj"."RecordAccessGrant"
            ("EntityID", "RecordUUID", "RecordKey", "PrincipalType", "PrincipalID",
             "CanRead", "CanUpdate", "CanDelete", "CanShare",
             "MaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
             "SourceKind", "SourceEntityID", "SourceRecordKey", "ExpiresAt")
        SELECT
            u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID",
            BOOL_OR(u."CanRead"), BOOL_OR(u."CanUpdate"), BOOL_OR(u."CanDelete"), BOOL_OR(u."CanShare"),
            MAX(u."MaxVisibilityTier")::smallint,
            BOOL_OR(u."InheritUpHierarchy"), BOOL_OR(u."PropagatesToLinked"),
            u."SourceKind", u."SourceEntityID", u."SourceRecordKey", MAX(u."ExpiresAt")
        FROM (
            SELECT
                'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid AS "EntityID",
                fp."ID" AS "RecordUUID", lower(fp."ID"::text) AS "RecordKey",
                'Space'::varchar(50) AS "PrincipalType", f."SpaceID" AS "PrincipalID",
                TRUE AS "CanRead", FALSE AS "CanUpdate", FALSE AS "CanDelete", FALSE AS "CanShare",
                (CASE WHEN fp."VisibilityBand" = 'Team' OR f."VisibilityBand" = 'Team' THEN 1 ELSE 2 END)::smallint AS "MaxVisibilityTier",
                FALSE AS "InheritUpHierarchy", TRUE AS "PropagatesToLinked",
                'Owner'::varchar(30) AS "SourceKind",
                'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid AS "SourceEntityID",
                lower(fp."ID"::text) AS "SourceRecordKey", NULL::timestamptz AS "ExpiresAt"
            FROM __mj_bizappscommunity."ForumPost" AS fp
            INNER JOIN new_tbl AS f ON f."ID" = fp."ForumID"
            WHERE fp."Status" IN ('Published', 'Answered', 'Resolved', 'Archived')
              AND f."InheritsSpaceMembers" IS TRUE
              AND f."VisibilityBand" <> 'PrivateForum'
              AND f."SpaceID" IS NOT NULL

            UNION ALL

            SELECT
                'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
                fp."ID", lower(fp."ID"::text),
                'Public'::varchar(50), NULL::uuid,
                TRUE, FALSE, FALSE, FALSE,
                3::smallint, FALSE, TRUE,
                'Owner'::varchar(30),
                'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
                lower(fp."ID"::text), NULL::timestamptz
            FROM __mj_bizappscommunity."ForumPost" AS fp
            INNER JOIN new_tbl AS f ON f."ID" = fp."ForumID"
            WHERE fp."Status" IN ('Published', 'Answered', 'Resolved', 'Archived')
              AND fp."VisibilityBand" = 'Shared'
              AND f."VisibilityBand" = 'Shared'
              AND f."AnonymousReadMode" = 'Full Read'
        ) AS u
        GROUP BY u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID", u."SourceKind", u."SourceEntityID", u."SourceRecordKey";
    END IF;

    RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION __mj_bizappscommunity."trgForum_ProjectEntityAccessPolicy_func"() FROM PUBLIC;
DROP TRIGGER IF EXISTS "trgForum_ProjectEntityAccessPolicy_ins" ON __mj_bizappscommunity."Forum";
DROP TRIGGER IF EXISTS "trgForum_ProjectEntityAccessPolicy_upd" ON __mj_bizappscommunity."Forum";
DROP TRIGGER IF EXISTS "trgForum_ProjectEntityAccessPolicy_del" ON __mj_bizappscommunity."Forum";

CREATE TRIGGER "trgForum_ProjectEntityAccessPolicy_ins"
AFTER INSERT ON __mj_bizappscommunity."Forum"
REFERENCING NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommunity."trgForum_ProjectEntityAccessPolicy_func"();

CREATE TRIGGER "trgForum_ProjectEntityAccessPolicy_upd"
AFTER UPDATE ON __mj_bizappscommunity."Forum"
REFERENCING OLD TABLE AS old_tbl NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommunity."trgForum_ProjectEntityAccessPolicy_func"();

CREATE TRIGGER "trgForum_ProjectEntityAccessPolicy_del"
AFTER DELETE ON __mj_bizappscommunity."Forum"
REFERENCING OLD TABLE AS old_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommunity."trgForum_ProjectEntityAccessPolicy_func"();

-- -----------------------------------------------------------------------------
-- 2d. Trigger: ForumPost -> RecordAccessGrant (Author + Forum + Moderation Queue)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION __mj_bizappscommunity."trgForumPost_ProjectEntityAccessPolicy_func"()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, __mj, pg_temp
AS $fn$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NOT EXISTS (
            SELECT 1
            FROM new_tbl AS n
            INNER JOIN old_tbl AS o ON o."ID" = n."ID"
            WHERE n."ID" IS DISTINCT FROM o."ID"
               OR n."ForumID" IS DISTINCT FROM o."ForumID"
               OR n."AuthorUserID" IS DISTINCT FROM o."AuthorUserID"
               OR n."VisibilityBand" IS DISTINCT FROM o."VisibilityBand"
               OR n."Status" IS DISTINCT FROM o."Status"
        ) THEN
            RETURN NULL;
        END IF;
    END IF;

    IF TG_OP = 'DELETE' THEN
        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."SourceEntityID" = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."SourceRecordKey" IN (SELECT DISTINCT lower(o."ID"::text) FROM old_tbl AS o);
        RETURN NULL;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."SourceEntityID" = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."SourceRecordKey" IN (
              SELECT lower(o."ID"::text) FROM old_tbl AS o
              UNION
              SELECT lower(n."ID"::text) FROM new_tbl AS n
          );
    ELSE
        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."SourceEntityID" = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."SourceRecordKey" IN (SELECT DISTINCT lower(n."ID"::text) FROM new_tbl AS n);
    END IF;

    INSERT INTO "__mj"."RecordAccessGrant"
        ("EntityID", "RecordUUID", "RecordKey", "PrincipalType", "PrincipalID",
         "CanRead", "CanUpdate", "CanDelete", "CanShare",
         "MaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
         "SourceKind", "SourceEntityID", "SourceRecordKey", "ExpiresAt")
    SELECT
        u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID",
        BOOL_OR(u."CanRead"), BOOL_OR(u."CanUpdate"), BOOL_OR(u."CanDelete"), BOOL_OR(u."CanShare"),
        MAX(u."MaxVisibilityTier")::smallint,
        BOOL_OR(u."InheritUpHierarchy"), BOOL_OR(u."PropagatesToLinked"),
        u."SourceKind", u."SourceEntityID", u."SourceRecordKey", MAX(u."ExpiresAt")
    FROM (
        SELECT
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid AS "EntityID",
            i."ID" AS "RecordUUID", lower(i."ID"::text) AS "RecordKey",
            'User'::varchar(50) AS "PrincipalType", i."AuthorUserID" AS "PrincipalID",
            TRUE AS "CanRead", TRUE AS "CanUpdate", TRUE AS "CanDelete", TRUE AS "CanShare",
            0::smallint AS "MaxVisibilityTier", FALSE AS "InheritUpHierarchy", TRUE AS "PropagatesToLinked",
            'Owner'::varchar(30) AS "SourceKind",
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid AS "SourceEntityID",
            lower(i."ID"::text) AS "SourceRecordKey", NULL::timestamptz AS "ExpiresAt"
        FROM new_tbl AS i
        WHERE i."AuthorUserID" IS NOT NULL

        UNION ALL

        SELECT
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            i."ID", lower(i."ID"::text),
            'Forum'::varchar(50), i."ForumID",
            TRUE, TRUE, FALSE, FALSE,
            0::smallint, FALSE, FALSE,
            'Owner'::varchar(30),
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            lower(i."ID"::text), NULL::timestamptz
        FROM new_tbl AS i
        WHERE i."Status" NOT IN ('Published', 'Answered', 'Resolved', 'Archived')

        UNION ALL

        SELECT
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            i."ID", lower(i."ID"::text),
            'Forum'::varchar(50), i."ForumID",
            TRUE, FALSE, FALSE, FALSE,
            (CASE i."VisibilityBand" WHEN 'Team' THEN 1 ELSE 2 END)::smallint,
            FALSE, TRUE,
            'Owner'::varchar(30),
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            lower(i."ID"::text), NULL::timestamptz
        FROM new_tbl AS i
        WHERE i."Status" IN ('Published', 'Answered', 'Resolved', 'Archived')

        UNION ALL

        SELECT
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            i."ID", lower(i."ID"::text),
            'Space'::varchar(50), f."SpaceID",
            TRUE, FALSE, FALSE, FALSE,
            (CASE WHEN i."VisibilityBand" = 'Team' OR f."VisibilityBand" = 'Team' THEN 1 ELSE 2 END)::smallint,
            FALSE, TRUE,
            'Owner'::varchar(30),
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            lower(i."ID"::text), NULL::timestamptz
        FROM new_tbl AS i
        INNER JOIN __mj_bizappscommunity."Forum" AS f ON f."ID" = i."ForumID"
        WHERE i."Status" IN ('Published', 'Answered', 'Resolved', 'Archived')
          AND f."InheritsSpaceMembers" IS TRUE
          AND f."VisibilityBand" <> 'PrivateForum'
          AND f."SpaceID" IS NOT NULL

        UNION ALL

        SELECT
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            i."ID", lower(i."ID"::text),
            'Public'::varchar(50), NULL::uuid,
            TRUE, FALSE, FALSE, FALSE,
            3::smallint, FALSE, TRUE,
            'Owner'::varchar(30),
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            lower(i."ID"::text), NULL::timestamptz
        FROM new_tbl AS i
        INNER JOIN __mj_bizappscommunity."Forum" AS f ON f."ID" = i."ForumID"
        WHERE i."Status" IN ('Published', 'Answered', 'Resolved', 'Archived')
          AND i."VisibilityBand" = 'Shared'
          AND f."VisibilityBand" = 'Shared'
          AND f."AnonymousReadMode" = 'Full Read'
    ) AS u
    GROUP BY u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID", u."SourceKind", u."SourceEntityID", u."SourceRecordKey";

    RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION __mj_bizappscommunity."trgForumPost_ProjectEntityAccessPolicy_func"() FROM PUBLIC;
DROP TRIGGER IF EXISTS "trgForumPost_ProjectEntityAccessPolicy_ins" ON __mj_bizappscommunity."ForumPost";
DROP TRIGGER IF EXISTS "trgForumPost_ProjectEntityAccessPolicy_upd" ON __mj_bizappscommunity."ForumPost";
DROP TRIGGER IF EXISTS "trgForumPost_ProjectEntityAccessPolicy_del" ON __mj_bizappscommunity."ForumPost";

CREATE TRIGGER "trgForumPost_ProjectEntityAccessPolicy_ins"
AFTER INSERT ON __mj_bizappscommunity."ForumPost"
REFERENCING NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommunity."trgForumPost_ProjectEntityAccessPolicy_func"();

CREATE TRIGGER "trgForumPost_ProjectEntityAccessPolicy_upd"
AFTER UPDATE ON __mj_bizappscommunity."ForumPost"
REFERENCING OLD TABLE AS old_tbl NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommunity."trgForumPost_ProjectEntityAccessPolicy_func"();

CREATE TRIGGER "trgForumPost_ProjectEntityAccessPolicy_del"
AFTER DELETE ON __mj_bizappscommunity."ForumPost"
REFERENCING OLD TABLE AS old_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommunity."trgForumPost_ProjectEntityAccessPolicy_func"();

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'mj_rls_bypass')
       AND pg_has_role(current_user, 'mj_rls_bypass', 'MEMBER') THEN
        ALTER FUNCTION __mj_bizappscommunity."trgForum_ParentForumID_HierarchyClosure_func"() OWNER TO mj_rls_bypass;
        ALTER FUNCTION __mj_bizappscommunity."trgForumMember_ProjectPrincipalGroupMember_func"() OWNER TO mj_rls_bypass;
        ALTER FUNCTION __mj_bizappscommunity."trgForumRoleType_RefreshPrincipalGroupMember_func"() OWNER TO mj_rls_bypass;
        ALTER FUNCTION __mj_bizappscommunity."trgForum_ProjectEntityAccessPolicy_func"() OWNER TO mj_rls_bypass;
        ALTER FUNCTION __mj_bizappscommunity."trgForumPost_ProjectEntityAccessPolicy_func"() OWNER TO mj_rls_bypass;
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Upsert EntityField MaintainClosure & MJ: Entity Access Policies metadata
-- -----------------------------------------------------------------------------
UPDATE "__mj"."EntityField"
   SET "Configuration" = '{"Hierarchy":{"IsHierarchy":true,"MaintainClosure":true,"ClosureInheritanceScope":"Containment","MaxClosureDepth":32}}'
 WHERE "EntityID" = '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid
   AND "Name" = 'ParentForumID';

INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "VisibilityField", "VisibilityTierMapJSON",
     "DefaultMaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
     "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('F8EB9A81-13E9-4956-A500-591CEC47D483'::uuid, '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid, 'Community: Forum Direct Membership', 'Grants explicit active ForumMember principals (projected into PrincipalGroupMember with PrincipalType = ''Forum'') access on the Forum.', 'Owner',
     '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid, 'ID', 'Forum',
     'ID', 'VisibilityBand', '{"PrivateForum":1,"Shared":2,"Team":1}',
     1::smallint, FALSE, TRUE,
     TRUE, TRUE, FALSE, FALSE,
     NULL, NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "VisibilityField" = EXCLUDED."VisibilityField",
    "VisibilityTierMapJSON" = EXCLUDED."VisibilityTierMapJSON",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "VisibilityField", "VisibilityTierMapJSON",
     "DefaultMaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
     "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('E131444D-FBB7-4B5D-9E67-4F166B0E9BDB'::uuid, '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid, 'Community: Forum Inherited Space Membership', 'Grants Space principal members access to Shared/Team Forums where InheritsSpaceMembers = true, using VisibilityBand tiers (Team=1, Shared=2).', 'Owner',
     '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid, 'ID', 'Space',
     'SpaceID', 'VisibilityBand', '{"Shared":2,"Team":1}',
     2::smallint, FALSE, TRUE,
     TRUE, FALSE, FALSE, FALSE,
     NULL, '[{"Field":"InheritsSpaceMembers","Op":"=","Values":[true]},{"Field":"VisibilityBand","Op":"<>","Values":["PrivateForum"]}]', TRUE, 20)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "VisibilityField" = EXCLUDED."VisibilityField",
    "VisibilityTierMapJSON" = EXCLUDED."VisibilityTierMapJSON",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "VisibilityField", "VisibilityTierMapJSON",
     "DefaultMaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
     "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('406BB7E4-74D0-4CE0-A458-C4E78B5507D7'::uuid, '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid, 'Community: Forum Full Read Public Broadcast', 'Grants Public broadcast read access to Shared Forums configured with AnonymousReadMode = ''Full Read'' (excludes PrivateForum and Team forums).', 'Owner',
     '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid, 'ID', 'Public',
     NULL, NULL, NULL,
     3::smallint, FALSE, TRUE,
     TRUE, FALSE, FALSE, FALSE,
     NULL, '[{"Field":"AnonymousReadMode","Op":"=","Values":["Full Read"]},{"Field":"VisibilityBand","Op":"=","Values":["Shared"]}]', TRUE, 30)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "VisibilityField" = EXCLUDED."VisibilityField",
    "VisibilityTierMapJSON" = EXCLUDED."VisibilityTierMapJSON",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "VisibilityField", "VisibilityTierMapJSON",
     "DefaultMaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
     "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('57DD8D34-0934-49ED-9C36-8681BE82CF63'::uuid, '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid, 'Community: Forum Containment Hierarchy', 'Resolves nested sub-forum access via same-entity Containment closure on Forum.ParentForumID.', 'ParentInherit',
     '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid, 'ID', NULL,
     NULL, NULL, NULL,
     2::smallint, FALSE, FALSE,
     TRUE, FALSE, FALSE, FALSE,
     'ParentForumID', NULL, TRUE, 40)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "VisibilityField" = EXCLUDED."VisibilityField",
    "VisibilityTierMapJSON" = EXCLUDED."VisibilityTierMapJSON",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "VisibilityField", "VisibilityTierMapJSON",
     "DefaultMaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
     "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('5F73EC3D-96A7-4FC9-A2EE-0092DEA4139C'::uuid, 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid, 'Community: ForumPost Author Ownership', 'Grants full access on a ForumPost to its AuthorUserID (including Draft and PendingModeration states).', 'Owner',
     'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid, 'ID', 'User',
     'AuthorUserID', NULL, NULL,
     0::smallint, FALSE, TRUE,
     TRUE, TRUE, TRUE, TRUE,
     NULL, NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "VisibilityField" = EXCLUDED."VisibilityField",
    "VisibilityTierMapJSON" = EXCLUDED."VisibilityTierMapJSON",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "VisibilityField", "VisibilityTierMapJSON",
     "DefaultMaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
     "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('5EA8BD40-2601-48E9-89D1-078AABCBD437'::uuid, 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid, 'Community: ForumPost Forum Moderation Queue', 'Grants Forum moderators (TierLevel = 0 in PrincipalGroupMember) read/update access to non-published ForumPosts in the moderation queue.', 'Owner',
     'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid, 'ID', 'Forum',
     'ForumID', NULL, NULL,
     0::smallint, FALSE, FALSE,
     TRUE, TRUE, FALSE, FALSE,
     NULL, '[{"Field":"Status","Op":"NOT IN","Values":["Published","Answered","Resolved","Archived"]}]', TRUE, 20)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "VisibilityField" = EXCLUDED."VisibilityField",
    "VisibilityTierMapJSON" = EXCLUDED."VisibilityTierMapJSON",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "VisibilityField", "VisibilityTierMapJSON",
     "DefaultMaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
     "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('08FFC10D-59A3-4EF7-8C85-37308325C96F'::uuid, 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid, 'Community: ForumPost Published Forum Access', 'Grants Forum members read access on Published/Answered/Resolved/Archived ForumPosts respecting VisibilityBand (Team=1, Shared=2).', 'Owner',
     'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid, 'ID', 'Forum',
     'ForumID', 'VisibilityBand', '{"Shared":2,"Team":1}',
     2::smallint, FALSE, TRUE,
     TRUE, FALSE, FALSE, FALSE,
     NULL, '[{"Field":"Status","Op":"IN","Values":["Published","Answered","Resolved","Archived"]}]', TRUE, 30)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "VisibilityField" = EXCLUDED."VisibilityField",
    "VisibilityTierMapJSON" = EXCLUDED."VisibilityTierMapJSON",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "VisibilityField", "VisibilityTierMapJSON",
     "DefaultMaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
     "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('E073BDA1-4915-40A1-B6B1-D2009E86B3A1'::uuid, 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid, 'Community: ForumPost Inherit Forum', 'Inherits published ForumPost visibility from the parent Forum via ForumID.', 'ParentInherit',
     '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid, 'ID', NULL,
     NULL, NULL, NULL,
     2::smallint, FALSE, FALSE,
     TRUE, FALSE, FALSE, FALSE,
     'ForumID', '[{"Field":"Status","Op":"IN","Values":["Published","Answered","Resolved","Archived"]}]', TRUE, 40)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "VisibilityField" = EXCLUDED."VisibilityField",
    "VisibilityTierMapJSON" = EXCLUDED."VisibilityTierMapJSON",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "VisibilityField", "VisibilityTierMapJSON",
     "DefaultMaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
     "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('51BA6FEB-99F0-4C5D-BEA2-E9757D62D55D'::uuid, '7CC91C1A-75A6-47ED-AAF1-2D8872D4D367'::uuid, 'Community: ForumPostTag Inherit ForumPost', 'Inherits record access on ForumPostTag rows from the parent ForumPost via PostID.', 'ParentInherit',
     'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid, 'ID', NULL,
     NULL, NULL, NULL,
     2::smallint, FALSE, FALSE,
     TRUE, TRUE, FALSE, FALSE,
     'PostID', NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "VisibilityField" = EXCLUDED."VisibilityField",
    "VisibilityTierMapJSON" = EXCLUDED."VisibilityTierMapJSON",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "VisibilityField", "VisibilityTierMapJSON",
     "DefaultMaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
     "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('B959E04F-7A2F-41B6-876A-0CCCFE4940C4'::uuid, 'FE0569D0-425E-4D60-9978-B931DB4681CD'::uuid, 'Community: ForumPostReaction Inherit ForumPost', 'Inherits record access on ForumPostReaction rows from the parent ForumPost via PostID.', 'ParentInherit',
     'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid, 'ID', NULL,
     NULL, NULL, NULL,
     2::smallint, FALSE, FALSE,
     TRUE, TRUE, FALSE, FALSE,
     'PostID', NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "VisibilityField" = EXCLUDED."VisibilityField",
    "VisibilityTierMapJSON" = EXCLUDED."VisibilityTierMapJSON",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "VisibilityField", "VisibilityTierMapJSON",
     "DefaultMaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
     "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('10B6B017-A76C-4B9E-9B59-52458972A3A0'::uuid, 'D41BD167-4548-4608-A40A-90074161B387'::uuid, 'Community: ForumPostAttachment Inherit ForumPost', 'Inherits record access on ForumPostAttachment rows from the parent ForumPost via PostID.', 'ParentInherit',
     'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid, 'ID', NULL,
     NULL, NULL, NULL,
     2::smallint, FALSE, FALSE,
     TRUE, TRUE, FALSE, FALSE,
     'PostID', NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "VisibilityField" = EXCLUDED."VisibilityField",
    "VisibilityTierMapJSON" = EXCLUDED."VisibilityTierMapJSON",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "VisibilityField", "VisibilityTierMapJSON",
     "DefaultMaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
     "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('C3C83BEA-377D-4CE2-973A-2B6EDBDD57EA'::uuid, 'D3D8AC88-6421-414D-8DB9-24AE78D213B9'::uuid, 'Community: ForumPostFlag Inherit ForumPost', 'Inherits record access on ForumPostFlag rows from the parent ForumPost via PostID.', 'ParentInherit',
     'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid, 'ID', NULL,
     NULL, NULL, NULL,
     2::smallint, FALSE, FALSE,
     TRUE, TRUE, FALSE, FALSE,
     'PostID', NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "VisibilityField" = EXCLUDED."VisibilityField",
    "VisibilityTierMapJSON" = EXCLUDED."VisibilityTierMapJSON",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "VisibilityField", "VisibilityTierMapJSON",
     "DefaultMaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
     "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('BF5130D9-A6F2-41ED-87E3-D208B9A0385B'::uuid, '83CA1249-F6F3-4FB7-8D9A-CC008B9E190F'::uuid, 'Community: ForumInteractiveSession Inherit ForumInteractivePost', 'Inherits record access on ForumInteractiveSession rows from the parent ForumInteractivePost via InteractivePostID.', 'ParentInherit',
     '515F5E8E-6260-4AB1-9609-BBD19316E2C7'::uuid, 'ID', NULL,
     NULL, NULL, NULL,
     2::smallint, FALSE, FALSE,
     TRUE, TRUE, FALSE, FALSE,
     'InteractivePostID', NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "VisibilityField" = EXCLUDED."VisibilityField",
    "VisibilityTierMapJSON" = EXCLUDED."VisibilityTierMapJSON",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "VisibilityField", "VisibilityTierMapJSON",
     "DefaultMaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
     "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('B37FF249-C824-4373-B61C-799835025227'::uuid, '863C68E4-D58A-465F-97DE-098400DD851E'::uuid, 'Community: ForumIdeaAllocation Inherit ForumIdeaPost', 'Inherits record access on ForumIdeaAllocation rows from the parent ForumIdeaPost via IdeaPostID.', 'ParentInherit',
     'A6D25850-AF7E-4A45-AD38-987C6C73D296'::uuid, 'ID', NULL,
     NULL, NULL, NULL,
     2::smallint, FALSE, FALSE,
     TRUE, TRUE, FALSE, FALSE,
     'IdeaPostID', NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "VisibilityField" = EXCLUDED."VisibilityField",
    "VisibilityTierMapJSON" = EXCLUDED."VisibilityTierMapJSON",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";

-- -----------------------------------------------------------------------------
-- 4. Atomic Backfill-Before-Flip & Native RLS Cutover (BEFORE dropping TVF)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    v_violations INT;
BEGIN
    -- 4a. Backfill Forum.ParentForumID [Containment] closure
    CREATE TEMP TABLE _mj_bf_forum_walk ON COMMIT DROP AS
    WITH RECURSIVE "ForumWalk" AS (
        SELECT f."ID" AS "AncestorUUID", f."ID" AS "DescendantUUID", 0 AS "Depth",
               COALESCE(f."ParentForumID" = f."ID", FALSE) AS "IsCycle"
        FROM __mj_bizappscommunity."Forum" AS f
        UNION ALL
        SELECT w."AncestorUUID", ch."ID", w."Depth" + 1,
               COALESCE(ch."ID" = w."AncestorUUID", FALSE)
        FROM "ForumWalk" AS w
        INNER JOIN __mj_bizappscommunity."Forum" AS ch ON ch."ParentForumID" = w."DescendantUUID"
        WHERE w."Depth" < 33 AND NOT w."IsCycle"
    )
    SELECT "AncestorUUID", "DescendantUUID", "Depth", "IsCycle" FROM "ForumWalk";

    SELECT COUNT(*) INTO v_violations FROM _mj_bf_forum_walk WHERE "IsCycle" OR "Depth" > 32;
    IF v_violations > 0 THEN
        RAISE EXCEPTION 'Hierarchy integrity violation in MJ_BizApps_Community: Forums backfill: % cycle or depth > 32 edge(s) detected.', v_violations
            USING ERRCODE = 'check_violation';
    END IF;

    DELETE FROM "__mj"."RecordHierarchyClosure"
    WHERE "EntityID" = '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid
      AND "InheritanceScope" = 'Containment';

    INSERT INTO "__mj"."RecordHierarchyClosure"
        ("EntityID", "AncestorUUID", "DescendantUUID", "AncestorKey", "DescendantKey", "Depth", "InheritanceScope")
    SELECT
        '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid,
        w."AncestorUUID", w."DescendantUUID",
        lower(w."AncestorUUID"::text), lower(w."DescendantUUID"::text),
        w."Depth", 'Containment'
    FROM _mj_bf_forum_walk AS w
    WHERE NOT w."IsCycle" AND w."Depth" <= 32;

    DROP TABLE IF EXISTS _mj_bf_forum_walk;

    -- 4b. Backfill PrincipalGroupMember from active ForumMembers
    DELETE FROM "__mj"."PrincipalGroupMember"
    WHERE "SourceEntityID" = 'E16910A4-D686-467C-9F0F-2592EA4C0BDF'::uuid
      AND "PrincipalType" = 'Forum';

    INSERT INTO "__mj"."PrincipalGroupMember"
        ("PrincipalType", "PrincipalID", "PrincipalHierarchyEntityID", "PrincipalHierarchyScope",
         "MemberType", "MemberID", "TierLevel", "SourceEntityID", "SourceRecordKey", "IsActive", "ExpiresAt")
    SELECT
        'Forum'::varchar(50),
        fm."ForumID",
        '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid,
        'Containment'::varchar(30),
        'User'::varchar(20),
        fm."UserID",
        (CASE WHEN fr."CanModerateQueue" IS TRUE THEN 0 ELSE 1 END)::smallint,
        'E16910A4-D686-467C-9F0F-2592EA4C0BDF'::uuid,
        lower(fm."ID"::text),
        TRUE,
        NULL::timestamptz
    FROM __mj_bizappscommunity."ForumMember" AS fm
    INNER JOIN __mj_bizappscommunity."ForumRoleType" AS fr ON fr."ID" = fm."ForumRoleTypeID"
    WHERE fm."Status" = 'Active'
      AND fm."UserID" <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'::uuid;

    -- 4c. Backfill RecordAccessGrant for Forums & ForumPosts
    DELETE FROM "__mj"."RecordAccessGrant"
    WHERE ("SourceEntityID" = '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid AND "SourceKind" = 'Owner')
       OR ("SourceEntityID" = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid AND "SourceKind" = 'Owner');

    INSERT INTO "__mj"."RecordAccessGrant"
        ("EntityID", "RecordUUID", "RecordKey", "PrincipalType", "PrincipalID",
         "CanRead", "CanUpdate", "CanDelete", "CanShare",
         "MaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
         "SourceKind", "SourceEntityID", "SourceRecordKey", "ExpiresAt")
    SELECT
        u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID",
        BOOL_OR(u."CanRead"), BOOL_OR(u."CanUpdate"), BOOL_OR(u."CanDelete"), BOOL_OR(u."CanShare"),
        MAX(u."MaxVisibilityTier")::smallint,
        BOOL_OR(u."InheritUpHierarchy"), BOOL_OR(u."PropagatesToLinked"),
        u."SourceKind", u."SourceEntityID", u."SourceRecordKey", MAX(u."ExpiresAt")
    FROM (
        SELECT
            '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid AS "EntityID",
            f."ID" AS "RecordUUID", lower(f."ID"::text) AS "RecordKey",
            'Forum'::varchar(50) AS "PrincipalType", f."ID" AS "PrincipalID",
            TRUE AS "CanRead", TRUE AS "CanUpdate", FALSE AS "CanDelete", FALSE AS "CanShare",
            (CASE f."VisibilityBand" WHEN 'PrivateForum' THEN 1 WHEN 'Team' THEN 1 ELSE 2 END)::smallint AS "MaxVisibilityTier",
            FALSE AS "InheritUpHierarchy", TRUE AS "PropagatesToLinked",
            'Owner'::varchar(30) AS "SourceKind",
            '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid AS "SourceEntityID",
            lower(f."ID"::text) AS "SourceRecordKey", NULL::timestamptz AS "ExpiresAt"
        FROM __mj_bizappscommunity."Forum" AS f

        UNION ALL

        SELECT
            '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid,
            f."ID", lower(f."ID"::text),
            'Space'::varchar(50), f."SpaceID",
            TRUE, FALSE, FALSE, FALSE,
            (CASE f."VisibilityBand" WHEN 'Team' THEN 1 ELSE 2 END)::smallint,
            FALSE, TRUE,
            'Owner'::varchar(30),
            '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid,
            lower(f."ID"::text), NULL::timestamptz
        FROM __mj_bizappscommunity."Forum" AS f
        WHERE f."InheritsSpaceMembers" IS TRUE AND f."VisibilityBand" <> 'PrivateForum' AND f."SpaceID" IS NOT NULL

        UNION ALL

        SELECT
            '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid,
            f."ID", lower(f."ID"::text),
            'Public'::varchar(50), NULL::uuid,
            TRUE, FALSE, FALSE, FALSE,
            3::smallint, FALSE, TRUE,
            'Owner'::varchar(30),
            '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid,
            lower(f."ID"::text), NULL::timestamptz
        FROM __mj_bizappscommunity."Forum" AS f
        WHERE f."AnonymousReadMode" = 'Full Read'
          AND f."VisibilityBand" = 'Shared'
    ) AS u
    GROUP BY u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID", u."SourceKind", u."SourceEntityID", u."SourceRecordKey";

    INSERT INTO "__mj"."RecordAccessGrant"
        ("EntityID", "RecordUUID", "RecordKey", "PrincipalType", "PrincipalID",
         "CanRead", "CanUpdate", "CanDelete", "CanShare",
         "MaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
         "SourceKind", "SourceEntityID", "SourceRecordKey", "ExpiresAt")
    SELECT
        u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID",
        BOOL_OR(u."CanRead"), BOOL_OR(u."CanUpdate"), BOOL_OR(u."CanDelete"), BOOL_OR(u."CanShare"),
        MAX(u."MaxVisibilityTier")::smallint,
        BOOL_OR(u."InheritUpHierarchy"), BOOL_OR(u."PropagatesToLinked"),
        u."SourceKind", u."SourceEntityID", u."SourceRecordKey", MAX(u."ExpiresAt")
    FROM (
        SELECT
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid AS "EntityID",
            fp."ID" AS "RecordUUID", lower(fp."ID"::text) AS "RecordKey",
            'User'::varchar(50) AS "PrincipalType", fp."AuthorUserID" AS "PrincipalID",
            TRUE AS "CanRead", TRUE AS "CanUpdate", TRUE AS "CanDelete", TRUE AS "CanShare",
            0::smallint AS "MaxVisibilityTier", FALSE AS "InheritUpHierarchy", TRUE AS "PropagatesToLinked",
            'Owner'::varchar(30) AS "SourceKind",
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid AS "SourceEntityID",
            lower(fp."ID"::text) AS "SourceRecordKey", NULL::timestamptz AS "ExpiresAt"
        FROM __mj_bizappscommunity."ForumPost" AS fp
        WHERE fp."AuthorUserID" IS NOT NULL

        UNION ALL

        SELECT
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            fp."ID", lower(fp."ID"::text),
            'Forum'::varchar(50), fp."ForumID",
            TRUE, TRUE, FALSE, FALSE,
            0::smallint, FALSE, FALSE,
            'Owner'::varchar(30),
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            lower(fp."ID"::text), NULL::timestamptz
        FROM __mj_bizappscommunity."ForumPost" AS fp
        WHERE fp."Status" NOT IN ('Published', 'Answered', 'Resolved', 'Archived')

        UNION ALL

        SELECT
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            fp."ID", lower(fp."ID"::text),
            'Forum'::varchar(50), fp."ForumID",
            TRUE, FALSE, FALSE, FALSE,
            (CASE fp."VisibilityBand" WHEN 'Team' THEN 1 ELSE 2 END)::smallint,
            FALSE, TRUE,
            'Owner'::varchar(30),
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            lower(fp."ID"::text), NULL::timestamptz
        FROM __mj_bizappscommunity."ForumPost" AS fp
        WHERE fp."Status" IN ('Published', 'Answered', 'Resolved', 'Archived')

        UNION ALL

        SELECT
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            fp."ID", lower(fp."ID"::text),
            'Space'::varchar(50), f."SpaceID",
            TRUE, FALSE, FALSE, FALSE,
            (CASE WHEN fp."VisibilityBand" = 'Team' OR f."VisibilityBand" = 'Team' THEN 1 ELSE 2 END)::smallint,
            FALSE, TRUE,
            'Owner'::varchar(30),
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            lower(fp."ID"::text), NULL::timestamptz
        FROM __mj_bizappscommunity."ForumPost" AS fp
        INNER JOIN __mj_bizappscommunity."Forum" AS f ON f."ID" = fp."ForumID"
        WHERE fp."Status" IN ('Published', 'Answered', 'Resolved', 'Archived')
          AND f."InheritsSpaceMembers" IS TRUE
          AND f."VisibilityBand" <> 'PrivateForum'
          AND f."SpaceID" IS NOT NULL

        UNION ALL

        SELECT
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            fp."ID", lower(fp."ID"::text),
            'Public'::varchar(50), NULL::uuid,
            TRUE, FALSE, FALSE, FALSE,
            3::smallint, FALSE, TRUE,
            'Owner'::varchar(30),
            'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
            lower(fp."ID"::text), NULL::timestamptz
        FROM __mj_bizappscommunity."ForumPost" AS fp
        INNER JOIN __mj_bizappscommunity."Forum" AS f ON f."ID" = fp."ForumID"
        WHERE fp."Status" IN ('Published', 'Answered', 'Resolved', 'Archived')
          AND fp."VisibilityBand" = 'Shared'
          AND f."VisibilityBand" = 'Shared'
          AND f."AnonymousReadMode" = 'Full Read'
    ) AS u
    GROUP BY u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID", u."SourceKind", u."SourceEntityID", u."SourceRecordKey";

    -- 4d. Atomic model flip AFTER backfill completes
    UPDATE "__mj"."Entity"
       SET "HasContainmentClosure" = TRUE
     WHERE "ID" = '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid;

    UPDATE "__mj"."Entity"
       SET "RecordAccessModel" = 'RecordGrant'
     WHERE "ID" IN (
         '27BCE338-2AB8-452F-A645-693AA04814AD'::uuid,
         '1F13A4D7-A3BE-4DE1-9E4C-C65CCEA9CF61'::uuid,
         'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'::uuid,
         '4EF61E74-5D87-4F3C-8BE2-B3AB9F880D1A'::uuid,
         '837352F3-61A4-49C3-A9AE-C00575BB3338'::uuid,
         'A6D25850-AF7E-4A45-AD38-987C6C73D296'::uuid,
         '87537743-EC80-477C-8246-C590A01C47CD'::uuid,
         'BB3D6BF2-3185-46E2-8AE2-6AE272542BC8'::uuid,
         '47B526D9-2919-4104-9461-F1A1E906233E'::uuid,
         '859A20E1-B08C-47FF-B45F-8A696181E311'::uuid,
         '515F5E8E-6260-4AB1-9609-BBD19316E2C7'::uuid,
         '7CC91C1A-75A6-47ED-AAF1-2D8872D4D367'::uuid,
         'FE0569D0-425E-4D60-9978-B931DB4681CD'::uuid,
         'D41BD167-4548-4608-A40A-90074161B387'::uuid,
         'D3D8AC88-6421-414D-8DB9-24AE78D213B9'::uuid,
         '83CA1249-F6F3-4FB7-8D9A-CC008B9E190F'::uuid,
         '863C68E4-D58A-465F-97DE-098400DD851E'::uuid
     );
END $$;

-- 4e. Update RowLevelSecurityFilter rows to Native / Native BEFORE dropping fnCommunityForumAccess

INSERT INTO "__mj"."RowLevelSecurityFilter"
    ("ID", "Name", "Description", "FilterText", "PlatformVariants")
VALUES
    ('C8A17400-4E12-4B8F-9A10-100000000001'::uuid, 'Community: Visible Forums', 'Native RecordAccessGrant RLS filter for MJ_BizApps_Community: Forums (Forum/Space principals, Public broadcast, and ParentForumID Containment closure; retires fnCommunityForumAccess).', '([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())))', '{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}')
ON CONFLICT ("ID") DO UPDATE SET
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "FilterText" = EXCLUDED."FilterText",
    "PlatformVariants" = EXCLUDED."PlatformVariants";
INSERT INTO "__mj"."RowLevelSecurityFilter"
    ("ID", "Name", "Description", "FilterText", "PlatformVariants")
VALUES
    ('C8A17400-4E12-4B8F-9A10-100000000002'::uuid, 'Community: Visible Forum Posts', 'Native RecordAccessGrant RLS filter for MJ_BizApps_Community: Forum Posts (Author ownership, moderation queue Tier 0, published VisibilityBand grants, and Forum Containment inheritance; retires fnCommunityForumAccess).', '([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([Status] IN (N''Published'', N''Answered'', N''Resolved'', N''Archived'') AND [VisibilityBand] = N''Shared'' AND ([ForumID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ForumID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())))) OR ([Status] IN (N''Published'', N''Answered'', N''Resolved'', N''Archived'') AND [VisibilityBand] = N''Team'' AND ([ForumID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND [uep].[MaxVisibilityTier] <= 1 AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ForumID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND [uep].[MaxVisibilityTier] <= 1 AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())))))', '{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"Status\" IN (''Published'', ''Answered'', ''Resolved'', ''Archived'') AND \"VisibilityBand\" = ''Shared'' AND (\"ForumID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ForumID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())))) OR (\"Status\" IN (''Published'', ''Answered'', ''Resolved'', ''Archived'') AND \"VisibilityBand\" = ''Team'' AND (\"ForumID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND uep.\"MaxVisibilityTier\" <= 1 AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ForumID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND uep.\"MaxVisibilityTier\" <= 1 AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}')
ON CONFLICT ("ID") DO UPDATE SET
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "FilterText" = EXCLUDED."FilterText",
    "PlatformVariants" = EXCLUDED."PlatformVariants";
INSERT INTO "__mj"."RowLevelSecurityFilter"
    ("ID", "Name", "Description", "FilterText", "PlatformVariants")
VALUES
    ('C8A17400-4E12-4B8F-9A10-100000000003'::uuid, 'Community: Visible Forum Post Children', 'Native RecordAccessGrant RLS filter for ForumPost child rows (tags, reactions, attachments, flags) inheriting via PostID.', '([PostID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [PostID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))', '{"FilterText":{"postgresql":"(\"PostID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"PostID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}')
ON CONFLICT ("ID") DO UPDATE SET
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "FilterText" = EXCLUDED."FilterText",
    "PlatformVariants" = EXCLUDED."PlatformVariants";
INSERT INTO "__mj"."RowLevelSecurityFilter"
    ("ID", "Name", "Description", "FilterText", "PlatformVariants")
VALUES
    ('C8A17400-4E12-4B8F-9A10-100000000004'::uuid, 'Community: Visible Forum Interactive Sessions', 'Native RecordAccessGrant RLS filter for ForumInteractiveSession rows inheriting from parent ForumInteractivePost/ForumPost via InteractivePostID.', '([InteractivePostID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''515F5E8E-6260-4AB1-9609-BBD19316E2C7'') AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [InteractivePostID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''515F5E8E-6260-4AB1-9609-BBD19316E2C7'') AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))', '{"FilterText":{"postgresql":"(\"InteractivePostID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''515F5E8E-6260-4AB1-9609-BBD19316E2C7'') AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"InteractivePostID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''515F5E8E-6260-4AB1-9609-BBD19316E2C7'') AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}')
ON CONFLICT ("ID") DO UPDATE SET
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "FilterText" = EXCLUDED."FilterText",
    "PlatformVariants" = EXCLUDED."PlatformVariants";
INSERT INTO "__mj"."RowLevelSecurityFilter"
    ("ID", "Name", "Description", "FilterText", "PlatformVariants")
VALUES
    ('C8A17400-4E12-4B8F-9A10-100000000005'::uuid, 'Community: Visible Forum Idea Allocations', 'Native RecordAccessGrant RLS filter for ForumIdeaAllocation rows inheriting from parent ForumIdeaPost/ForumPost via IdeaPostID.', '([IdeaPostID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''A6D25850-AF7E-4A45-AD38-987C6C73D296'') AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [IdeaPostID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''A6D25850-AF7E-4A45-AD38-987C6C73D296'') AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))', '{"FilterText":{"postgresql":"(\"IdeaPostID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''A6D25850-AF7E-4A45-AD38-987C6C73D296'') AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"IdeaPostID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''A6D25850-AF7E-4A45-AD38-987C6C73D296'') AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}')
ON CONFLICT ("ID") DO UPDATE SET
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "FilterText" = EXCLUDED."FilterText",
    "PlatformVariants" = EXCLUDED."PlatformVariants";

-- -----------------------------------------------------------------------------
-- 5. Retire legacy TVF fnCommunityForumAccess (strictly AFTER RLS filter cutover)
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS __mj_bizappscommunity."fnCommunityForumAccess"(UUID);
