-- =============================================================================
-- BizApps Community v0.2.x — Record Access Slice 6A: MaintainClosure on
-- Forum.ParentForumID, ForumMember -> PrincipalGroupMember, Forum/ForumPost
-- RecordAccessGrant Triggers, Atomic Backfill-Before-Flip, Native RLS Cutover,
-- and Clean Retirement of fnCommunityForumAccess
-- =============================================================================
-- Plan: plans/mj-core-record-access-framework.md (Sections 6.1, 6.4, 7 Slice 6)
--
-- Ordering invariant:
--   1. Least-privilege SELECT grants for [mj_rls_trigger_exec].
--   2. Hierarchy closure, PrincipalGroupMember, and RecordAccessGrant triggers.
--   3. Upsert EntityAccessPolicy & EntityField MaintainClosure metadata.
--   4. Atomic backfill of closures, PrincipalGroupMember, and RecordAccessGrant
--      BEFORE flipping Entity.HasContainmentClosure = 1 and
--      Entity.RecordAccessModel = N'RecordGrant'.
--   5. Update RowLevelSecurityFilter rows to Native / Native predicates BEFORE
--      dropping fnCommunityForumAccess.
--   6. DROP FUNCTION [${flyway:defaultSchema}].[fnCommunityForumAccess].
-- =============================================================================

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

-- -----------------------------------------------------------------------------
-- 1. Least-privilege SELECT grants for [mj_rls_trigger_exec] on source tables
-- -----------------------------------------------------------------------------
GRANT SELECT ON [${flyway:defaultSchema}].[Forum] TO [mj_rls_trigger_exec];
GRANT SELECT ON [${flyway:defaultSchema}].[ForumMember] TO [mj_rls_trigger_exec];
GRANT SELECT ON [${flyway:defaultSchema}].[ForumRoleType] TO [mj_rls_trigger_exec];
GRANT SELECT ON [${flyway:defaultSchema}].[ForumPost] TO [mj_rls_trigger_exec];
GO

-- -----------------------------------------------------------------------------
-- 2a. Trigger: Forum (ParentForumID) -> RecordHierarchyClosure (Containment)
-- -----------------------------------------------------------------------------
SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO
CREATE OR ALTER TRIGGER [${flyway:defaultSchema}].[trgForum_ParentForumID_HierarchyClosure]
ON [${flyway:defaultSchema}].[Forum]
WITH EXECUTE AS N'mj_rls_trigger_exec'
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM inserted) AND NOT EXISTS (SELECT 1 FROM deleted)
        RETURN;

    IF EXISTS (SELECT 1 FROM inserted AS i WHERE i.[ID] = i.[ParentForumID])
        THROW 50001, N'Hierarchy cycle detected in MJ_BizApps_Community: Forums (ParentForumID): a record cannot be its own ancestor.', 1;

    DECLARE @IsUpdate BIT = CASE WHEN EXISTS (SELECT 1 FROM inserted) AND EXISTS (SELECT 1 FROM deleted) THEN 1 ELSE 0 END;
    IF @IsUpdate = 1 AND NOT UPDATE([ParentForumID])
        RETURN;

    DECLARE @LockRes INT;
    EXEC @LockRes = sp_getapplock
        @Resource = N'MJ_RHC:27BCE338-2AB8-452F-A645-693AA04814AD:Containment',
        @LockMode = 'Exclusive',
        @LockOwner = 'Transaction',
        @LockTimeout = 30000;
    IF @LockRes < 0
        THROW 50002, N'Failed to acquire hierarchy closure lock for MJ_BizApps_Community: Forums.', 1;

    DECLARE @Walk TABLE (
        AncestorUUID   UNIQUEIDENTIFIER NOT NULL,
        DescendantUUID UNIQUEIDENTIFIER NOT NULL,
        Depth          INT NOT NULL,
        IsCycle        BIT NOT NULL
    );

    ;WITH ForumWalk AS (
        SELECT f.[ID] AS AncestorUUID, f.[ID] AS DescendantUUID, 0 AS Depth,
               CASE WHEN f.[ParentForumID] = f.[ID] THEN 1 ELSE 0 END AS IsCycle
        FROM [${flyway:defaultSchema}].[Forum] AS f
        UNION ALL
        SELECT w.AncestorUUID, ch.[ID], w.Depth + 1,
               CASE WHEN ch.[ID] = w.AncestorUUID THEN 1 ELSE 0 END
        FROM ForumWalk AS w
        INNER JOIN [${flyway:defaultSchema}].[Forum] AS ch
            ON ch.[ParentForumID] = w.DescendantUUID
        WHERE w.Depth < 33 AND w.IsCycle = 0
    )
    INSERT INTO @Walk (AncestorUUID, DescendantUUID, Depth, IsCycle)
    SELECT AncestorUUID, DescendantUUID, Depth, IsCycle
    FROM ForumWalk
    OPTION (MAXRECURSION 100);

    IF EXISTS (SELECT 1 FROM @Walk WHERE IsCycle = 1 OR Depth > 32)
        THROW 50001, N'Hierarchy integrity violation in MJ_BizApps_Community: Forums (ParentForumID): cycle or depth > 32 detected.', 1;

    DELETE FROM [${mjSchema}].[RecordHierarchyClosure]
    WHERE [EntityID] = '27BCE338-2AB8-452F-A645-693AA04814AD'
      AND [InheritanceScope] = N'Containment';

    INSERT INTO [${mjSchema}].[RecordHierarchyClosure]
        ([EntityID], [AncestorUUID], [DescendantUUID], [AncestorKey], [DescendantKey], [Depth], [InheritanceScope])
    SELECT
        '27BCE338-2AB8-452F-A645-693AA04814AD',
        w.AncestorUUID, w.DescendantUUID,
        LOWER(CONVERT(NVARCHAR(36), w.AncestorUUID)),
        LOWER(CONVERT(NVARCHAR(36), w.DescendantUUID)),
        w.Depth, N'Containment'
    FROM @Walk AS w
    WHERE w.IsCycle = 0 AND w.Depth <= 32;
END;
GO

-- -----------------------------------------------------------------------------
-- 2b. Trigger: ForumMember & ForumRoleType -> PrincipalGroupMember (Forum)
-- -----------------------------------------------------------------------------
SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO
CREATE OR ALTER TRIGGER [${flyway:defaultSchema}].[trgForumMember_ProjectPrincipalGroupMember]
ON [${flyway:defaultSchema}].[ForumMember]
WITH EXECUTE AS N'mj_rls_trigger_exec'
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM inserted) AND NOT EXISTS (SELECT 1 FROM deleted)
        RETURN;

    IF EXISTS (SELECT 1 FROM inserted) AND EXISTS (SELECT 1 FROM deleted)
    BEGIN
        IF NOT (UPDATE([ID]) OR UPDATE([ForumID]) OR UPDATE([UserID]) OR UPDATE([ForumRoleTypeID]) OR UPDATE([Status]))
            RETURN;
    END;

    DECLARE @AffectedKeys TABLE (SourceKey NVARCHAR(250) NOT NULL PRIMARY KEY);
    INSERT INTO @AffectedKeys (SourceKey)
    SELECT DISTINCT LOWER(CONVERT(NVARCHAR(36), src.[ID]))
    FROM (SELECT [ID] FROM deleted UNION ALL SELECT [ID] FROM inserted) AS src;

    DELETE pgm
    FROM [${mjSchema}].[PrincipalGroupMember] AS pgm
    INNER JOIN @AffectedKeys AS ak ON pgm.[SourceRecordKey] = ak.SourceKey
    WHERE pgm.[SourceEntityID] = 'E16910A4-D686-467C-9F0F-2592EA4C0BDF'
      AND pgm.[PrincipalType] = N'Forum';

    IF EXISTS (SELECT 1 FROM inserted)
    BEGIN
        INSERT INTO [${mjSchema}].[PrincipalGroupMember]
            ([PrincipalType], [PrincipalID], [PrincipalHierarchyEntityID], [PrincipalHierarchyScope],
             [MemberType], [MemberID], [TierLevel], [SourceEntityID], [SourceRecordKey], [IsActive], [ExpiresAt])
        SELECT
            CAST(N'Forum' AS NVARCHAR(50)),
            i.[ForumID],
            CAST('27BCE338-2AB8-452F-A645-693AA04814AD' AS UNIQUEIDENTIFIER),
            CAST(N'Containment' AS NVARCHAR(30)),
            CAST(N'User' AS NVARCHAR(20)),
            i.[UserID],
            CAST(CASE WHEN fr.[CanModerateQueue] = 1 THEN 0 ELSE 1 END AS TINYINT),
            CAST('E16910A4-D686-467C-9F0F-2592EA4C0BDF' AS UNIQUEIDENTIFIER),
            LOWER(CONVERT(NVARCHAR(36), i.[ID])),
            CAST(1 AS BIT),
            CAST(NULL AS DATETIMEOFFSET(7))
        FROM inserted AS i
        INNER JOIN [${flyway:defaultSchema}].[ForumRoleType] AS fr ON fr.[ID] = i.[ForumRoleTypeID]
        WHERE i.[Status] = N'Active'
          AND i.[UserID] <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008';
    END;
