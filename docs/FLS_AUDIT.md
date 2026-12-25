# Field-Level Security (FLS) & Record-Access Audit — BizApps Community

This audit covers every caller-facing read/write path in `packages/Server/src/`,
`packages/Actions/src/`, and `packages/CoreEntitiesServer/src/` as of Cycle 2 of
Slice `C3`.

## How MemberJunction Enforces FLS

MemberJunction Core (`@memberjunction/core`) enforces FLS natively across all
provider-backed reads and entity operations via:

- `ProviderBase.ResolveRequestDeniedReadFields(params, entity, user)` — gates on
  `entity.FieldLevelSecurityApplies` (NOT raw `EnableFieldLevelSecurity`, so IS-A
  child entities inherit ancestor denials) and calls
  `entity.GetDeniedReadFields(user)`.
- `ProviderBase.ApplyFieldSecurityProjection(rows, params, contextUser)` — strips
  denied columns from every non-entity-object row returned by `RunView`/`RunViews`.
- `DatabaseProviderBase.CanUserReadRecordName(entity, contextUser)` — refuses to
  leak record names when any name field is denied.

Because every handwritten `RunView`, `RunViews`, and `GetEntityObject` call in
`bizapps-community` propagates `contextUser` (or `entity.ContextCurrentUser`) and
never escalates to a system user, MJ Core enforces both RLS and FLS uniformly.

The unused Cycle 1 helper `packages/Server/src/fls-projection.ts` was **removed**
because it had zero production callers and checked raw
`EnableFieldLevelSecurity` instead of `FieldLevelSecurityApplies` /
`EntityInfo.GetDeniedReadFields(user)`.

## Caller-Facing Path Audit

