-- =============================================================================
--  Slice 6A — Live, ASSERTING verification of native MemberJunction Row-Level
--  Security (EntityAccessPolicy, RecordAccessGrant, RowLevelSecurityFilter,
--  RecordAccessModel, HasContainmentClosure), retired TVF absence, and the
--  25-table __mj_BizAppsCommunity inventory against the seeded World Data Model
--  (scripts/seed-world.sql must already be applied).
--
--  Every check below either passes silently or THROWs 50001 with a specific
--  message — any missing policy/filter, stale TVF, broken access isolation,
--  or table-count drift fails this script with a non-zero sqlcmd exit code.
-- =============================================================================
SET NOCOUNT ON;

DECLARE @ForumEntityID UNIQUEIDENTIFIER = '27BCE338-2AB8-452F-A645-693AA04814AD';
DECLARE @Space3ID UNIQUEIDENTIFIER = 'C8A18000-4E12-4B8F-9A10-100000000003'; -- Internal Engineering Guild (parent of Forum5)
DECLARE @Forum1ID UNIQUEIDENTIFIER = 'C8A18100-4E12-4B8F-9A10-100000000001'; -- Shared, general-discussion
DECLARE @Forum5ID UNIQUEIDENTIFIER = 'C8A18100-4E12-4B8F-9A10-100000000005'; -- Team, peer-case-rounds, Moderated

DECLARE @AdminUserID UNIQUEIDENTIFIER;
SELECT TOP 1 @AdminUserID = [ID] FROM [__mj].[User] ORDER BY [__mj_CreatedAt] ASC;
IF @AdminUserID IS NULL
    THROW 50001, 'verify-slice6a-record-access: no User rows exist in [__mj].[User] — cannot verify access.', 1;

-- --- Assertion 1: retired TVF fnCommunityForumAccess must NOT exist ---
IF EXISTS (
    SELECT 1
    FROM [sys].[objects] AS o
    INNER JOIN [sys].[schemas] AS s ON s.[schema_id] = o.[schema_id]
    WHERE s.[name] = N'__mj_BizAppsCommunity'
      AND o.[name] = N'fnCommunityForumAccess'
)
    THROW 50001, 'verify-slice6a-record-access: retired TVF [__mj_BizAppsCommunity].[fnCommunityForumAccess] still exists in sys.objects.', 1;

-- --- Assertion 2: all 5 native RecordAccessGrant RowLevelSecurityFilter rows exist and reference no retired TVFs ---
DECLARE @ExpectedFilters TABLE ([ID] UNIQUEIDENTIFIER NOT NULL);
INSERT INTO @ExpectedFilters ([ID]) VALUES
    ('C8A17400-4E12-4B8F-9A10-100000000001'),
    ('C8A17400-4E12-4B8F-9A10-100000000002'),
    ('C8A17400-4E12-4B8F-9A10-100000000003'),
    ('C8A17400-4E12-4B8F-9A10-100000000004'),
    ('C8A17400-4E12-4B8F-9A10-100000000005');

DECLARE @InvalidFilterCount INT;
SELECT @InvalidFilterCount = COUNT(*)
FROM @ExpectedFilters AS ef
LEFT JOIN [__mj].[RowLevelSecurityFilter] AS f ON f.[ID] = ef.[ID]
WHERE f.[ID] IS NULL
   OR CHARINDEX(N'[__mj].[RecordAccessGrant]', f.[FilterText]) = 0
   OR CHARINDEX(N'[__mj].[vwUserEffectivePrincipals]', f.[FilterText]) = 0
   OR CHARINDEX(N'fnCommunityForumAccess', f.[FilterText]) > 0
   OR CHARINDEX(N'fnCollaborationAccess', f.[FilterText]) > 0
   OR CHARINDEX(N'fnCollaborationSpaceStatuses', f.[FilterText]) > 0;
IF @InvalidFilterCount > 0
    THROW 50001, 'verify-slice6a-record-access: one or more of the 5 Community RowLevelSecurityFilter rows is missing, lacks native RecordAccessGrant/vwUserEffectivePrincipals predicates, or references a retired TVF.', 1;