END;
GO

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO
CREATE OR ALTER TRIGGER [${flyway:defaultSchema}].[trgForumRoleType_RefreshPrincipalGroupMember]
ON [${flyway:defaultSchema}].[ForumRoleType]
WITH EXECUTE AS N'mj_rls_trigger_exec'
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT UPDATE([CanModerateQueue])
        RETURN;

    UPDATE pgm
       SET pgm.[TierLevel] = CAST(CASE WHEN i.[CanModerateQueue] = 1 THEN 0 ELSE 1 END AS TINYINT)
      FROM [${mjSchema}].[PrincipalGroupMember] AS pgm
      INNER JOIN [${flyway:defaultSchema}].[ForumMember] AS fm
          ON LOWER(CONVERT(NVARCHAR(36), fm.[ID])) = pgm.[SourceRecordKey]
      INNER JOIN inserted AS i ON i.[ID] = fm.[ForumRoleTypeID]
     WHERE pgm.[SourceEntityID] = 'E16910A4-D686-467C-9F0F-2592EA4C0BDF'
       AND pgm.[PrincipalType] = N'Forum';
END;
GO

-- -----------------------------------------------------------------------------
-- 2c. Trigger: Forum -> RecordAccessGrant (Forum + Space + Public broadcast)
-- -----------------------------------------------------------------------------
SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO
CREATE OR ALTER TRIGGER [${flyway:defaultSchema}].[trgForum_ProjectEntityAccessPolicy]
ON [${flyway:defaultSchema}].[Forum]
WITH EXECUTE AS N'mj_rls_trigger_exec'
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM inserted) AND NOT EXISTS (SELECT 1 FROM deleted)
        RETURN;

    IF EXISTS (SELECT 1 FROM inserted) AND EXISTS (SELECT 1 FROM deleted)
    BEGIN
        IF NOT (UPDATE([ID]) OR UPDATE([SpaceID]) OR UPDATE([VisibilityBand]) OR UPDATE([InheritsSpaceMembers]) OR UPDATE([AnonymousReadMode]))
            RETURN;
    END;

    DECLARE @AffectedForums TABLE (ID UNIQUEIDENTIFIER NOT NULL PRIMARY KEY);
    INSERT INTO @AffectedForums (ID)
    SELECT DISTINCT src.[ID]
    FROM (SELECT [ID] FROM deleted UNION ALL SELECT [ID] FROM inserted) AS src;

    DECLARE @AffectedKeys TABLE (SourceKey NVARCHAR(250) NOT NULL PRIMARY KEY);
    INSERT INTO @AffectedKeys (SourceKey)
    SELECT LOWER(CONVERT(NVARCHAR(36), af.ID))
    FROM @AffectedForums AS af;

    DELETE rag
    FROM [${mjSchema}].[RecordAccessGrant] AS rag
    INNER JOIN @AffectedKeys AS ak ON rag.[SourceRecordKey] = ak.SourceKey
    WHERE rag.[SourceEntityID] = '27BCE338-2AB8-452F-A645-693AA04814AD'
      AND rag.[SourceKind] = N'Owner';

    IF EXISTS (SELECT 1 FROM inserted)
    BEGIN
        INSERT INTO [${mjSchema}].[RecordAccessGrant]
            ([EntityID], [RecordUUID], [RecordKey], [PrincipalType], [PrincipalID],
             [CanRead], [CanUpdate], [CanDelete], [CanShare],
             [MaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
             [SourceKind], [SourceEntityID], [SourceRecordKey], [ExpiresAt])
        SELECT
            u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID],
            CAST(MAX(CAST(u.[CanRead] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[CanUpdate] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[CanDelete] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[CanShare] AS TINYINT)) AS BIT),
            CAST(MAX(u.[MaxVisibilityTier]) AS TINYINT),
            CAST(MAX(CAST(u.[InheritUpHierarchy] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[PropagatesToLinked] AS TINYINT)) AS BIT),
            u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey], MAX(u.[ExpiresAt])
        FROM (
            -- Direct Forum membership principal
            SELECT
                CAST('27BCE338-2AB8-452F-A645-693AA04814AD' AS UNIQUEIDENTIFIER) AS [EntityID],
                i.[ID] AS [RecordUUID], LOWER(CONVERT(NVARCHAR(36), i.[ID])) AS [RecordKey],
                CAST(N'Forum' AS NVARCHAR(50)) AS [PrincipalType], i.[ID] AS [PrincipalID],
                CAST(1 AS BIT) AS [CanRead], CAST(1 AS BIT) AS [CanUpdate], CAST(0 AS BIT) AS [CanDelete], CAST(0 AS BIT) AS [CanShare],
                CAST(CASE i.[VisibilityBand] WHEN N'PrivateForum' THEN 1 WHEN N'Team' THEN 1 ELSE 2 END AS TINYINT) AS [MaxVisibilityTier],
                CAST(0 AS BIT) AS [InheritUpHierarchy], CAST(1 AS BIT) AS [PropagatesToLinked],
                CAST(N'Owner' AS NVARCHAR(30)) AS [SourceKind],
                CAST('27BCE338-2AB8-452F-A645-693AA04814AD' AS UNIQUEIDENTIFIER) AS [SourceEntityID],
                LOWER(CONVERT(NVARCHAR(36), i.[ID])) AS [SourceRecordKey],
                CAST(NULL AS DATETIMEOFFSET(7)) AS [ExpiresAt]
            FROM inserted AS i

            UNION ALL

            -- Inherited Space membership (Shared=2, Team=1; excluded on PrivateForum)
            SELECT
                CAST('27BCE338-2AB8-452F-A645-693AA04814AD' AS UNIQUEIDENTIFIER),
                i.[ID], LOWER(CONVERT(NVARCHAR(36), i.[ID])),
                CAST(N'Space' AS NVARCHAR(50)), i.[SpaceID],
                CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(CASE i.[VisibilityBand] WHEN N'Team' THEN 1 ELSE 2 END AS TINYINT),
                CAST(0 AS BIT), CAST(1 AS BIT),
                CAST(N'Owner' AS NVARCHAR(30)),
                CAST('27BCE338-2AB8-452F-A645-693AA04814AD' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), i.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
            FROM inserted AS i
            WHERE i.[InheritsSpaceMembers] = 1
              AND i.[VisibilityBand] <> N'PrivateForum'
              AND i.[SpaceID] IS NOT NULL

            UNION ALL

            -- Full Read anonymous/public broadcast (Shared forums only; excludes PrivateForum and Team)
            SELECT
                CAST('27BCE338-2AB8-452F-A645-693AA04814AD' AS UNIQUEIDENTIFIER),
                i.[ID], LOWER(CONVERT(NVARCHAR(36), i.[ID])),
                CAST(N'Public' AS NVARCHAR(50)), CAST(NULL AS UNIQUEIDENTIFIER),
                CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(3 AS TINYINT),
                CAST(0 AS BIT), CAST(1 AS BIT),
                CAST(N'Owner' AS NVARCHAR(30)),
                CAST('27BCE338-2AB8-452F-A645-693AA04814AD' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), i.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
            FROM inserted AS i
            WHERE i.[AnonymousReadMode] = N'Full Read'
              AND i.[VisibilityBand] = N'Shared'
        ) AS u
        GROUP BY u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID], u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey];
    END;

    -- Cascade-refresh child ForumPost Space/Public grants whenever Forum visibility, Space, or anonymous mode changes (or on DELETE)
    DECLARE @AffectedPosts TABLE (ID UNIQUEIDENTIFIER NOT NULL PRIMARY KEY);
    INSERT INTO @AffectedPosts (ID)
    SELECT fp.[ID]
    FROM [${flyway:defaultSchema}].[ForumPost] AS fp
    INNER JOIN @AffectedForums AS af ON af.ID = fp.[ForumID];

    IF EXISTS (SELECT 1 FROM @AffectedPosts)
    BEGIN
        DELETE rag
        FROM [${mjSchema}].[RecordAccessGrant] AS rag
        INNER JOIN @AffectedPosts AS ap ON rag.[SourceRecordKey] = LOWER(CONVERT(NVARCHAR(36), ap.ID))
        WHERE rag.[EntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'
          AND rag.[SourceEntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'
          AND rag.[SourceKind] = N'Owner'
          AND rag.[PrincipalType] IN (N'Space', N'Public');

        IF EXISTS (SELECT 1 FROM inserted)
        BEGIN
            INSERT INTO [${mjSchema}].[RecordAccessGrant]
                ([EntityID], [RecordUUID], [RecordKey], [PrincipalType], [PrincipalID],
                 [CanRead], [CanUpdate], [CanDelete], [CanShare],
                 [MaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
                 [SourceKind], [SourceEntityID], [SourceRecordKey], [ExpiresAt])
            SELECT
                u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID],
                CAST(MAX(CAST(u.[CanRead] AS TINYINT)) AS BIT),
                CAST(MAX(CAST(u.[CanUpdate] AS TINYINT)) AS BIT),
                CAST(MAX(CAST(u.[CanDelete] AS TINYINT)) AS BIT),
                CAST(MAX(CAST(u.[CanShare] AS TINYINT)) AS BIT),
                CAST(MAX(u.[MaxVisibilityTier]) AS TINYINT),
                CAST(MAX(CAST(u.[InheritUpHierarchy] AS TINYINT)) AS BIT),
                CAST(MAX(CAST(u.[PropagatesToLinked] AS TINYINT)) AS BIT),
                u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey], MAX(u.[ExpiresAt])
            FROM (
                SELECT
                    CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER) AS [EntityID],
                    fp.[ID] AS [RecordUUID], LOWER(CONVERT(NVARCHAR(36), fp.[ID])) AS [RecordKey],
                    CAST(N'Space' AS NVARCHAR(50)) AS [PrincipalType], f.[SpaceID] AS [PrincipalID],
                    CAST(1 AS BIT) AS [CanRead], CAST(0 AS BIT) AS [CanUpdate], CAST(0 AS BIT) AS [CanDelete], CAST(0 AS BIT) AS [CanShare],
                    CAST(CASE WHEN fp.[VisibilityBand] = N'Team' OR f.[VisibilityBand] = N'Team' THEN 1 ELSE 2 END AS TINYINT) AS [MaxVisibilityTier],
                    CAST(0 AS BIT) AS [InheritUpHierarchy], CAST(1 AS BIT) AS [PropagatesToLinked],
                    CAST(N'Owner' AS NVARCHAR(30)) AS [SourceKind],
                    CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER) AS [SourceEntityID],
                    LOWER(CONVERT(NVARCHAR(36), fp.[ID])) AS [SourceRecordKey], CAST(NULL AS DATETIMEOFFSET(7)) AS [ExpiresAt]
                FROM [${flyway:defaultSchema}].[ForumPost] AS fp
                INNER JOIN inserted AS f ON f.[ID] = fp.[ForumID]
                WHERE fp.[Status] IN (N'Published', N'Answered', N'Resolved', N'Archived')
                  AND f.[InheritsSpaceMembers] = 1
                  AND f.[VisibilityBand] <> N'PrivateForum'
                  AND f.[SpaceID] IS NOT NULL

                UNION ALL

                SELECT
                    CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
                    fp.[ID], LOWER(CONVERT(NVARCHAR(36), fp.[ID])),
                    CAST(N'Public' AS NVARCHAR(50)), CAST(NULL AS UNIQUEIDENTIFIER),
                    CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                    CAST(3 AS TINYINT), CAST(0 AS BIT), CAST(1 AS BIT),
                    CAST(N'Owner' AS NVARCHAR(30)),
                    CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
                    LOWER(CONVERT(NVARCHAR(36), fp.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
                FROM [${flyway:defaultSchema}].[ForumPost] AS fp
                INNER JOIN inserted AS f ON f.[ID] = fp.[ForumID]
                WHERE fp.[Status] IN (N'Published', N'Answered', N'Resolved', N'Archived')
                  AND fp.[VisibilityBand] = N'Shared'
                  AND f.[VisibilityBand] = N'Shared'
                  AND f.[AnonymousReadMode] = N'Full Read'
            ) AS u
            GROUP BY u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID], u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey];
        END;
    END;