| Package / Surface | File | `contextUser` Propagated? | Field Projection / Exposure |
| --- | --- | --- | --- |
| CodeGen GraphQL entity resolvers | `packages/Server/src/generated/graphql-schemas/__mj_BizAppsCommunity.ts` | Yes — delegates to `super.RunViewByIDGeneric`, `RunViewByNameGeneric`, `RunDynamicViewGeneric` with `userPayload`. | Native MJ Core RLS + FLS projection via `ProviderBase`. |
| `CommunityGraduationResolver.ToggleCommunityPostReaction` | `packages/Server/src/resolvers.ts` | Yes — `GetUserFromPayload`, UUID-validated `contextUser.ID`, rejects unauthenticated callers. | Checks `existingReactions.Success`, `reaction.Delete()`, and `reaction.Save()` results (returning `Success: false` with `LatestResult?.CompleteMessage` on denial); returns explicit DTO (`Success`, `PostID`, `ReactionType`, `Reacted`), never raw entity rows. |
| `CommunityGraduationResolver.GraduateCommunityThread` | `packages/Server/src/resolvers.ts` | Yes — server-derived `CanPromoteToSpace` and `Children.AllowedTypeCodes` using `contextUser`. | Returns explicit DTO (`PromotedToSpaceID`, `TargetSpaceTypeCode`, `SeededTaskID`, `InvitedParticipantCount`, `AlreadyGraduated`). |
| `CommunityGraduationResolver.PromoteCommunityAnswerToCanon` | `packages/Server/src/resolvers.ts` | Yes — loads authoritative Question/Answer/Post rows and checks author or `CanModerateQueue` using `contextUser`. | Returns explicit DTO (`QuestionPostID`, `CanonAnswerPostID`, `AlreadyPromoted`). |
| `CommunityPublicEdgeService.ProjectPublicThreadList` | `packages/Server/src/resolvers.ts` | N/A — pure anonymous projection over already-loaded summaries. | Allowlisted output (`postId`, `forumSlug`, `title`, `isTeaser`, `contentMarkdown`, `replyCount`, `reactionScore`); strips `Team`-band, `Draft`, `PendingModeration`, `AuthorUserID`, `AuthorPersonID`. |
| `CommunityAttachmentServerService` (`QuerySpaceMediaLibrary`, `GetPostAttachments`, `PersistPostAttachments`, `UpdateAttachmentLibraryState`) | `packages/Server/src/attachments.ts` | Yes — `requireValidContextUser` on every entry point; passed to every `RunView`/`RunViews`/`GetEntityObject`. | Explicit `Fields` on all queries except `MJ: Files` (host column sets vary across MJ versions); raw `MJ: Files` rows and `ProviderKey` are never returned — only hydrated `CommunityAttachmentItem` DTOs with sanitized URLs. |
| `AskFirstDeflectionAction` | `packages/Actions/src/custom/AskFirstDeflectionAction.ts` | Yes — requires `params.ContextUser`; passed to every `RunView`/`RunViews`. | Narrow `Fields`; returns explicit output params (`Deflected`, `ConfidenceScore`, `SynthesizedAnswerMarkdown`, `Citations`, suggestions). |
| `ExportCommunityDigestPDFAction` | `packages/Actions/src/custom/ExportCommunityDigestPDFAction.ts` | Yes — requires `params.ContextUser`; passed to `RunView`. | Narrow `Fields`; returns PDF base64 + count + byte length. |
| `LivingThreadSynthesisAction` | `packages/Actions/src/custom/LivingThreadSynthesisAction.ts` | Yes — requires `params.ContextUser`; passed to every `RunView`/`RunViews`/`GetEntityObject`. | Narrow `Fields`; returns synthesis output params. |
| `EpistemicAnswerGradingAction` | `packages/Actions/src/custom/EpistemicAnswerGradingAction.ts` | Yes — requires `params.ContextUser`; passed to every `RunView`/`RunViews`/`GetEntityObject`. | Narrow `Fields`; returns grading output params. |
| `ProcessInboundDigestReplyAction` | `packages/Actions/src/custom/ProcessInboundDigestReplyAction.ts` | Yes — passed to every `RunView`/`RunViews`/`GetEntityObject`. | Narrow `Fields`; returns reply status output params. |
| `SendPersonalizedCommunityDigestAction` | `packages/Actions/src/custom/SendPersonalizedCommunityDigestAction.ts` | Yes — passed to every `RunView`/`RunViews`. | Narrow `Fields`; sends personalized digest scoped to authorized forums. |
| Server entity helpers & subclasses | `packages/CoreEntitiesServer/src/entities/*.ts` | Yes — `loadRows`/`loadBatchRows`/`loadSingleRow` pass `entity.ContextCurrentUser`; `loadEntityById`/`createNewEntity` pass `contextUser`. | Narrow `Fields` on all helper lookups; internal validation/rollup hooks only, never direct caller dumps. |

## Verification

`packages/Server/src/fls-security.test.ts` verifies:

1. Real `CommunityGraduationResolver` mutations reject unauthenticated callers, reject malformed `contextUser.ID` SQL injection payloads, return `Success: false` with `LatestResult.CompleteMessage` when `reaction.Save()` or `reaction.Delete()` is denied, reject restricted users lacking `CanPromoteToSpace` or author/moderator rights, and forward `contextUser` verbatim to every `RunView`/`GetEntityObject`.
2. Real `CommunityAttachmentServerService.QuerySpaceMediaLibrary` excludes `Team`-band and `PrivateForum` entries for a restricted `Shared`-band user, never leaks `ProviderKey`, and propagates the restricted `contextUser` to every `RunView`/`RunViews`.
3. `CommunityPublicEdgeService.ProjectPublicThreadList` strips `Team`-band, `Draft`, and internal author IDs.
4. MJ Core's `ProviderBase.ApplyFieldSecurityProjection` omits denied columns even on an IS-A child entity where `EnableFieldLevelSecurity` is `false` and `FieldLevelSecurityApplies` is `true`.
5. AST scan across `packages/Server/src`, `packages/Actions/src`, and `packages/CoreEntitiesServer/src` confirms every `RunView`/`RunViews`/`GetEntityObject` propagates a non-nullish `contextUser` (requiring 3 arguments for keyed `GetEntityObject` calls and rejecting literal `null`/`undefined`, with synthetic negative self-tests) and every `Server`/`Actions` query specifies explicit `Fields` (except `MJ_FILES_ENTITY`).