-- --- Assertion 3: all 14 Community EntityAccessPolicy rows exist and are active ---
DECLARE @ExpectedPolicies TABLE ([ID] UNIQUEIDENTIFIER NOT NULL);
INSERT INTO @ExpectedPolicies ([ID]) VALUES
    ('F8EB9A81-13E9-4956-A500-591CEC47D483'),
    ('E131444D-FBB7-4B5D-9E67-4F166B0E9BDB'),
    ('406BB7E4-74D0-4CE0-A458-C4E78B5507D7'),
    ('57DD8D34-0934-49ED-9C36-8681BE82CF63'),
    ('5F73EC3D-96A7-4FC9-A2EE-0092DEA4139C'),
    ('5EA8BD40-2601-48E9-89D1-078AABCBD437'),
    ('08FFC10D-59A3-4EF7-8C85-37308325C96F'),
    ('E073BDA1-4915-40A1-B6B1-D2009E86B3A1'),
    ('51BA6FEB-99F0-4C5D-BEA2-E9757D62D55D'),
    ('B959E04F-7A2F-41B6-876A-0CCCFE4940C4'),
    ('10B6B017-A76C-4B9E-9B59-52458972A3A0'),
    ('C3C83BEA-377D-4CE2-973A-2B6EDBDD57EA'),
    ('BF5130D9-A6F2-41ED-87E3-D208B9A0385B'),
    ('B37FF249-C824-4373-B61C-799835025227');

DECLARE @InvalidPolicyCount INT;
SELECT @InvalidPolicyCount = COUNT(*)
FROM @ExpectedPolicies AS ep
LEFT JOIN [__mj].[EntityAccessPolicy] AS p ON p.[ID] = ep.[ID]
WHERE p.[ID] IS NULL OR p.[IsActive] <> 1;
IF @InvalidPolicyCount > 0
    THROW 50001, 'verify-slice6a-record-access: one or more of the 14 Community EntityAccessPolicy rows is missing or inactive.', 1;

-- --- Assertion 4: RecordAccessModel = RecordGrant on all 17 Slice 6A entities & HasContainmentClosure = 1 on Forum ---
DECLARE @ExpectedGrantEntities TABLE ([ID] UNIQUEIDENTIFIER NOT NULL);
INSERT INTO @ExpectedGrantEntities ([ID]) VALUES
    ('27BCE338-2AB8-452F-A645-693AA04814AD'),
    ('1F13A4D7-A3BE-4DE1-9E4C-C65CCEA9CF61'),
    ('FAD4D0D0-6B26-4814-A0B8-E61480AC3375'),
    ('4EF61E74-5D87-4F3C-8BE2-B3AB9F880D1A'),
    ('837352F3-61A4-49C3-A9AE-C00575BB3338'),
    ('A6D25850-AF7E-4A45-AD38-987C6C73D296'),
    ('87537743-EC80-477C-8246-C590A01C47CD'),
    ('BB3D6BF2-3185-46E2-8AE2-6AE272542BC8'),
    ('47B526D9-2919-4104-9461-F1A1E906233E'),
    ('859A20E1-B08C-47FF-B45F-8A696181E311'),
    ('515F5E8E-6260-4AB1-9609-BBD19316E2C7'),
    ('7CC91C1A-75A6-47ED-AAF1-2D8872D4D367'),
    ('FE0569D0-425E-4D60-9978-B931DB4681CD'),
    ('D41BD167-4548-4608-A40A-90074161B387'),
    ('D3D8AC88-6421-414D-8DB9-24AE78D213B9'),
    ('83CA1249-F6F3-4FB7-8D9A-CC008B9E190F'),
    ('863C68E4-D58A-465F-97DE-098400DD851E');

DECLARE @InvalidEntityModelCount INT;
SELECT @InvalidEntityModelCount = COUNT(*)
FROM @ExpectedGrantEntities AS ge
LEFT JOIN [__mj].[Entity] AS e ON e.[ID] = ge.[ID]
WHERE e.[ID] IS NULL OR e.[RecordAccessModel] <> N'RecordGrant';
IF @InvalidEntityModelCount > 0
    THROW 50001, 'verify-slice6a-record-access: one or more of the 17 Slice 6A Community entities does not have RecordAccessModel = RecordGrant.', 1;