END;
GO

-- -----------------------------------------------------------------------------
-- 2d. Trigger: ForumPost -> RecordAccessGrant (Author + Forum + Moderation Queue)
-- -----------------------------------------------------------------------------
SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO
CREATE OR ALTER TRIGGER [${flyway:defaultSchema}].[trgForumPost_ProjectEntityAccessPolicy]
ON [${flyway:defaultSchema}].[ForumPost]
WITH EXECUTE AS N'mj_rls_trigger_exec'
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM inserted) AND NOT EXISTS (SELECT 1 FROM deleted)
        RETURN;

    IF EXISTS (SELECT 1 FROM inserted) AND EXISTS (SELECT 1 FROM deleted)
    BEGIN
        IF NOT (UPDATE([ID]) OR UPDATE([ForumID]) OR UPDATE([AuthorUserID]) OR UPDATE([VisibilityBand]) OR UPDATE([Status]))
            RETURN;
    END;

    DECLARE @AffectedKeys TABLE (SourceKey NVARCHAR(250) NOT NULL PRIMARY KEY);
    INSERT INTO @AffectedKeys (SourceKey)
    SELECT DISTINCT LOWER(CONVERT(NVARCHAR(36), src.[ID]))
    FROM (SELECT [ID] FROM deleted UNION ALL SELECT [ID] FROM inserted) AS src;

    DELETE rag
    FROM [${mjSchema}].[RecordAccessGrant] AS rag
    INNER JOIN @AffectedKeys AS ak ON rag.[SourceRecordKey] = ak.SourceKey
    WHERE rag.[SourceEntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375'
      AND rag.[SourceKind] = N'Owner';

    IF EXISTS (SELECT 1 FROM inserted)
    BEGIN
        INSERT INTO [${mjSchema}].[RecordAccessGrant]
            ([EntityID], [RecordUUID], [RecordKey], [PrincipalType], [PrincipalID],
             [CanRead], [CanUpdate], [CanDelete], [CanShare],
             [MaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
             [SourceKind], [SourceEntityID], [SourceRecordKey], [ExpiresAt])
        SELECT
            u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID],
            CAST(MAX(CAST(u.[CanRead] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[CanUpdate] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[CanDelete] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[CanShare] AS TINYINT)) AS BIT),
            CAST(MAX(u.[MaxVisibilityTier]) AS TINYINT),
            CAST(MAX(CAST(u.[InheritUpHierarchy] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[PropagatesToLinked] AS TINYINT)) AS BIT),
            u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey], MAX(u.[ExpiresAt])
        FROM (
            -- Author direct ownership (always sees own drafts/pending/published posts)
            SELECT
                CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER) AS [EntityID],
                i.[ID] AS [RecordUUID], LOWER(CONVERT(NVARCHAR(36), i.[ID])) AS [RecordKey],
                CAST(N'User' AS NVARCHAR(50)) AS [PrincipalType], i.[AuthorUserID] AS [PrincipalID],
                CAST(1 AS BIT) AS [CanRead], CAST(1 AS BIT) AS [CanUpdate], CAST(1 AS BIT) AS [CanDelete], CAST(1 AS BIT) AS [CanShare],
                CAST(0 AS TINYINT) AS [MaxVisibilityTier], CAST(0 AS BIT) AS [InheritUpHierarchy], CAST(1 AS BIT) AS [PropagatesToLinked],
                CAST(N'Owner' AS NVARCHAR(30)) AS [SourceKind],
                CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER) AS [SourceEntityID],
                LOWER(CONVERT(NVARCHAR(36), i.[ID])) AS [SourceRecordKey],
                CAST(NULL AS DATETIMEOFFSET(7)) AS [ExpiresAt]
            FROM inserted AS i
            WHERE i.[AuthorUserID] IS NOT NULL

            UNION ALL

            -- Moderation queue visibility (Tier 0 -> only Forum moderators with CanModerateQueue = 1)
            SELECT
                CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
                i.[ID], LOWER(CONVERT(NVARCHAR(36), i.[ID])),
                CAST(N'Forum' AS NVARCHAR(50)), i.[ForumID],
                CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(0 AS TINYINT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(N'Owner' AS NVARCHAR(30)),
                CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), i.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
            FROM inserted AS i
            WHERE i.[Status] NOT IN (N'Published', N'Answered', N'Resolved', N'Archived')

            UNION ALL

            -- Published post visibility for Forum members (Team=1, Shared=2)
            SELECT
                CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
                i.[ID], LOWER(CONVERT(NVARCHAR(36), i.[ID])),
                CAST(N'Forum' AS NVARCHAR(50)), i.[ForumID],
                CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(CASE i.[VisibilityBand] WHEN N'Team' THEN 1 ELSE 2 END AS TINYINT),
                CAST(0 AS BIT), CAST(1 AS BIT),
                CAST(N'Owner' AS NVARCHAR(30)),
                CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), i.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
            FROM inserted AS i
            WHERE i.[Status] IN (N'Published', N'Answered', N'Resolved', N'Archived')

            UNION ALL

            -- Published post visibility for inherited Space members
            SELECT
                CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
                i.[ID], LOWER(CONVERT(NVARCHAR(36), i.[ID])),
                CAST(N'Space' AS NVARCHAR(50)), f.[SpaceID],
                CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(CASE WHEN i.[VisibilityBand] = N'Team' OR f.[VisibilityBand] = N'Team' THEN 1 ELSE 2 END AS TINYINT),
                CAST(0 AS BIT), CAST(1 AS BIT),
                CAST(N'Owner' AS NVARCHAR(30)),
                CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), i.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
            FROM inserted AS i
            INNER JOIN [${flyway:defaultSchema}].[Forum] AS f ON f.[ID] = i.[ForumID]
            WHERE i.[Status] IN (N'Published', N'Answered', N'Resolved', N'Archived')
              AND f.[InheritsSpaceMembers] = 1
              AND f.[VisibilityBand] <> N'PrivateForum'
              AND f.[SpaceID] IS NOT NULL

            UNION ALL

            -- Published Shared posts on Full Read Forums -> Public broadcast
            SELECT
                CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
                i.[ID], LOWER(CONVERT(NVARCHAR(36), i.[ID])),
                CAST(N'Public' AS NVARCHAR(50)), CAST(NULL AS UNIQUEIDENTIFIER),
                CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(3 AS TINYINT), CAST(0 AS BIT), CAST(1 AS BIT),
                CAST(N'Owner' AS NVARCHAR(30)),
                CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), i.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
            FROM inserted AS i
            INNER JOIN [${flyway:defaultSchema}].[Forum] AS f ON f.[ID] = i.[ForumID]
            WHERE i.[Status] IN (N'Published', N'Answered', N'Resolved', N'Archived')
              AND i.[VisibilityBand] = N'Shared'
              AND f.[VisibilityBand] = N'Shared'
              AND f.[AnonymousReadMode] = N'Full Read'
        ) AS u
        GROUP BY u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID], u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey];
    END;
END;
GO

