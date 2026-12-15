-- =============================================================================
-- BizApps Community v7.0.x — PostgreSQL CodeGen catch-up
-- =============================================================================
-- Intentionally empty on SQL Server: V202611060001 already created every
-- CodeGen view and stored procedure for these entities there.
--
-- Its PostgreSQL counterpart carries what the PG baseline never had. The
-- V202611060001 conversion skipped all 75 CodeGen procedures ("SKIPPED:
-- procedure"), so on PostgreSQL no Community entity had its spCreate /
-- spUpdate / spDelete functions, and the v7.0.x Metadata_Sync (which calls
-- spCreateForumType and the others) failed on PostgreSQL with 42883.
-- The .pg.sql was produced by
--   mj migrate convert --split --bake-codegen --file <this file>
-- against a PostgreSQL database at V202612081000; the entity list below is
-- what the bake reads (one provenance comment per Community entity).
-- =============================================================================

-- CODE GEN RUN
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Community Member Profiles */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Community Spaces */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum AMA Posts */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Answer Posts */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Artifact Posts */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Case Posts */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Form Posts */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Idea Allocations */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Idea Campaigns */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Idea Posts */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Interactive Posts */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Interactive Sessions */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Members */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Post Attachments */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Post Flags */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Post Reactions */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Posts */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Post Tags */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Question Posts */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Role Types */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forums */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Subscriptions */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Topic Tags */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Forum Types */
/* Base View and spCreate / spUpdate / spDelete for MJ_BizApps_Community: Post Types */