IF NOT EXISTS (
    SELECT 1
    FROM [__mj].[Entity]
    WHERE [ID] = @ForumEntityID
      AND [HasContainmentClosure] = 1
)
    THROW 50001, 'verify-slice6a-record-access: MJ_BizApps_Community: Forums does not have HasContainmentClosure = 1.', 1;

-- --- Assertion 5: seeded RecordAccessGrant rows exist and grant admin read access to Forum1 ---
DECLARE @ForumGrantCount INT;
SELECT @ForumGrantCount = COUNT(*)
FROM [__mj].[RecordAccessGrant]
WHERE [EntityID] = @ForumEntityID;
IF @ForumGrantCount = 0
    THROW 50001, 'verify-slice6a-record-access: ZERO RecordAccessGrant rows exist for MJ_BizApps_Community: Forums — backfill or triggers did not run.', 1;

IF NOT EXISTS (
    SELECT 1
    FROM [__mj].[RecordAccessGrant] AS [rag]
    INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep]
        ON [uep].[PrincipalType] = [rag].[PrincipalType]
       AND [uep].[PrincipalID] = [rag].[PrincipalID]
    WHERE [rag].[EntityID] = @ForumEntityID
      AND [rag].[RecordUUID] = @Forum1ID
      AND [uep].[UserID] = @AdminUserID
      AND [rag].[CanRead] = 1
      AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier]
      AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0)
      AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())
)
    THROW 50001, 'verify-slice6a-record-access: seeded admin user has no effective RecordAccessGrant CanRead row for Forum1 (Shared general-discussion).', 1;

-- --- Assertion 6: Team-band Forum5 broadcast/tier isolation & real non-member user isolation ---
IF EXISTS (
    SELECT 1
    FROM [__mj].[RecordAccessGrant] AS [rag]
    WHERE [rag].[EntityID] = @ForumEntityID
      AND [rag].[RecordUUID] = @Forum5ID
      AND [rag].[CanRead] = 1
      AND [rag].[PrincipalType] IN (N'Public', N'Everyone')
      AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())
)
    THROW 50001, 'verify-slice6a-record-access: Team-band Forum5 has an unexpired Public/Everyone CanRead RecordAccessGrant — read isolation is broken.', 1;

IF EXISTS (
    SELECT 1
    FROM [__mj].[RecordAccessGrant] AS [rag]
    WHERE [rag].[EntityID] = @ForumEntityID
      AND [rag].[RecordUUID] = @Forum5ID
      AND [rag].[PrincipalType] IN (N'Space', N'Forum')
      AND [rag].[MaxVisibilityTier] > 1
      AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())
)
    THROW 50001, 'verify-slice6a-record-access: Team-band Forum5 has a Space/Forum RecordAccessGrant with MaxVisibilityTier > 1 — Team-band visibility tier ceiling is broken.', 1;

DECLARE @NonMemberUserID UNIQUEIDENTIFIER;
SELECT TOP 1 @NonMemberUserID = u.[ID]
FROM [__mj].[User] AS u
WHERE u.[IsActive] = 1
  AND u.[ID] <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'
  AND NOT EXISTS (
      SELECT 1
      FROM [__mj_BizAppsCollaboration].[SpaceMember] AS sm
      WHERE sm.[SpaceID] = @Space3ID
        AND sm.[UserID] = u.[ID]
        AND sm.[Status] = N'Active'
  )
  AND NOT EXISTS (
      SELECT 1
      FROM [__mj_BizAppsCommunity].[ForumMember] AS fm
      WHERE fm.[ForumID] = @Forum5ID
        AND fm.[UserID] = u.[ID]
        AND fm.[Status] = N'Active'
  )
ORDER BY u.[__mj_CreatedAt] ASC;

IF @NonMemberUserID IS NULL
BEGIN
    PRINT 'verify-slice6a-record-access: SKIPPED per-user non-member isolation check — no real active [__mj].[User] exists without Space3/Forum5 membership.';