-- -----------------------------------------------------------------------------
-- 3. Upsert EntityField MaintainClosure & MJ: Entity Access Policies metadata
-- -----------------------------------------------------------------------------
UPDATE [${mjSchema}].[EntityField]
   SET [Configuration] = N'{"Hierarchy":{"IsHierarchy":true,"MaintainClosure":true,"ClosureInheritanceScope":"Containment","MaxClosureDepth":32}}'
 WHERE [EntityID] = '27BCE338-2AB8-452F-A645-693AA04814AD'
   AND [Name] = N'ParentForumID';

IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = 'F8EB9A81-13E9-4956-A500-591CEC47D483')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = '27BCE338-2AB8-452F-A645-693AA04814AD',
           [Name] = N'Community: Forum Direct Membership',
           [Description] = N'Grants explicit active ForumMember principals (projected into PrincipalGroupMember with PrincipalType = ''Forum'') access on the Forum.',
           [PolicyKind] = N'Owner',
           [SourceEntityID] = '27BCE338-2AB8-452F-A645-693AA04814AD',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = N'Forum',
           [PrincipalIDField] = N'ID',
           [VisibilityField] = N'VisibilityBand',
           [VisibilityTierMapJSON] = N'{"PrivateForum":1,"Shared":2,"Team":1}',
           [DefaultMaxVisibilityTier] = 1,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 1,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = NULL,
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = 'F8EB9A81-13E9-4956-A500-591CEC47D483';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [VisibilityField], [VisibilityTierMapJSON],
         [DefaultMaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
         [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('F8EB9A81-13E9-4956-A500-591CEC47D483', '27BCE338-2AB8-452F-A645-693AA04814AD', N'Community: Forum Direct Membership', N'Grants explicit active ForumMember principals (projected into PrincipalGroupMember with PrincipalType = ''Forum'') access on the Forum.', N'Owner',
         '27BCE338-2AB8-452F-A645-693AA04814AD', N'ID', N'Forum',
         N'ID', N'VisibilityBand', N'{"PrivateForum":1,"Shared":2,"Team":1}',
         1, 0, 1,
         1, 1, 0, 0,
         NULL, NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = 'E131444D-FBB7-4B5D-9E67-4F166B0E9BDB')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = '27BCE338-2AB8-452F-A645-693AA04814AD',
           [Name] = N'Community: Forum Inherited Space Membership',
           [Description] = N'Grants Space principal members access to Shared/Team Forums where InheritsSpaceMembers = true, using VisibilityBand tiers (Team=1, Shared=2).',
           [PolicyKind] = N'Owner',
           [SourceEntityID] = '27BCE338-2AB8-452F-A645-693AA04814AD',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = N'Space',
           [PrincipalIDField] = N'SpaceID',
           [VisibilityField] = N'VisibilityBand',
           [VisibilityTierMapJSON] = N'{"Shared":2,"Team":1}',
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 1,
           [CanRead] = 1,
           [CanUpdate] = 0,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = NULL,
           [ConditionRulesJSON] = N'[{"Field":"InheritsSpaceMembers","Op":"=","Values":[true]},{"Field":"VisibilityBand","Op":"<>","Values":["PrivateForum"]}]',
           [IsActive] = 1,
           [Sequence] = 20
     WHERE [ID] = 'E131444D-FBB7-4B5D-9E67-4F166B0E9BDB';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [VisibilityField], [VisibilityTierMapJSON],
         [DefaultMaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
         [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('E131444D-FBB7-4B5D-9E67-4F166B0E9BDB', '27BCE338-2AB8-452F-A645-693AA04814AD', N'Community: Forum Inherited Space Membership', N'Grants Space principal members access to Shared/Team Forums where InheritsSpaceMembers = true, using VisibilityBand tiers (Team=1, Shared=2).', N'Owner',
         '27BCE338-2AB8-452F-A645-693AA04814AD', N'ID', N'Space',
         N'SpaceID', N'VisibilityBand', N'{"Shared":2,"Team":1}',
         2, 0, 1,
         1, 0, 0, 0,
         NULL, N'[{"Field":"InheritsSpaceMembers","Op":"=","Values":[true]},{"Field":"VisibilityBand","Op":"<>","Values":["PrivateForum"]}]', 1, 20);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '406BB7E4-74D0-4CE0-A458-C4E78B5507D7')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = '27BCE338-2AB8-452F-A645-693AA04814AD',
           [Name] = N'Community: Forum Full Read Public Broadcast',
           [Description] = N'Grants Public broadcast read access to Shared Forums configured with AnonymousReadMode = ''Full Read'' (excludes PrivateForum and Team forums).',
           [PolicyKind] = N'Owner',
           [SourceEntityID] = '27BCE338-2AB8-452F-A645-693AA04814AD',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = N'Public',
           [PrincipalIDField] = NULL,
           [VisibilityField] = NULL,
           [VisibilityTierMapJSON] = NULL,
           [DefaultMaxVisibilityTier] = 3,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 1,
           [CanRead] = 1,
           [CanUpdate] = 0,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = NULL,
           [ConditionRulesJSON] = N'[{"Field":"AnonymousReadMode","Op":"=","Values":["Full Read"]},{"Field":"VisibilityBand","Op":"=","Values":["Shared"]}]',
           [IsActive] = 1,
           [Sequence] = 30
     WHERE [ID] = '406BB7E4-74D0-4CE0-A458-C4E78B5507D7';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [VisibilityField], [VisibilityTierMapJSON],
         [DefaultMaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
         [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('406BB7E4-74D0-4CE0-A458-C4E78B5507D7', '27BCE338-2AB8-452F-A645-693AA04814AD', N'Community: Forum Full Read Public Broadcast', N'Grants Public broadcast read access to Shared Forums configured with AnonymousReadMode = ''Full Read'' (excludes PrivateForum and Team forums).', N'Owner',
         '27BCE338-2AB8-452F-A645-693AA04814AD', N'ID', N'Public',
         NULL, NULL, NULL,
         3, 0, 1,
         1, 0, 0, 0,
         NULL, N'[{"Field":"AnonymousReadMode","Op":"=","Values":["Full Read"]},{"Field":"VisibilityBand","Op":"=","Values":["Shared"]}]', 1, 30);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '57DD8D34-0934-49ED-9C36-8681BE82CF63')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = '27BCE338-2AB8-452F-A645-693AA04814AD',
           [Name] = N'Community: Forum Containment Hierarchy',
           [Description] = N'Resolves nested sub-forum access via same-entity Containment closure on Forum.ParentForumID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = '27BCE338-2AB8-452F-A645-693AA04814AD',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [VisibilityField] = NULL,
           [VisibilityTierMapJSON] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 0,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'ParentForumID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 40
     WHERE [ID] = '57DD8D34-0934-49ED-9C36-8681BE82CF63';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [VisibilityField], [VisibilityTierMapJSON],
         [DefaultMaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
         [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('57DD8D34-0934-49ED-9C36-8681BE82CF63', '27BCE338-2AB8-452F-A645-693AA04814AD', N'Community: Forum Containment Hierarchy', N'Resolves nested sub-forum access via same-entity Containment closure on Forum.ParentForumID.', N'ParentInherit',
         '27BCE338-2AB8-452F-A645-693AA04814AD', N'ID', NULL,
         NULL, NULL, NULL,
         2, 0, 0,
         1, 0, 0, 0,
         N'ParentForumID', NULL, 1, 40);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '5F73EC3D-96A7-4FC9-A2EE-0092DEA4139C')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375',
           [Name] = N'Community: ForumPost Author Ownership',
           [Description] = N'Grants full access on a ForumPost to its AuthorUserID (including Draft and PendingModeration states).',
           [PolicyKind] = N'Owner',
           [SourceEntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = N'User',
           [PrincipalIDField] = N'AuthorUserID',
           [VisibilityField] = NULL,
           [VisibilityTierMapJSON] = NULL,
           [DefaultMaxVisibilityTier] = 0,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 1,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 1,
           [CanShare] = 1,
           [ParentEntityField] = NULL,
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = '5F73EC3D-96A7-4FC9-A2EE-0092DEA4139C';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [VisibilityField], [VisibilityTierMapJSON],
         [DefaultMaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
         [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('5F73EC3D-96A7-4FC9-A2EE-0092DEA4139C', 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375', N'Community: ForumPost Author Ownership', N'Grants full access on a ForumPost to its AuthorUserID (including Draft and PendingModeration states).', N'Owner',
         'FAD4D0D0-6B26-4814-A0B8-E61480AC3375', N'ID', N'User',
         N'AuthorUserID', NULL, NULL,
         0, 0, 1,
         1, 1, 1, 1,
         NULL, NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '5EA8BD40-2601-48E9-89D1-078AABCBD437')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375',
           [Name] = N'Community: ForumPost Forum Moderation Queue',
           [Description] = N'Grants Forum moderators (TierLevel = 0 in PrincipalGroupMember) read/update access to non-published ForumPosts in the moderation queue.',
           [PolicyKind] = N'Owner',
           [SourceEntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = N'Forum',
           [PrincipalIDField] = N'ForumID',
           [VisibilityField] = NULL,
           [VisibilityTierMapJSON] = NULL,
           [DefaultMaxVisibilityTier] = 0,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = NULL,
           [ConditionRulesJSON] = N'[{"Field":"Status","Op":"NOT IN","Values":["Published","Answered","Resolved","Archived"]}]',
           [IsActive] = 1,
           [Sequence] = 20
     WHERE [ID] = '5EA8BD40-2601-48E9-89D1-078AABCBD437';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [VisibilityField], [VisibilityTierMapJSON],
         [DefaultMaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
         [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('5EA8BD40-2601-48E9-89D1-078AABCBD437', 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375', N'Community: ForumPost Forum Moderation Queue', N'Grants Forum moderators (TierLevel = 0 in PrincipalGroupMember) read/update access to non-published ForumPosts in the moderation queue.', N'Owner',
         'FAD4D0D0-6B26-4814-A0B8-E61480AC3375', N'ID', N'Forum',
         N'ForumID', NULL, NULL,
         0, 0, 0,
         1, 1, 0, 0,
         NULL, N'[{"Field":"Status","Op":"NOT IN","Values":["Published","Answered","Resolved","Archived"]}]', 1, 20);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '08FFC10D-59A3-4EF7-8C85-37308325C96F')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375',
           [Name] = N'Community: ForumPost Published Forum Access',
           [Description] = N'Grants Forum members read access on Published/Answered/Resolved/Archived ForumPosts respecting VisibilityBand (Team=1, Shared=2).',
           [PolicyKind] = N'Owner',
           [SourceEntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = N'Forum',
           [PrincipalIDField] = N'ForumID',
           [VisibilityField] = N'VisibilityBand',
           [VisibilityTierMapJSON] = N'{"Shared":2,"Team":1}',
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 1,
           [CanRead] = 1,
           [CanUpdate] = 0,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = NULL,
           [ConditionRulesJSON] = N'[{"Field":"Status","Op":"IN","Values":["Published","Answered","Resolved","Archived"]}]',
           [IsActive] = 1,
           [Sequence] = 30
     WHERE [ID] = '08FFC10D-59A3-4EF7-8C85-37308325C96F';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [VisibilityField], [VisibilityTierMapJSON],
         [DefaultMaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
         [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('08FFC10D-59A3-4EF7-8C85-37308325C96F', 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375', N'Community: ForumPost Published Forum Access', N'Grants Forum members read access on Published/Answered/Resolved/Archived ForumPosts respecting VisibilityBand (Team=1, Shared=2).', N'Owner',
         'FAD4D0D0-6B26-4814-A0B8-E61480AC3375', N'ID', N'Forum',
         N'ForumID', N'VisibilityBand', N'{"Shared":2,"Team":1}',
         2, 0, 1,
         1, 0, 0, 0,
         NULL, N'[{"Field":"Status","Op":"IN","Values":["Published","Answered","Resolved","Archived"]}]', 1, 30);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = 'E073BDA1-4915-40A1-B6B1-D2009E86B3A1')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375',
           [Name] = N'Community: ForumPost Inherit Forum',
           [Description] = N'Inherits published ForumPost visibility from the parent Forum via ForumID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = '27BCE338-2AB8-452F-A645-693AA04814AD',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [VisibilityField] = NULL,
           [VisibilityTierMapJSON] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 0,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'ForumID',
           [ConditionRulesJSON] = N'[{"Field":"Status","Op":"IN","Values":["Published","Answered","Resolved","Archived"]}]',
           [IsActive] = 1,
           [Sequence] = 40
     WHERE [ID] = 'E073BDA1-4915-40A1-B6B1-D2009E86B3A1';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [VisibilityField], [VisibilityTierMapJSON],
         [DefaultMaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
         [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('E073BDA1-4915-40A1-B6B1-D2009E86B3A1', 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375', N'Community: ForumPost Inherit Forum', N'Inherits published ForumPost visibility from the parent Forum via ForumID.', N'ParentInherit',
         '27BCE338-2AB8-452F-A645-693AA04814AD', N'ID', NULL,
         NULL, NULL, NULL,
         2, 0, 0,
         1, 0, 0, 0,
         N'ForumID', N'[{"Field":"Status","Op":"IN","Values":["Published","Answered","Resolved","Archived"]}]', 1, 40);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '51BA6FEB-99F0-4C5D-BEA2-E9757D62D55D')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = '7CC91C1A-75A6-47ED-AAF1-2D8872D4D367',
           [Name] = N'Community: ForumPostTag Inherit ForumPost',
           [Description] = N'Inherits record access on ForumPostTag rows from the parent ForumPost via PostID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [VisibilityField] = NULL,
           [VisibilityTierMapJSON] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'PostID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = '51BA6FEB-99F0-4C5D-BEA2-E9757D62D55D';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [VisibilityField], [VisibilityTierMapJSON],
         [DefaultMaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
         [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('51BA6FEB-99F0-4C5D-BEA2-E9757D62D55D', '7CC91C1A-75A6-47ED-AAF1-2D8872D4D367', N'Community: ForumPostTag Inherit ForumPost', N'Inherits record access on ForumPostTag rows from the parent ForumPost via PostID.', N'ParentInherit',
         'FAD4D0D0-6B26-4814-A0B8-E61480AC3375', N'ID', NULL,
         NULL, NULL, NULL,
         2, 0, 0,
         1, 1, 0, 0,
         N'PostID', NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = 'B959E04F-7A2F-41B6-876A-0CCCFE4940C4')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'FE0569D0-425E-4D60-9978-B931DB4681CD',
           [Name] = N'Community: ForumPostReaction Inherit ForumPost',
           [Description] = N'Inherits record access on ForumPostReaction rows from the parent ForumPost via PostID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [VisibilityField] = NULL,
           [VisibilityTierMapJSON] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'PostID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = 'B959E04F-7A2F-41B6-876A-0CCCFE4940C4';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [VisibilityField], [VisibilityTierMapJSON],
         [DefaultMaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
         [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('B959E04F-7A2F-41B6-876A-0CCCFE4940C4', 'FE0569D0-425E-4D60-9978-B931DB4681CD', N'Community: ForumPostReaction Inherit ForumPost', N'Inherits record access on ForumPostReaction rows from the parent ForumPost via PostID.', N'ParentInherit',
         'FAD4D0D0-6B26-4814-A0B8-E61480AC3375', N'ID', NULL,
         NULL, NULL, NULL,
         2, 0, 0,
         1, 1, 0, 0,
         N'PostID', NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '10B6B017-A76C-4B9E-9B59-52458972A3A0')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'D41BD167-4548-4608-A40A-90074161B387',
           [Name] = N'Community: ForumPostAttachment Inherit ForumPost',
           [Description] = N'Inherits record access on ForumPostAttachment rows from the parent ForumPost via PostID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [VisibilityField] = NULL,
           [VisibilityTierMapJSON] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'PostID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = '10B6B017-A76C-4B9E-9B59-52458972A3A0';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [VisibilityField], [VisibilityTierMapJSON],
         [DefaultMaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
         [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('10B6B017-A76C-4B9E-9B59-52458972A3A0', 'D41BD167-4548-4608-A40A-90074161B387', N'Community: ForumPostAttachment Inherit ForumPost', N'Inherits record access on ForumPostAttachment rows from the parent ForumPost via PostID.', N'ParentInherit',
         'FAD4D0D0-6B26-4814-A0B8-E61480AC3375', N'ID', NULL,
         NULL, NULL, NULL,
         2, 0, 0,
         1, 1, 0, 0,
         N'PostID', NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = 'C3C83BEA-377D-4CE2-973A-2B6EDBDD57EA')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'D3D8AC88-6421-414D-8DB9-24AE78D213B9',
           [Name] = N'Community: ForumPostFlag Inherit ForumPost',
           [Description] = N'Inherits record access on ForumPostFlag rows from the parent ForumPost via PostID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [VisibilityField] = NULL,
           [VisibilityTierMapJSON] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'PostID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = 'C3C83BEA-377D-4CE2-973A-2B6EDBDD57EA';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [VisibilityField], [VisibilityTierMapJSON],
         [DefaultMaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
         [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('C3C83BEA-377D-4CE2-973A-2B6EDBDD57EA', 'D3D8AC88-6421-414D-8DB9-24AE78D213B9', N'Community: ForumPostFlag Inherit ForumPost', N'Inherits record access on ForumPostFlag rows from the parent ForumPost via PostID.', N'ParentInherit',
         'FAD4D0D0-6B26-4814-A0B8-E61480AC3375', N'ID', NULL,
         NULL, NULL, NULL,
         2, 0, 0,
         1, 1, 0, 0,
         N'PostID', NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = 'BF5130D9-A6F2-41ED-87E3-D208B9A0385B')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = '83CA1249-F6F3-4FB7-8D9A-CC008B9E190F',
           [Name] = N'Community: ForumInteractiveSession Inherit ForumInteractivePost',
           [Description] = N'Inherits record access on ForumInteractiveSession rows from the parent ForumInteractivePost via InteractivePostID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = '515F5E8E-6260-4AB1-9609-BBD19316E2C7',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [VisibilityField] = NULL,
           [VisibilityTierMapJSON] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'InteractivePostID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = 'BF5130D9-A6F2-41ED-87E3-D208B9A0385B';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [VisibilityField], [VisibilityTierMapJSON],
         [DefaultMaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
         [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('BF5130D9-A6F2-41ED-87E3-D208B9A0385B', '83CA1249-F6F3-4FB7-8D9A-CC008B9E190F', N'Community: ForumInteractiveSession Inherit ForumInteractivePost', N'Inherits record access on ForumInteractiveSession rows from the parent ForumInteractivePost via InteractivePostID.', N'ParentInherit',
         '515F5E8E-6260-4AB1-9609-BBD19316E2C7', N'ID', NULL,
         NULL, NULL, NULL,
         2, 0, 0,
         1, 1, 0, 0,
         N'InteractivePostID', NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = 'B37FF249-C824-4373-B61C-799835025227')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = '863C68E4-D58A-465F-97DE-098400DD851E',
           [Name] = N'Community: ForumIdeaAllocation Inherit ForumIdeaPost',
           [Description] = N'Inherits record access on ForumIdeaAllocation rows from the parent ForumIdeaPost via IdeaPostID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'A6D25850-AF7E-4A45-AD38-987C6C73D296',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [VisibilityField] = NULL,
           [VisibilityTierMapJSON] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'IdeaPostID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = 'B37FF249-C824-4373-B61C-799835025227';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [VisibilityField], [VisibilityTierMapJSON],
         [DefaultMaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
         [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('B37FF249-C824-4373-B61C-799835025227', '863C68E4-D58A-465F-97DE-098400DD851E', N'Community: ForumIdeaAllocation Inherit ForumIdeaPost', N'Inherits record access on ForumIdeaAllocation rows from the parent ForumIdeaPost via IdeaPostID.', N'ParentInherit',
         'A6D25850-AF7E-4A45-AD38-987C6C73D296', N'ID', NULL,
         NULL, NULL, NULL,
         2, 0, 0,
         1, 1, 0, 0,
         N'IdeaPostID', NULL, 1, 10);
GO

-- -----------------------------------------------------------------------------
-- 4. Atomic Backfill-Before-Flip & Native RLS Cutover (BEFORE dropping TVF)
-- -----------------------------------------------------------------------------
SET XACT_ABORT ON;
BEGIN TRANSACTION;

-- 4a. Backfill Forum.ParentForumID [Containment] closure
DECLARE @ForumWalk TABLE (
    AncestorUUID   UNIQUEIDENTIFIER NOT NULL,
    DescendantUUID UNIQUEIDENTIFIER NOT NULL,
    Depth          INT NOT NULL,
    IsCycle        BIT NOT NULL
);

;WITH ForumWalk AS (
    SELECT f.[ID] AS AncestorUUID, f.[ID] AS DescendantUUID, 0 AS Depth,
           CASE WHEN f.[ParentForumID] = f.[ID] THEN 1 ELSE 0 END AS IsCycle
    FROM [${flyway:defaultSchema}].[Forum] AS f
    UNION ALL
    SELECT w.AncestorUUID, ch.[ID], w.Depth + 1,
           CASE WHEN ch.[ID] = w.AncestorUUID THEN 1 ELSE 0 END
    FROM ForumWalk AS w
    INNER JOIN [${flyway:defaultSchema}].[Forum] AS ch ON ch.[ParentForumID] = w.DescendantUUID
    WHERE w.Depth < 33 AND w.IsCycle = 0
)
INSERT INTO @ForumWalk (AncestorUUID, DescendantUUID, Depth, IsCycle)
SELECT AncestorUUID, DescendantUUID, Depth, IsCycle
FROM ForumWalk
OPTION (MAXRECURSION 100);

IF EXISTS (SELECT 1 FROM @ForumWalk WHERE IsCycle = 1 OR Depth > 32)
    THROW 50001, N'Hierarchy integrity violation in MJ_BizApps_Community: Forums backfill: cycle or depth > 32 detected.', 1;

DELETE FROM [${mjSchema}].[RecordHierarchyClosure]
WHERE [EntityID] = '27BCE338-2AB8-452F-A645-693AA04814AD'
  AND [InheritanceScope] = N'Containment';

INSERT INTO [${mjSchema}].[RecordHierarchyClosure]
    ([EntityID], [AncestorUUID], [DescendantUUID], [AncestorKey], [DescendantKey], [Depth], [InheritanceScope])
SELECT
    '27BCE338-2AB8-452F-A645-693AA04814AD',
    w.AncestorUUID, w.DescendantUUID,
    LOWER(CONVERT(NVARCHAR(36), w.AncestorUUID)),
    LOWER(CONVERT(NVARCHAR(36), w.DescendantUUID)),
    w.Depth, N'Containment'
FROM @ForumWalk AS w
WHERE w.IsCycle = 0 AND w.Depth <= 32;

-- 4b. Backfill PrincipalGroupMember from active ForumMembers
DELETE FROM [${mjSchema}].[PrincipalGroupMember]
WHERE [SourceEntityID] = 'E16910A4-D686-467C-9F0F-2592EA4C0BDF'
  AND [PrincipalType] = N'Forum';

INSERT INTO [${mjSchema}].[PrincipalGroupMember]
    ([PrincipalType], [PrincipalID], [PrincipalHierarchyEntityID], [PrincipalHierarchyScope],
     [MemberType], [MemberID], [TierLevel], [SourceEntityID], [SourceRecordKey], [IsActive], [ExpiresAt])
SELECT
    CAST(N'Forum' AS NVARCHAR(50)),
    fm.[ForumID],
    CAST('27BCE338-2AB8-452F-A645-693AA04814AD' AS UNIQUEIDENTIFIER),
    CAST(N'Containment' AS NVARCHAR(30)),
    CAST(N'User' AS NVARCHAR(20)),
    fm.[UserID],
    CAST(CASE WHEN fr.[CanModerateQueue] = 1 THEN 0 ELSE 1 END AS TINYINT),
    CAST('E16910A4-D686-467C-9F0F-2592EA4C0BDF' AS UNIQUEIDENTIFIER),
    LOWER(CONVERT(NVARCHAR(36), fm.[ID])),
    CAST(1 AS BIT),
    CAST(NULL AS DATETIMEOFFSET(7))
FROM [${flyway:defaultSchema}].[ForumMember] AS fm
INNER JOIN [${flyway:defaultSchema}].[ForumRoleType] AS fr ON fr.[ID] = fm.[ForumRoleTypeID]
WHERE fm.[Status] = N'Active'
  AND fm.[UserID] <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008';

-- 4c. Backfill RecordAccessGrant for Forums & ForumPosts
DELETE FROM [${mjSchema}].[RecordAccessGrant]
WHERE ([SourceEntityID] = '27BCE338-2AB8-452F-A645-693AA04814AD' AND [SourceKind] = N'Owner')
   OR ([SourceEntityID] = 'FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AND [SourceKind] = N'Owner');

INSERT INTO [${mjSchema}].[RecordAccessGrant]
    ([EntityID], [RecordUUID], [RecordKey], [PrincipalType], [PrincipalID],
     [CanRead], [CanUpdate], [CanDelete], [CanShare],
     [MaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
     [SourceKind], [SourceEntityID], [SourceRecordKey], [ExpiresAt])
SELECT
    u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID],
    CAST(MAX(CAST(u.[CanRead] AS TINYINT)) AS BIT),
    CAST(MAX(CAST(u.[CanUpdate] AS TINYINT)) AS BIT),
    CAST(MAX(CAST(u.[CanDelete] AS TINYINT)) AS BIT),
    CAST(MAX(CAST(u.[CanShare] AS TINYINT)) AS BIT),
    CAST(MAX(u.[MaxVisibilityTier]) AS TINYINT),
    CAST(MAX(CAST(u.[InheritUpHierarchy] AS TINYINT)) AS BIT),
    CAST(MAX(CAST(u.[PropagatesToLinked] AS TINYINT)) AS BIT),
    u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey], MAX(u.[ExpiresAt])
FROM (
    SELECT
        CAST('27BCE338-2AB8-452F-A645-693AA04814AD' AS UNIQUEIDENTIFIER) AS [EntityID],
        f.[ID] AS [RecordUUID], LOWER(CONVERT(NVARCHAR(36), f.[ID])) AS [RecordKey],
        CAST(N'Forum' AS NVARCHAR(50)) AS [PrincipalType], f.[ID] AS [PrincipalID],
        CAST(1 AS BIT) AS [CanRead], CAST(1 AS BIT) AS [CanUpdate], CAST(0 AS BIT) AS [CanDelete], CAST(0 AS BIT) AS [CanShare],
        CAST(CASE f.[VisibilityBand] WHEN N'PrivateForum' THEN 1 WHEN N'Team' THEN 1 ELSE 2 END AS TINYINT) AS [MaxVisibilityTier],
        CAST(0 AS BIT) AS [InheritUpHierarchy], CAST(1 AS BIT) AS [PropagatesToLinked],
        CAST(N'Owner' AS NVARCHAR(30)) AS [SourceKind],
        CAST('27BCE338-2AB8-452F-A645-693AA04814AD' AS UNIQUEIDENTIFIER) AS [SourceEntityID],
        LOWER(CONVERT(NVARCHAR(36), f.[ID])) AS [SourceRecordKey], CAST(NULL AS DATETIMEOFFSET(7)) AS [ExpiresAt]
    FROM [${flyway:defaultSchema}].[Forum] AS f

    UNION ALL

    SELECT
        CAST('27BCE338-2AB8-452F-A645-693AA04814AD' AS UNIQUEIDENTIFIER),
        f.[ID], LOWER(CONVERT(NVARCHAR(36), f.[ID])),
        CAST(N'Space' AS NVARCHAR(50)), f.[SpaceID],
        CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
        CAST(CASE f.[VisibilityBand] WHEN N'Team' THEN 1 ELSE 2 END AS TINYINT),
        CAST(0 AS BIT), CAST(1 AS BIT),
        CAST(N'Owner' AS NVARCHAR(30)),
        CAST('27BCE338-2AB8-452F-A645-693AA04814AD' AS UNIQUEIDENTIFIER),
        LOWER(CONVERT(NVARCHAR(36), f.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
    FROM [${flyway:defaultSchema}].[Forum] AS f
    WHERE f.[InheritsSpaceMembers] = 1 AND f.[VisibilityBand] <> N'PrivateForum' AND f.[SpaceID] IS NOT NULL

    UNION ALL

    SELECT
        CAST('27BCE338-2AB8-452F-A645-693AA04814AD' AS UNIQUEIDENTIFIER),
        f.[ID], LOWER(CONVERT(NVARCHAR(36), f.[ID])),
        CAST(N'Public' AS NVARCHAR(50)), CAST(NULL AS UNIQUEIDENTIFIER),
        CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
        CAST(3 AS TINYINT), CAST(0 AS BIT), CAST(1 AS BIT),
        CAST(N'Owner' AS NVARCHAR(30)),
        CAST('27BCE338-2AB8-452F-A645-693AA04814AD' AS UNIQUEIDENTIFIER),
        LOWER(CONVERT(NVARCHAR(36), f.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
    FROM [${flyway:defaultSchema}].[Forum] AS f
    WHERE f.[AnonymousReadMode] = N'Full Read'
      AND f.[VisibilityBand] = N'Shared'
) AS u
GROUP BY u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID], u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey];

INSERT INTO [${mjSchema}].[RecordAccessGrant]
    ([EntityID], [RecordUUID], [RecordKey], [PrincipalType], [PrincipalID],
     [CanRead], [CanUpdate], [CanDelete], [CanShare],
     [MaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
     [SourceKind], [SourceEntityID], [SourceRecordKey], [ExpiresAt])
SELECT
    u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID],
    CAST(MAX(CAST(u.[CanRead] AS TINYINT)) AS BIT),
    CAST(MAX(CAST(u.[CanUpdate] AS TINYINT)) AS BIT),
    CAST(MAX(CAST(u.[CanDelete] AS TINYINT)) AS BIT),
    CAST(MAX(CAST(u.[CanShare] AS TINYINT)) AS BIT),
    CAST(MAX(u.[MaxVisibilityTier]) AS TINYINT),
    CAST(MAX(CAST(u.[InheritUpHierarchy] AS TINYINT)) AS BIT),
    CAST(MAX(CAST(u.[PropagatesToLinked] AS TINYINT)) AS BIT),
    u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey], MAX(u.[ExpiresAt])
FROM (
    SELECT
        CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER) AS [EntityID],
        fp.[ID] AS [RecordUUID], LOWER(CONVERT(NVARCHAR(36), fp.[ID])) AS [RecordKey],
        CAST(N'User' AS NVARCHAR(50)) AS [PrincipalType], fp.[AuthorUserID] AS [PrincipalID],
        CAST(1 AS BIT) AS [CanRead], CAST(1 AS BIT) AS [CanUpdate], CAST(1 AS BIT) AS [CanDelete], CAST(1 AS BIT) AS [CanShare],
        CAST(0 AS TINYINT) AS [MaxVisibilityTier], CAST(0 AS BIT) AS [InheritUpHierarchy], CAST(1 AS BIT) AS [PropagatesToLinked],
        CAST(N'Owner' AS NVARCHAR(30)) AS [SourceKind],
        CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER) AS [SourceEntityID],
        LOWER(CONVERT(NVARCHAR(36), fp.[ID])) AS [SourceRecordKey], CAST(NULL AS DATETIMEOFFSET(7)) AS [ExpiresAt]
    FROM [${flyway:defaultSchema}].[ForumPost] AS fp
    WHERE fp.[AuthorUserID] IS NOT NULL

    UNION ALL

    SELECT
        CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
        fp.[ID], LOWER(CONVERT(NVARCHAR(36), fp.[ID])),
        CAST(N'Forum' AS NVARCHAR(50)), fp.[ForumID],
        CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
        CAST(0 AS TINYINT), CAST(0 AS BIT), CAST(0 AS BIT),
        CAST(N'Owner' AS NVARCHAR(30)),
        CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
        LOWER(CONVERT(NVARCHAR(36), fp.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
    FROM [${flyway:defaultSchema}].[ForumPost] AS fp
    WHERE fp.[Status] NOT IN (N'Published', N'Answered', N'Resolved', N'Archived')

    UNION ALL

    SELECT
        CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
        fp.[ID], LOWER(CONVERT(NVARCHAR(36), fp.[ID])),
        CAST(N'Forum' AS NVARCHAR(50)), fp.[ForumID],
        CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
        CAST(CASE fp.[VisibilityBand] WHEN N'Team' THEN 1 ELSE 2 END AS TINYINT),
        CAST(0 AS BIT), CAST(1 AS BIT),
        CAST(N'Owner' AS NVARCHAR(30)),
        CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
        LOWER(CONVERT(NVARCHAR(36), fp.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
    FROM [${flyway:defaultSchema}].[ForumPost] AS fp
    WHERE fp.[Status] IN (N'Published', N'Answered', N'Resolved', N'Archived')

    UNION ALL

    SELECT
        CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
        fp.[ID], LOWER(CONVERT(NVARCHAR(36), fp.[ID])),
        CAST(N'Space' AS NVARCHAR(50)), f.[SpaceID],
        CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
        CAST(CASE WHEN fp.[VisibilityBand] = N'Team' OR f.[VisibilityBand] = N'Team' THEN 1 ELSE 2 END AS TINYINT),
        CAST(0 AS BIT), CAST(1 AS BIT),
        CAST(N'Owner' AS NVARCHAR(30)),
        CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
        LOWER(CONVERT(NVARCHAR(36), fp.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
    FROM [${flyway:defaultSchema}].[ForumPost] AS fp
    INNER JOIN [${flyway:defaultSchema}].[Forum] AS f ON f.[ID] = fp.[ForumID]
    WHERE fp.[Status] IN (N'Published', N'Answered', N'Resolved', N'Archived')
      AND f.[InheritsSpaceMembers] = 1
      AND f.[VisibilityBand] <> N'PrivateForum'
      AND f.[SpaceID] IS NOT NULL

    UNION ALL

    SELECT
        CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
        fp.[ID], LOWER(CONVERT(NVARCHAR(36), fp.[ID])),
        CAST(N'Public' AS NVARCHAR(50)), CAST(NULL AS UNIQUEIDENTIFIER),
        CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
        CAST(3 AS TINYINT), CAST(0 AS BIT), CAST(1 AS BIT),
        CAST(N'Owner' AS NVARCHAR(30)),
        CAST('FAD4D0D0-6B26-4814-A0B8-E61480AC3375' AS UNIQUEIDENTIFIER),
        LOWER(CONVERT(NVARCHAR(36), fp.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
    FROM [${flyway:defaultSchema}].[ForumPost] AS fp
    INNER JOIN [${flyway:defaultSchema}].[Forum] AS f ON f.[ID] = fp.[ForumID]
    WHERE fp.[Status] IN (N'Published', N'Answered', N'Resolved', N'Archived')
      AND fp.[VisibilityBand] = N'Shared'
      AND f.[VisibilityBand] = N'Shared'
      AND f.[AnonymousReadMode] = N'Full Read'
) AS u
GROUP BY u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID], u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey];

-- 4d. Atomic model flip AFTER backfill completes
UPDATE [${mjSchema}].[Entity]
   SET [HasContainmentClosure] = 1
 WHERE [ID] = '27BCE338-2AB8-452F-A645-693AA04814AD';

UPDATE [${mjSchema}].[Entity]
   SET [RecordAccessModel] = N'RecordGrant'
 WHERE [ID] IN (
     '27BCE338-2AB8-452F-A645-693AA04814AD',
     '1F13A4D7-A3BE-4DE1-9E4C-C65CCEA9CF61',
     'FAD4D0D0-6B26-4814-A0B8-E61480AC3375',
     '4EF61E74-5D87-4F3C-8BE2-B3AB9F880D1A',
     '837352F3-61A4-49C3-A9AE-C00575BB3338',
     'A6D25850-AF7E-4A45-AD38-987C6C73D296',
     '87537743-EC80-477C-8246-C590A01C47CD',
     'BB3D6BF2-3185-46E2-8AE2-6AE272542BC8',
     '47B526D9-2919-4104-9461-F1A1E906233E',
     '859A20E1-B08C-47FF-B45F-8A696181E311',
     '515F5E8E-6260-4AB1-9609-BBD19316E2C7',
     '7CC91C1A-75A6-47ED-AAF1-2D8872D4D367',
     'FE0569D0-425E-4D60-9978-B931DB4681CD',
     'D41BD167-4548-4608-A40A-90074161B387',
     'D3D8AC88-6421-414D-8DB9-24AE78D213B9',
     '83CA1249-F6F3-4FB7-8D9A-CC008B9E190F',
     '863C68E4-D58A-465F-97DE-098400DD851E'
 );

-- 4e. Update RowLevelSecurityFilter rows to Native / Native BEFORE dropping fnCommunityForumAccess

IF EXISTS (SELECT 1 FROM [${mjSchema}].[RowLevelSecurityFilter] WHERE [ID] = 'C8A17400-4E12-4B8F-9A10-100000000001')
    UPDATE [${mjSchema}].[RowLevelSecurityFilter]
       SET [Name] = N'Community: Visible Forums',
           [Description] = N'Native RecordAccessGrant RLS filter for MJ_BizApps_Community: Forums (Forum/Space principals, Public broadcast, and ParentForumID Containment closure; retires fnCommunityForumAccess).',
           [FilterText] = N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())))',
           [PlatformVariants] = N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}'
     WHERE [ID] = 'C8A17400-4E12-4B8F-9A10-100000000001';
ELSE
    INSERT INTO [${mjSchema}].[RowLevelSecurityFilter]
        ([ID], [Name], [Description], [FilterText], [PlatformVariants])
    VALUES
        ('C8A17400-4E12-4B8F-9A10-100000000001', N'Community: Visible Forums', N'Native RecordAccessGrant RLS filter for MJ_BizApps_Community: Forums (Forum/Space principals, Public broadcast, and ParentForumID Containment closure; retires fnCommunityForumAccess).', N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())))', N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}');
IF EXISTS (SELECT 1 FROM [${mjSchema}].[RowLevelSecurityFilter] WHERE [ID] = 'C8A17400-4E12-4B8F-9A10-100000000002')
    UPDATE [${mjSchema}].[RowLevelSecurityFilter]
       SET [Name] = N'Community: Visible Forum Posts',
           [Description] = N'Native RecordAccessGrant RLS filter for MJ_BizApps_Community: Forum Posts (Author ownership, moderation queue Tier 0, published VisibilityBand grants, and Forum Containment inheritance; retires fnCommunityForumAccess).',
           [FilterText] = N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([Status] IN (N''Published'', N''Answered'', N''Resolved'', N''Archived'') AND [VisibilityBand] = N''Shared'' AND ([ForumID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ForumID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())))) OR ([Status] IN (N''Published'', N''Answered'', N''Resolved'', N''Archived'') AND [VisibilityBand] = N''Team'' AND ([ForumID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND [uep].[MaxVisibilityTier] <= 1 AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ForumID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND [uep].[MaxVisibilityTier] <= 1 AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())))))',
           [PlatformVariants] = N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"Status\" IN (''Published'', ''Answered'', ''Resolved'', ''Archived'') AND \"VisibilityBand\" = ''Shared'' AND (\"ForumID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ForumID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())))) OR (\"Status\" IN (''Published'', ''Answered'', ''Resolved'', ''Archived'') AND \"VisibilityBand\" = ''Team'' AND (\"ForumID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND uep.\"MaxVisibilityTier\" <= 1 AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ForumID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND uep.\"MaxVisibilityTier\" <= 1 AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}'
     WHERE [ID] = 'C8A17400-4E12-4B8F-9A10-100000000002';
ELSE
    INSERT INTO [${mjSchema}].[RowLevelSecurityFilter]
        ([ID], [Name], [Description], [FilterText], [PlatformVariants])
    VALUES
        ('C8A17400-4E12-4B8F-9A10-100000000002', N'Community: Visible Forum Posts', N'Native RecordAccessGrant RLS filter for MJ_BizApps_Community: Forum Posts (Author ownership, moderation queue Tier 0, published VisibilityBand grants, and Forum Containment inheritance; retires fnCommunityForumAccess).', N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([Status] IN (N''Published'', N''Answered'', N''Resolved'', N''Archived'') AND [VisibilityBand] = N''Shared'' AND ([ForumID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ForumID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())))) OR ([Status] IN (N''Published'', N''Answered'', N''Resolved'', N''Archived'') AND [VisibilityBand] = N''Team'' AND ([ForumID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND [uep].[MaxVisibilityTier] <= 1 AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ForumID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND [uep].[MaxVisibilityTier] <= 1 AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())))))', N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"Status\" IN (''Published'', ''Answered'', ''Resolved'', ''Archived'') AND \"VisibilityBand\" = ''Shared'' AND (\"ForumID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ForumID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())))) OR (\"Status\" IN (''Published'', ''Answered'', ''Resolved'', ''Archived'') AND \"VisibilityBand\" = ''Team'' AND (\"ForumID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND uep.\"MaxVisibilityTier\" <= 1 AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ForumID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''27BCE338-2AB8-452F-A645-693AA04814AD'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND uep.\"MaxVisibilityTier\" <= 1 AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}');
IF EXISTS (SELECT 1 FROM [${mjSchema}].[RowLevelSecurityFilter] WHERE [ID] = 'C8A17400-4E12-4B8F-9A10-100000000003')
    UPDATE [${mjSchema}].[RowLevelSecurityFilter]
       SET [Name] = N'Community: Visible Forum Post Children',
           [Description] = N'Native RecordAccessGrant RLS filter for ForumPost child rows (tags, reactions, attachments, flags) inheriting via PostID.',
           [FilterText] = N'([PostID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [PostID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))',
           [PlatformVariants] = N'{"FilterText":{"postgresql":"(\"PostID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"PostID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}'
     WHERE [ID] = 'C8A17400-4E12-4B8F-9A10-100000000003';
ELSE
    INSERT INTO [${mjSchema}].[RowLevelSecurityFilter]
        ([ID], [Name], [Description], [FilterText], [PlatformVariants])
    VALUES
        ('C8A17400-4E12-4B8F-9A10-100000000003', N'Community: Visible Forum Post Children', N'Native RecordAccessGrant RLS filter for ForumPost child rows (tags, reactions, attachments, flags) inheriting via PostID.', N'([PostID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [PostID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))', N'{"FilterText":{"postgresql":"(\"PostID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"PostID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}');
IF EXISTS (SELECT 1 FROM [${mjSchema}].[RowLevelSecurityFilter] WHERE [ID] = 'C8A17400-4E12-4B8F-9A10-100000000004')
    UPDATE [${mjSchema}].[RowLevelSecurityFilter]
       SET [Name] = N'Community: Visible Forum Interactive Sessions',
           [Description] = N'Native RecordAccessGrant RLS filter for ForumInteractiveSession rows inheriting from parent ForumInteractivePost/ForumPost via InteractivePostID.',
           [FilterText] = N'([InteractivePostID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''515F5E8E-6260-4AB1-9609-BBD19316E2C7'') AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [InteractivePostID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''515F5E8E-6260-4AB1-9609-BBD19316E2C7'') AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))',
           [PlatformVariants] = N'{"FilterText":{"postgresql":"(\"InteractivePostID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''515F5E8E-6260-4AB1-9609-BBD19316E2C7'') AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"InteractivePostID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''515F5E8E-6260-4AB1-9609-BBD19316E2C7'') AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}'
     WHERE [ID] = 'C8A17400-4E12-4B8F-9A10-100000000004';
ELSE
    INSERT INTO [${mjSchema}].[RowLevelSecurityFilter]
        ([ID], [Name], [Description], [FilterText], [PlatformVariants])
    VALUES
        ('C8A17400-4E12-4B8F-9A10-100000000004', N'Community: Visible Forum Interactive Sessions', N'Native RecordAccessGrant RLS filter for ForumInteractiveSession rows inheriting from parent ForumInteractivePost/ForumPost via InteractivePostID.', N'([InteractivePostID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''515F5E8E-6260-4AB1-9609-BBD19316E2C7'') AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [InteractivePostID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''515F5E8E-6260-4AB1-9609-BBD19316E2C7'') AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))', N'{"FilterText":{"postgresql":"(\"InteractivePostID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''515F5E8E-6260-4AB1-9609-BBD19316E2C7'') AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"InteractivePostID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''515F5E8E-6260-4AB1-9609-BBD19316E2C7'') AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}');
IF EXISTS (SELECT 1 FROM [${mjSchema}].[RowLevelSecurityFilter] WHERE [ID] = 'C8A17400-4E12-4B8F-9A10-100000000005')
    UPDATE [${mjSchema}].[RowLevelSecurityFilter]
       SET [Name] = N'Community: Visible Forum Idea Allocations',
           [Description] = N'Native RecordAccessGrant RLS filter for ForumIdeaAllocation rows inheriting from parent ForumIdeaPost/ForumPost via IdeaPostID.',
           [FilterText] = N'([IdeaPostID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''A6D25850-AF7E-4A45-AD38-987C6C73D296'') AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [IdeaPostID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''A6D25850-AF7E-4A45-AD38-987C6C73D296'') AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))',
           [PlatformVariants] = N'{"FilterText":{"postgresql":"(\"IdeaPostID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''A6D25850-AF7E-4A45-AD38-987C6C73D296'') AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"IdeaPostID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''A6D25850-AF7E-4A45-AD38-987C6C73D296'') AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}'
     WHERE [ID] = 'C8A17400-4E12-4B8F-9A10-100000000005';
ELSE
    INSERT INTO [${mjSchema}].[RowLevelSecurityFilter]
        ([ID], [Name], [Description], [FilterText], [PlatformVariants])
    VALUES
        ('C8A17400-4E12-4B8F-9A10-100000000005', N'Community: Visible Forum Idea Allocations', N'Native RecordAccessGrant RLS filter for ForumIdeaAllocation rows inheriting from parent ForumIdeaPost/ForumPost via IdeaPostID.', N'([IdeaPostID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''A6D25850-AF7E-4A45-AD38-987C6C73D296'') AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [IdeaPostID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''A6D25850-AF7E-4A45-AD38-987C6C73D296'') AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))', N'{"FilterText":{"postgresql":"(\"IdeaPostID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''A6D25850-AF7E-4A45-AD38-987C6C73D296'') AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"IdeaPostID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" IN (''FAD4D0D0-6B26-4814-A0B8-E61480AC3375'', ''A6D25850-AF7E-4A45-AD38-987C6C73D296'') AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}');

COMMIT TRANSACTION;
GO

-- -----------------------------------------------------------------------------
-- 5. Retire legacy TVF fnCommunityForumAccess (strictly AFTER RLS filter cutover)
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS [${flyway:defaultSchema}].[fnCommunityForumAccess];
GO
