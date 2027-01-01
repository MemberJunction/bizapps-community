/**
 * Legacy pure-JS `CanPost` access-matrix shadow of the retired
 * `[__mj_BizAppsCommunity].[fnCommunityForumAccess]` TVF (dropped in
 * `migrations/V202612081000__v0.2.x__RecordAccess_Community_Policies_And_Retire_TVF.sql`).
 *
 * Retained for the ARCH-WORLD integration tests (`scripts/world/arch-world-integration.mjs`)
 * and unit regression coverage (`scripts/fn-community-forum-access-shadow.test.mjs`) to verify
 * the forum posting-matrix rules (allowed member, denied non-member, read-only/locked forum,
 * muted member). Live database access enforcement uses Slice 6A native MemberJunction Row-Level
 * Security (`MJ: Entity Access Policies` / `[__mj].[RecordAccessGrant]` /
 * `[__mj].[vwUserEffectivePrincipals]`).
 */

/**
 * @param {{
 *   forumStatus: 'Active' | 'Locked',
 *   spaceReadOnly: boolean,
 *   canContribute: boolean,
 *   forumMemberStatus: 'Active' | 'Muted' | null,
 *   canCreateRootPost: boolean,
 *   canReply: boolean,
 *   postingPolicy: 'Open' | 'Moderated' | 'ReadOnly',
 *   canConfigureForum: boolean,
 * }} params
 * @returns {boolean} whether posting is allowed under the legacy `CanPost` access-matrix rules
 */
export function EvaluateCommunityForumCanPost(params) {
  if (params.forumStatus === 'Locked') return false;
  if (params.spaceReadOnly) return false;
  if (!params.canContribute) return false;
  if (params.forumMemberStatus === 'Muted') return false;
  if (!params.canCreateRootPost && !params.canReply) return false;
  if (params.postingPolicy === 'ReadOnly' && !params.canConfigureForum) return false;
  return true;
}