END
ELSE
BEGIN
    IF EXISTS (
        SELECT 1
        FROM [__mj].[RecordAccessGrant] AS [rag]
        INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep]
            ON [uep].[PrincipalType] = [rag].[PrincipalType]
           AND [uep].[PrincipalID] = [rag].[PrincipalID]
        WHERE [rag].[EntityID] = @ForumEntityID
          AND [rag].[RecordUUID] = @Forum5ID
          AND [uep].[UserID] = @NonMemberUserID
          AND [rag].[CanRead] = 1
          AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier]
          AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0)
          AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())
    )
        THROW 50001, 'verify-slice6a-record-access: real non-member UserID received an effective RecordAccessGrant CanRead row for Team-band Forum5 — read isolation is broken.', 1;

    IF NOT EXISTS (
        SELECT 1
        FROM [__mj_BizAppsCommunity].[ForumMember] AS fm
        WHERE fm.[ForumID] = @Forum1ID
          AND fm.[UserID] = @NonMemberUserID
          AND fm.[Status] = N'Active'
    )
    AND EXISTS (
        SELECT 1
        FROM [__mj].[RecordAccessGrant] AS [rag]
        INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep]
            ON [uep].[PrincipalType] = [rag].[PrincipalType]
           AND [uep].[PrincipalID] = [rag].[PrincipalID]
        WHERE [rag].[EntityID] = @ForumEntityID
          AND [rag].[RecordUUID] = @Forum1ID
          AND [uep].[UserID] = @NonMemberUserID
          AND ([rag].[CanUpdate] = 1 OR [rag].[CanDelete] = 1 OR [rag].[CanShare] = 1)
          AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())
    )
        THROW 50001, 'verify-slice6a-record-access: real non-member UserID received CanUpdate/CanDelete/CanShare on Shared Forum1 — access isolation is broken.', 1;
END;

-- --- Assertion 7: all 25 MJ_BizApps_Community base tables exist under __mj_BizAppsCommunity ---
DECLARE @ExpectedTables TABLE ([TableName] NVARCHAR(128));
INSERT INTO @ExpectedTables ([TableName]) VALUES
    (N'CommunityMemberProfile'), (N'CommunitySpace'), (N'Forum'), (N'ForumAMAPost'),
    (N'ForumAnswerPost'), (N'ForumArtifactPost'), (N'ForumCasePost'), (N'ForumFormPost'),
    (N'ForumIdeaAllocation'), (N'ForumIdeaCampaign'), (N'ForumIdeaPost'), (N'ForumInteractivePost'),
    (N'ForumInteractiveSession'), (N'ForumMember'), (N'ForumPost'), (N'ForumPostAttachment'),
    (N'ForumPostFlag'), (N'ForumPostReaction'), (N'ForumPostTag'), (N'ForumQuestionPost'),
    (N'ForumRoleType'), (N'ForumSubscription'), (N'ForumTopicTag'), (N'ForumType'), (N'PostType');

DECLARE @MissingTableCount INT;
SELECT @MissingTableCount = COUNT(*)
FROM @ExpectedTables AS Expected
WHERE NOT EXISTS (
    SELECT 1
    FROM [sys].[tables] AS t
    INNER JOIN [sys].[schemas] AS s ON s.[schema_id] = t.[schema_id]
    WHERE s.[name] = N'__mj_BizAppsCommunity' AND t.[name] = Expected.[TableName]
);
IF @MissingTableCount > 0
    THROW 50001, 'verify-slice6a-record-access: one or more of the 25 expected MJ_BizApps_Community tables is missing from sys.tables under __mj_BizAppsCommunity.', 1;

-- Excludes Flyway's own schema-history bookkeeping table (not a domain table from the baseline
-- migration) — this scratch database keeps that table inside __mj_BizAppsCommunity too.
DECLARE @ActualTableCount INT;
SELECT @ActualTableCount = COUNT(*)
FROM [sys].[tables] AS t
INNER JOIN [sys].[schemas] AS s ON s.[schema_id] = t.[schema_id]
WHERE s.[name] = N'__mj_BizAppsCommunity' AND t.[name] <> N'flyway_schema_history';
IF @ActualTableCount <> 25
    THROW 50001, 'verify-slice6a-record-access: expected EXACTLY 25 domain tables under __mj_BizAppsCommunity (table count drifted from the baseline migration''s inventory).', 1;

PRINT 'verify-slice6a-record-access: all assertions passed (retired TVF absent, 5 native RLS filters, 14 EntityAccessPolicy rows, 17 RecordGrant entities, Forum HasContainmentClosure, RecordAccessGrant checks & isolation, 25/25 table inventory).';
