import {
  Component, ChangeDetectionStrategy, ChangeDetectorRef, ElementRef, EventEmitter, HostListener,
  Input, OnChanges, OnInit, Output, type SimpleChanges, ViewChild, ViewChildren, QueryList, inject,
} from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { CompositeKey, Metadata, RunView, type UserInfo } from '@memberjunction/core';
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import { MJPageLayoutComponent, MJPageBodyComponent } from '@memberjunction/ng-ui-components';
import type { ResourceData } from '@memberjunction/core-entities';
import type { CommunityAttachmentEntryType, CommunityAttachmentItem } from '@mj-biz-apps/community-core';
import type { CommunityArtifactViewerRequest, ResolvedCommunityArtifactMetadata } from './community-artifact-viewer.ts';
import { CommunityArtifactViewerComponent } from './community-artifact-viewer.component.ts';
import { CommunityAttachmentGalleryComponent } from './community-attachment-gallery.component.ts';
import { CommunityAttachmentPickerComponent } from './community-attachment-picker.component.ts';
import {
  DEMO_ACCESSIBLE_ARTIFACTS, LoadAccessibleArtifactsCatalog, ResolveComposerAttachmentEntryType,
  SyncDraftsForEntryTypeChange, type AccessibleArtifactCatalogItem, type CommunityArtifactCatalogState,
  type DraftCommunityAttachment,
} from './community-attachment-picker.ts';
import { CommunityHubPreferences, type CommunityHubDigestCadence, type CommunityHubTabKey } from './community-hub-preferences.ts';
import {
  BuildPersonalizedDigestPreview, type AskFirstLiveMatch, type LivingThreadSynthesisView,
  type PersonalizedDigestPreviewItem, type PersonalizedDigestProfileSummary, type SendDigestSummaryView,
} from './community-hub-wedge.ts';
import {
  ComputeCampaignWalletSpentOnOthers, IDEA_POST_TYPE_CODE, PersistIdeaAllocationAtomic,
  PersistProposedIdea, type IdeaAllocationAggregateRow,
} from './community-hub-ideation.ts';
import { GraduateThreadViaProvider, PromoteAnswerToCanonViaProvider } from './community-hub-mutations.ts';
import {
  BuildDynamicSpaceDirectory, BuildDynamicTopicTags, BuildEditorialPorchHighlights, COMMUNITY_SPACES_DIRECTORY,
  ComputeNextTrapFocusTarget, DEFAULT_COMMUNITY_SPACE_ICON_CLASS, FilterAskShareTopicTagSuggestions,
  FilterForumsForAskShareEntryType, FindMatchedCanonQuestion, GraduateStreamItem, SanitizeCommunitySpaceColor,
  SanitizeCommunitySpaceIconClass, SanitizeCommunitySpaceImageUrl, SEEDED_COMMUNITY_SESSIONS,
  type AskShareEntryType, type AskShareValidationErrors, type AuthorizedForumOption, type CommunityCommonsItem,
  type CommunityCommonsReply, type CommunityFeaturedHighlight, type CommunitySessionItem,
  type CommunitySpaceDirectoryItem, type CommunitySpaceFilterId, type CommunitySpaceRowProjection,
  type CommunityStreamTypeFilter, type LiveForumTopicTagRow, type MatchedCanonQuestion,
} from './community-hub-commons.ts';
import {
  computeDeflectionMatches, executeDigestPdfExport, executeGradeAnswerWithAI,
  executeSendTestDigest, executeThreadSynthesis, loadGraduatedWorkingSpaceRecord,
} from './community-hub-actions-service.ts';
import {
  buildMergedCommonsItems, resolveTagKeydownAction, submitAskShareViaHub,
  submitDetailReplyViaHub, toggleCommonsItemUpvote,
} from './community-hub-interactions-coordinator.ts';
import {
  COMMUNITY_HUB_TABS, DEFAULT_CAMPAIGN, NO_ACTIVE_CAMPAIGN, SEEDED_FEED_POSTS_FALLBACK,
  SEEDED_IDEATION_FALLBACK, SEEDED_LIVING_DOCS_FALLBACK, SEEDED_QA_CANON_FALLBACK, buildMiniAppSrcdoc,
  type CommunityHubCampaign, type CommunityHubFeedPost, type CommunityHubIdeaItem,
  type CommunityHubLivingDocItem, type CommunityHubQACanonItem, type CommunityHubTabDefinition,
} from './community-hub-models.ts';
import {
  buildDeflectionFallbackMatches, buildDetailArtifactRequestFromItem, getVisibleFocusableElements,
  restoreOverlayTriggerFocus, scheduleOverlayInitialFocus,
} from './community-hub-overlay.ts';
import {
  canStepIdeaVote, computeIdeaNextVoteDeltaCost, computeSteppedIdeaAllocation, createQuestionViaProvider,
  ensurePostTypesLoaded, resolveTargetForumId, saveCoAuthoringDocumentViaProvider, submitAnswerViaProvider,
  upsertLocalUserAllocation,
} from './community-hub-qa-ideation.ts';
import { loadLiveHubState } from './community-hub-state-loader.ts';
import { KnowledgeStreamComponent, type KnowledgeStreamWalletSummaryItem } from './knowledge-stream.component.ts';
import { QaCanonWorkbenchComponent } from './qa-canon-workbench.component.ts';
import { LivingCoAuthoringComponent } from './living-co-authoring.component.ts';
import {
  BuildMediaLibraryEntries, type MediaLibraryEntry, type MediaLibraryKindFilter, type MediaLibraryScopeFilter,
} from './community-media-library.ts';
import { CommunityMediaLibraryComponent } from './community-media-library.component.ts';
import { RenderSafeMarkdownHtml, StripMarkdownToPlainText } from './community-markdown.ts';
import {
  ComputeIdeationWalletSummary, ComputeIdeaPointPresets, ComputeQuadraticEffectiveVotes,
  DEFAULT_CAMPAIGN_BUDGET_POINTS, NormalizeCampaignBudget, type IdeationWalletSummary,
} from './community-hub-workbench.ts';
import { QuadraticVotingSliderComponent } from './widgets/quadratic-voting-slider.component.ts';

export {
  COMMUNITY_HUB_TABS,
  type CommunityHubCampaign, type CommunityHubFeedPost, type CommunityHubIdeaItem,
  type CommunityHubLivingDocItem, type CommunityHubQACanonItem, type CommunityHubTabDefinition,
};

/**
 * Top-level Community Hub resource (`Application.DefaultNavItems[].DriverClass` =
 * `'CommunityHubResource'` in `metadata/applications/.applications.json`). Thin orchestration
 * shell delegating loading, persistence, synthesis, Q&A/ideation, and overlay focus helpers to
 * cohesive `community-hub-*.ts` modules.
 */
@RegisterClass(BaseResourceComponent, 'CommunityHubResource')
@Component({
  standalone: true,
  selector: 'mjc-community-hub-resource',
  imports: [
    CommonModule, FormsModule, MJPageLayoutComponent, MJPageBodyComponent,
    KnowledgeStreamComponent, QaCanonWorkbenchComponent, LivingCoAuthoringComponent,
    QuadraticVotingSliderComponent, CommunityArtifactViewerComponent,
    CommunityAttachmentGalleryComponent, CommunityAttachmentPickerComponent, CommunityMediaLibraryComponent,
  ],
  templateUrl: './community-hub-resource.component.html',
  styleUrl: './community-hub-resource.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommunityHubResource extends BaseResourceComponent implements OnInit, OnChanges {
  @Input() public ScopeSpaceId: string | null = null;
  @Input() public InitialTabKey: CommunityHubTabKey | null = null;
  @Input() public EmbeddedMode = false;
  @Input() public ShowTabBar = true;
  @Output() public readonly embeddedTabRequested = new EventEmitter<CommunityHubTabKey>();
  @Output() public readonly graduatedSpaceOpened = new EventEmitter<{ spaceId: string }>();

  public readonly tabs = COMMUNITY_HUB_TABS;
  public readonly spaceDirectory = COMMUNITY_SPACES_DIRECTORY.filter((s) => s.id !== 'all');
  public activeTabKey: CommunityHubTabKey = COMMUNITY_HUB_TABS[0].key;
  public focusedTabKey: CommunityHubTabKey = COMMUNITY_HUB_TABS[0].key;
  public activeSection: 'hub' | 'spaces' = 'hub';
  public embeddedCollaborationMode = false;
  public activeGraduatedSpaceId: string | null = null;
  public graduatedSpaceRecord: CommunitySpaceRowProjection | null = null;
  public isLoadingGraduatedSpace = false;

  public spaceName = 'MemberJunction Community';
  public activeHeaderSpace: CommunitySpaceDirectoryItem | null = null;
  private readonly failedHeaderAvatarUrls = new Set<string>();
  public isOfflineDemoMode = false;
  public authorizedForums: AuthorizedForumOption[] = [];
  public allowedForumIDs: string[] = [];
  public feedPosts: CommunityHubFeedPost[] = [];
  public selectedFeedPostId: string | null = null;
  public threadSynthesisResult: string | null = null;
  public structuredThreadSynthesis: LivingThreadSynthesisView | null = null;
  public isSynthesizingFeed = false;

  public headerSearchQuery = '';
  public porchCollapsed = true;
  public isExportingDigest = false;
  public digestExportError: string | null = null;
  public isDigestDrawerOpen = false;
  public digestCadence: CommunityHubDigestCadence = 'weekly';
  public digestProfileSummary: PersonalizedDigestProfileSummary | null = null;
  public digestPreviewItems: PersonalizedDigestPreviewItem[] = [];
  public isLoadingDigestPreview = false;
  public isSendingTestDigest = false;
  public sendTestDigestResult: SendDigestSummaryView | null = null;
  public sendTestDigestError: string | null = null;
  public liveAskShareDeflections: AskFirstLiveMatch[] = [];
  private askShareDeflectionNonce = 0;
  private digestPreviewNonce = 0;

  public commonsItems: CommunityCommonsItem[] = [];
  public streamSpaces: CommunitySpaceDirectoryItem[] = [];
  public streamTopics: string[] = [];
  public loadedTopicTags: LiveForumTopicTagRow[] = [];
  public activeSpaceFilter: CommunitySpaceFilterId = 'all';
  private previousSpaceFilterBeforeWorkingSpace: CommunitySpaceFilterId | null = null;
  public activeTopicFilter: string | null = null;
  public activeStreamTypeFilter: CommunityStreamTypeFilter = 'all';
  public sessions: CommunitySessionItem[] = [];
  public isHubLoading = true;
  public catalogState: CommunityArtifactCatalogState = 'idle';
  public hubLoadError: string | null = null;
  public streamActionError: string | null = null;

  public detailSheetItemId: string | null = null;
  public activeArtifactViewerRequest: CommunityArtifactViewerRequest | null = null;
  public activeArtifactViewerMetadata: ResolvedCommunityArtifactMetadata | null = null;
  public detailReplyText = '';
  public detailReplyAttachments: DraftCommunityAttachment[] = [];
  public detailReplyAttachmentError: string | null = null;
  public detailActionMessage: string | null = null;
  public detailErrorMessage: string | null = null;

  public isAskShareModalOpen = false;
  public askShareEntryType: AskShareEntryType = 'Question';
  public askShareTitle = '';
  public askShareSpaceId: CommunitySpaceFilterId = 'architecture-standards';
  public askShareForumId = '';
  public askShareBody = '';
  public askShareTags = '';
  public askShareSelectedTagIds: string[] = [];
  public askShareTagInputFocused = false;
  public askShareTagHighlightIndex = 0;
  public askShareValidationErrors: AskShareValidationErrors = {};
  public askShareError: string | null = null;
  public askShareAttachments: DraftCommunityAttachment[] = [];
  public askShareAttachmentError: string | null = null;
  public accessibleArtifacts: AccessibleArtifactCatalogItem[] = [];

  public qaCanonItems: CommunityHubQACanonItem[] = [];
  public selectedQaId: string | null = null;
  public showQuestionComposer = false;
  public newQuestionTitle = '';
  public newQuestionBody = '';
  public newAnswerBody = '';
  public qaActionMessage: string | null = null;

  public campaigns: CommunityHubCampaign[] = [];
  public selectedCampaignId: string | null = null;
  public ideationItems: CommunityHubIdeaItem[] = [];
  public allUserAllocations: IdeaAllocationAggregateRow[] = [];
  public selectedIdeaId: string | null = null;
  public focusedIdeaId: string | null = null;
  public ideationErrorMessage: string | null = null;
  public ideationLoadFailed = false;
  public showIdeaComposer = false;
  public newIdeaTitle = '';
  public newIdeaSummary = '';
  public persistenceErrorMessage: string | null = null;
  private readonly postTypeIdByCode = new Map<string, string>();
  private readonly userAddedCommonsItems: CommunityCommonsItem[] = [];
  private readonly forumSpaceIdByForumId = new Map<string, string>();
  private readonly spaceNameById = new Map<string, string>();
  private readonly repliesByRootPostId = new Map<string, CommunityCommonsReply[]>();
  private readonly upvotedPostIds = new Set<string>();
  private readonly tagNamesByPostId = new Map<string, string[]>();
  private readonly attachmentsByPostId = new Map<string, CommunityAttachmentItem[]>();
  private readonly authoredPostIds = new Set<string>();
  private currentUserId: string | null = null;

  public mediaLibraryEntries: MediaLibraryEntry[] = [];
  public mediaLibraryKindFilter: MediaLibraryKindFilter = 'all';
  public mediaLibraryScopeFilter: MediaLibraryScopeFilter = 'all';
  public mediaLibrarySearchQuery = '';

  public livingDocItems: CommunityHubLivingDocItem[] = [];
  public selectedLivingDocId: string | null = null;
  public editingDocMarkdown = '';
  public docActionMessage: string | null = null;
  public formRespondentName = '';
  public formConfidenceRating = 'High';
  public formComments = '';
  public formSubmissionCount = 0;
  public formSubmittedMessage: string | null = null;
  public sandboxedMiniAppSrcdoc: SafeHtml | null = null;
  private miniAppResetNonce = 0;
  private loadHubStateVersion = 0;
  private cachedDetailArtifactRequestKey: string | null = null;
  private cachedDetailArtifactRequest: CommunityArtifactViewerRequest | null = null;

  @ViewChildren('tabButton') private tabButtons!: QueryList<ElementRef<HTMLButtonElement>>;
  @ViewChildren('ideaButton') private ideaButtons!: QueryList<ElementRef<HTMLButtonElement>>;
  @ViewChild('detailSheetDialog') private detailSheetDialog?: ElementRef<HTMLElement>;
  @ViewChild('askShareDialog') private askShareDialog?: ElementRef<HTMLElement>;
  @ViewChild('digestDrawerDialog') private digestDrawerDialog?: ElementRef<HTMLElement>;
  @ViewChild(KnowledgeStreamComponent) private knowledgeStreamRef?: KnowledgeStreamComponent;

  private lastDetailTrigger: HTMLElement | null = null;
  private lastAskShareTrigger: HTMLElement | null = null;
  private lastDigestTrigger: HTMLElement | null = null;
  private readonly preferences = new CommunityHubPreferences();
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly doc = inject(DOCUMENT);
  private isInitialized = false;

  public get hasActiveCampaign(): boolean { return this.campaigns.length > 0; }
  public get activeCampaign(): CommunityHubCampaign {
    if (this.campaigns.length === 0) return this.isOfflineDemoMode ? DEFAULT_CAMPAIGN : NO_ACTIVE_CAMPAIGN;
    const selected = this.campaigns.find((c) => this.selectedCampaignId && UUIDsEqual(c.id, this.selectedCampaignId)) ?? this.campaigns[0];
    const normalizedBudget = NormalizeCampaignBudget(selected.budgetPoints, DEFAULT_CAMPAIGN_BUDGET_POINTS);
    return normalizedBudget === selected.budgetPoints ? selected : { ...selected, budgetPoints: normalizedBudget };
  }
  public get visibleIdeationItems(): CommunityHubIdeaItem[] {
    return this.activeCampaign.id ? this.ideationItems.filter((i) => UUIDsEqual(i.campaignId, this.activeCampaign.id)) : [];
  }
  public get walletSummary(): IdeationWalletSummary {
    return !this.hasActiveCampaign && !this.isOfflineDemoMode
      ? { budgetPoints: 0, spentPoints: 0, remainingPoints: 0, utilizationPct: 0, backedIdeasCount: 0 }
      : ComputeIdeationWalletSummary(this.visibleIdeationItems, this.activeCampaign.budgetPoints);
  }
  public get remainingWalletPoints(): number { return this.walletSummary.remainingPoints; }
  public get selectedIdeaPointPresets(): number[] {
    return this.selectedIdeaItem ? ComputeIdeaPointPresets({ mode: this.activeCampaign.allocationMode, currentPoints: this.pointsOnSelectedIdea, remainingBudget: this.remainingWalletPoints, maxPointsPerIdea: this.activeCampaign.maxPointsPerIdea, budgetPoints: this.activeCampaign.budgetPoints }) : [];
  }
  public get walletSummaryIdeas(): ReadonlyArray<KnowledgeStreamWalletSummaryItem> {
    return this.visibleIdeationItems.map((i) => ({ id: i.id, title: i.title, myPointsAllocated: i.myPointsAllocated }));
  }
  public get matchedCanonQuestion(): MatchedCanonQuestion | null { return FindMatchedCanonQuestion(this.headerSearchQuery, this.qaCanonItems, this.commonsItems); }
  public get featuredHighlights(): ReadonlyArray<CommunityFeaturedHighlight> {
    return BuildEditorialPorchHighlights({ commonsItems: this.commonsItems, qaCanonItems: this.qaCanonItems, livingDocItems: this.livingDocItems });
  }
  public get detailSheetItem(): CommunityCommonsItem | null {
    return this.detailSheetItemId ? (this.commonsItems.find((i) => i.id === this.detailSheetItemId) ?? null) : null;
  }
  public get relatedDetailItems(): ReadonlyArray<CommunityCommonsItem> {
    const active = this.detailSheetItem;
    if (!active) return [];
    const others = this.commonsItems.filter((item) => item.id !== active.id);
    return [...others.filter((i) => i.spaceId === active.spaceId), ...others.filter((i) => i.spaceId !== active.spaceId)].slice(0, 4);
  }
  public get hasActiveOverlay(): boolean { return Boolean(this.isAskShareModalOpen || this.isDigestDrawerOpen || this.isArtifactViewerOpen); }
  public get isArtifactViewerOpen(): boolean { return this.activeArtifactViewerRequest !== null; }
  public get activeCurrentUser(): UserInfo | null { return Metadata.Provider?.CurrentUser ?? null; }
  public renderMarkdown(markdown: string | null | undefined): string { return RenderSafeMarkdownHtml(markdown); }
  public stripMarkdown(markdown: string | null | undefined): string { return StripMarkdownToPlainText(markdown); }
  public get topDigestMatchTitle(): string | null { return this.digestPreviewItems[0]?.title ?? null; }
  public get topDigestMatchScorePct(): number { return this.digestPreviewItems[0]?.matchScorePct ?? 0; }
  public get askShareDeflectionMatches(): ReadonlyArray<AskFirstLiveMatch> {
    return this.liveAskShareDeflections.length > 0 ? this.liveAskShareDeflections : buildDeflectionFallbackMatches(this.askShareTitle, this.qaCanonItems);
  }
  public get selectedFeedPost(): CommunityHubFeedPost | null { return this.feedPosts.find((p) => p.id === this.selectedFeedPostId) ?? this.feedPosts[0] ?? null; }
  public get selectedQaItem(): CommunityHubQACanonItem | null { return this.qaCanonItems.find((q) => q.id === this.selectedQaId) ?? this.qaCanonItems[0] ?? null; }
  public get selectedIdeaItem(): CommunityHubIdeaItem | null { return this.ideationItems.find((i) => i.id === this.selectedIdeaId) ?? null; }
  public get selectedLivingDoc(): CommunityHubLivingDocItem | null { return this.livingDocItems.find((d) => d.id === this.selectedLivingDocId) ?? this.livingDocItems[0] ?? null; }
  public get pointsOnSelectedIdea(): number { return this.selectedIdeaItem?.myPointsAllocated ?? 0; }
  public get pointsOnOtherIdeas(): number {
    const campaignIdeaIds = new Set(this.ideationItems.filter((i) => UUIDsEqual(i.campaignId, this.activeCampaign.id)).map((i) => i.id));
    if (this.allUserAllocations.length > 0 && campaignIdeaIds.size > 0) {
      return ComputeCampaignWalletSpentOnOthers({ campaignIdeaIds, userAllocations: this.allUserAllocations, excludeIdeaId: this.selectedIdeaId });
    }
    return this.ideationItems.filter((i) => UUIDsEqual(i.campaignId, this.activeCampaign.id) && i.id !== this.selectedIdeaId).reduce((sum, i) => sum + i.myPointsAllocated, 0);
  }
  public get headerSpaceAvatarUrl(): string | null {
    const url = this.activeHeaderSpace?.imageUrl ?? null;
    return !url || this.failedHeaderAvatarUrls.has(url) ? null : url;
  }
  public get headerSpaceIconClass(): string | null { return this.activeHeaderSpace?.iconClass ?? null; }
  public get headerSpaceColor(): string | null { return this.activeHeaderSpace?.color ?? null; }
  public onHeaderAvatarError(url: string): void { if (url) { this.failedHeaderAvatarUrls.add(url); this.cdr.markForCheck(); } }
  public get graduatedSpaceAvatarUrl(): string | null {
    const url = SanitizeCommunitySpaceImageUrl(this.graduatedSpaceRecord?.ImageURL);
    return !url || this.failedHeaderAvatarUrls.has(url) ? null : url;
  }
  public get graduatedSpaceIconClass(): string { return SanitizeCommunitySpaceIconClass(this.graduatedSpaceRecord?.IconClass) ?? DEFAULT_COMMUNITY_SPACE_ICON_CLASS; }
  public get graduatedSpaceColor(): string | null { return SanitizeCommunitySpaceColor(this.graduatedSpaceRecord?.Color); }

  public override ngOnInit(): void {
    super.ngOnInit();
    queueMicrotask(() => {
      this.NotifyLoadStarted();
      this.isInitialized = true;
      this.restoreUserPreferences();
      if (this.InitialTabKey && this.tabs.some((t) => t.key === this.InitialTabKey)) {
        this.activeTabKey = this.InitialTabKey;
        this.focusedTabKey = this.InitialTabKey;
      }
      void this.loadHubState().finally(() => this.NotifyLoadComplete());
    });
  }

  public ngOnChanges(changes: SimpleChanges): void {
    if (changes['InitialTabKey'] && this.InitialTabKey && this.tabs.some((t) => t.key === this.InitialTabKey)) {
      this.activeTabKey = this.InitialTabKey;
      this.focusedTabKey = this.InitialTabKey;
      this.cdr.markForCheck();
    }
    if (this.isInitialized && changes['ScopeSpaceId']) void this.loadHubState();
  }

  private restoreUserPreferences(): void {
    const saved = this.preferences.GetActiveTab();
    if (saved && this.tabs.some((tab) => tab.key === saved)) { this.activeTabKey = saved; this.focusedTabKey = saved; }
    this.porchCollapsed = this.preferences.GetPorchCollapsed(true);
    const savedCadence = this.preferences.GetDigestCadence();
    if (savedCadence) this.digestCadence = savedCadence;
    const savedTopic = this.preferences.GetActiveTopicFilter();
    if (savedTopic) this.activeTopicFilter = savedTopic;
    const savedLibKind = this.preferences.GetMediaLibraryKind();
    if (savedLibKind) this.mediaLibraryKindFilter = savedLibKind;
    const savedLibScope = this.preferences.GetMediaLibraryScope();
    if (savedLibScope) this.mediaLibraryScopeFilter = savedLibScope;
  }

  private rebuildMediaLibraryEntries(): void {
    this.mediaLibraryEntries = BuildMediaLibraryEntries({
      commonsItems: this.commonsItems, currentUserId: this.currentUserId, authoredPostIds: this.authoredPostIds,
      spaceNameById: this.spaceNameById, isOfflineDemoMode: this.isOfflineDemoMode,
    });
  }

  private rebuildCommonsItems(): void {
    this.commonsItems = buildMergedCommonsItems({
      feedPosts: this.feedPosts, qaCanonItems: this.qaCanonItems, ideationItems: this.ideationItems,
      livingDocItems: this.livingDocItems, userAddedCommonsItems: this.userAddedCommonsItems,
      isOfflineDemoMode: this.isOfflineDemoMode, upvotedPostIds: this.upvotedPostIds,
      repliesByRootPostId: this.repliesByRootPostId, tagNamesByPostId: this.tagNamesByPostId,
      attachmentsByPostId: this.attachmentsByPostId, spaceNameById: this.spaceNameById,
      forumSpaceIdByForumId: this.forumSpaceIdByForumId,
    });
    this.rebuildMediaLibraryEntries();
    void this.refreshDigestPreview();
  }

  private resetTransientSpaceState(): void {
    this.userAddedCommonsItems.length = 0; this.forumSpaceIdByForumId.clear(); this.spaceNameById.clear();
    this.activeHeaderSpace = null; this.failedHeaderAvatarUrls.clear(); this.repliesByRootPostId.clear();
    this.upvotedPostIds.clear(); this.tagNamesByPostId.clear(); this.attachmentsByPostId.clear();
    this.authoredPostIds.clear(); this.mediaLibraryEntries = []; this.detailSheetItemId = null;
    this.detailReplyText = ''; this.detailReplyAttachments = []; this.detailReplyAttachmentError = null;
    this.detailActionMessage = null; this.detailErrorMessage = null; this.streamActionError = null;
    this.hubLoadError = null; this.threadSynthesisResult = null; this.structuredThreadSynthesis = null;
    this.qaActionMessage = null; this.docActionMessage = null; this.formSubmittedMessage = null;
    this.ideationErrorMessage = null; this.showQuestionComposer = false; this.showIdeaComposer = false;
    this.askShareAttachments = []; this.askShareAttachmentError = null; this.catalogState = 'idle';
    this.accessibleArtifacts = []; this.sendTestDigestResult = null; this.sendTestDigestError = null;
  }

  public retryHubLoad(): void { if (!this.isHubLoading) void this.loadHubState(); }

  public async requestArtifactCatalog(): Promise<void> {
    if (this.isOfflineDemoMode || this.catalogState === 'loading' || this.catalogState === 'ready') return;
    const provider = Metadata.Provider;
    const user = provider?.CurrentUser;
    if (!provider || !user) return;
    const version = this.loadHubStateVersion;
    this.catalogState = 'loading';
    this.cdr.markForCheck();
    try {
      const catalog = await LoadAccessibleArtifactsCatalog(RunView.FromMetadataProvider(provider), user, new Metadata().EntityByName('MJ: Artifacts')?.ID);
      if (version !== this.loadHubStateVersion) return;
      this.accessibleArtifacts = catalog;
      this.catalogState = 'ready';
    } catch {
      if (version === this.loadHubStateVersion) this.catalogState = 'error';
    } finally {
      if (version === this.loadHubStateVersion) this.cdr.markForCheck();
    }
  }

  private async loadHubState(): Promise<void> {
    const loadVersion = ++this.loadHubStateVersion;
    this.isHubLoading = true;
    this.cdr.markForCheck();
    try {
      this.resetTransientSpaceState();
      const provider = Metadata.Provider;
      if (!provider) { this.applySeededFallback(); return; }
      const user: UserInfo | undefined = provider.CurrentUser;
      this.isOfflineDemoMode = false;
      this.currentUserId = user?.ID ?? null;
      if (!user) { this.clearLiveHubData('Authenticated user session is required to load Community Hub.', [], []); return; }

      const loaded = await loadLiveHubState({
        provider, user, scopeSpaceId: this.ScopeSpaceId, fallbackSpaceName: this.spaceName,
        authoredPostIds: this.authoredPostIds, repliesByRootPostId: this.repliesByRootPostId,
        upvotedPostIds: this.upvotedPostIds, tagNamesByPostId: this.tagNamesByPostId,
        attachmentsByPostId: this.attachmentsByPostId, isStale: () => loadVersion !== this.loadHubStateVersion,
      });
      if (loaded.stale || loadVersion !== this.loadHubStateVersion) return;

      this.postTypeIdByCode.clear(); for (const [k, v] of loaded.postTypeIdEntries) this.postTypeIdByCode.set(k, v);
      this.spaceNameById.clear(); for (const [k, v] of loaded.spaceNameEntries) this.spaceNameById.set(k, v);
      this.forumSpaceIdByForumId.clear(); for (const [k, v] of loaded.forumSpaceIdEntries) this.forumSpaceIdByForumId.set(k, v);
      this.loadedTopicTags = loaded.loadedTopicTags; this.streamSpaces = loaded.streamSpaces;
      this.streamTopics = loaded.streamTopics; this.authorizedForums = loaded.authorizedForums;
      this.allowedForumIDs = loaded.allowedForumIDs; this.spaceName = loaded.spaceName;
      this.activeHeaderSpace = loaded.activeHeaderSpace;
      if (loaded.forumError) { this.clearLiveHubData(loaded.forumError, this.streamSpaces, this.streamTopics); return; }
      this.hubLoadError = loaded.hubLoadError;
      this.feedPosts = loaded.feedPosts; this.selectedFeedPostId = this.feedPosts[0]?.id ?? null;
      this.qaCanonItems = loaded.qaCanonItems; this.selectedQaId = this.qaCanonItems[0]?.id ?? null;
      this.campaigns = loaded.campaigns;
      if (!this.campaigns.some((c) => this.selectedCampaignId && UUIDsEqual(c.id, this.selectedCampaignId))) this.selectedCampaignId = this.campaigns[0]?.id ?? null;
      this.ideationItems = loaded.ideationItems; this.allUserAllocations = loaded.allUserAllocations;
      this.ideationLoadFailed = loaded.ideationLoadFailed; this.ideationErrorMessage = loaded.ideationErrorMessage;
      this.livingDocItems = loaded.livingDocItems; this.sessions = [];
      this.rebuildCommonsItems(); this.syncSelectionDefaults();
    } catch (err) {
      if (loadVersion !== this.loadHubStateVersion) return;
      this.clearLiveHubData(err instanceof Error ? err.message : 'Failed to load Community Hub state.', this.streamSpaces, this.streamTopics);
    } finally {
      if (loadVersion === this.loadHubStateVersion) { this.isHubLoading = false; this.cdr.markForCheck(); }
    }
  }

  private clearLiveHubData(errorMessage: string | null, spaces: CommunitySpaceDirectoryItem[], topics: string[]): void {
    this.isOfflineDemoMode = false; this.feedPosts = []; this.selectedFeedPostId = null;
    this.qaCanonItems = []; this.selectedQaId = null; this.ideationItems = []; this.allUserAllocations = [];
    this.campaigns = []; this.selectedCampaignId = null; this.livingDocItems = []; this.sessions = [];
    this.streamSpaces = spaces.length > 0 ? spaces : BuildDynamicSpaceDirectory({ isOfflineDemoMode: false });
    this.streamTopics = topics; this.hubLoadError = errorMessage;
    if (errorMessage) { this.ideationLoadFailed = true; this.ideationErrorMessage = errorMessage; }
    this.rebuildCommonsItems(); this.syncSelectionDefaults(); this.cdr.markForCheck();
  }

  private applySeededFallback(): void {
    this.resetTransientSpaceState(); this.isOfflineDemoMode = true; this.currentUserId = 'demo-member';
    this.accessibleArtifacts = [...DEMO_ACCESSIBLE_ARTIFACTS]; this.authorizedForums = []; this.allowedForumIDs = [];
    this.loadedTopicTags = []; this.streamSpaces = BuildDynamicSpaceDirectory({ isOfflineDemoMode: true });
    this.streamTopics = BuildDynamicTopicTags({ isOfflineDemoMode: true });
    this.sessions = SEEDED_COMMUNITY_SESSIONS.map((s) => ({ ...s }));
    this.campaigns = [{ ...DEFAULT_CAMPAIGN }]; this.selectedCampaignId = DEFAULT_CAMPAIGN.id;
    this.allUserAllocations = []; this.feedPosts = SEEDED_FEED_POSTS_FALLBACK.map((p) => ({ ...p }));
    this.selectedFeedPostId = this.feedPosts[0]?.id ?? null;
    this.qaCanonItems = SEEDED_QA_CANON_FALLBACK.map((q) => ({ ...q })); this.selectedQaId = this.qaCanonItems[0]?.id ?? null;
    this.ideationItems = SEEDED_IDEATION_FALLBACK.map((i) => ({ ...i }));
    this.livingDocItems = SEEDED_LIVING_DOCS_FALLBACK.map((d) => ({ ...d }));
    this.rebuildCommonsItems(); this.syncSelectionDefaults(); this.cdr.markForCheck();
  }

  private syncSelectionDefaults(): void {
    const firstVisibleIdea = this.visibleIdeationItems[0]?.id ?? null;
    this.selectedIdeaId = firstVisibleIdea; this.focusedIdeaId = firstVisibleIdea;
    if (this.livingDocItems.length === 0) { this.selectedLivingDocId = null; this.editingDocMarkdown = ''; this.sandboxedMiniAppSrcdoc = null; }
    else if (!this.livingDocItems.some((d) => d.id === this.selectedLivingDocId)) this.SelectLivingDoc(this.livingDocItems[0].id);
  }

  public onHeaderSearchChange(query: string): void { this.headerSearchQuery = query; this.cdr.markForCheck(); }
  public clearHeaderSearch(): void { this.headerSearchQuery = ''; this.cdr.markForCheck(); }
  public openMatchedCanonSpotlight(): void {
    const matched = this.matchedCanonQuestion;
    if (!matched) return;
    if (this.commonsItems.some((i) => i.id === matched.sourceItemId)) this.openDetailSheet(matched.sourceItemId);
    else this.jumpToQaCanon(matched.id);
  }
  public jumpToQaCanon(qaId?: string | null): void {
    if (qaId && this.qaCanonItems.some((q) => q.id === qaId)) this.selectedQaId = qaId;
    this.SelectTab('qa-canon-workbench'); this.cdr.markForCheck();
  }
  public togglePorch(): void {
    this.porchCollapsed = !this.porchCollapsed; void this.preferences.SetPorchCollapsed(this.porchCollapsed); this.cdr.markForCheck();
  }
  public openHighlight(highlight: CommunityFeaturedHighlight): void {
    if (this.commonsItems.some((i) => i.id === highlight.targetItemId)) this.openDetailSheet(highlight.targetItemId);
    else this.SelectTab(highlight.targetTab);
  }

  public async exportDigestPdf(): Promise<void> {
    if (this.isExportingDigest) return;
    this.isExportingDigest = true; this.digestExportError = null; this.cdr.markForCheck();
    try {
      const outcome = await executeDigestPdfExport({ spaceName: this.spaceName.trim() || 'MemberJunction Community', allowedForumIDs: this.allowedForumIDs });
      this.digestExportError = outcome.error;
    } catch (err) { this.digestExportError = err instanceof Error ? err.message : 'Digest export failed.'; }
    finally { this.isExportingDigest = false; this.cdr.markForCheck(); }
  }

  public setSpaceFilter(spaceId: CommunitySpaceFilterId): void { this.activeSpaceFilter = spaceId; this.cdr.markForCheck(); }
  public setTopicFilter(topic: string | null): void { this.activeTopicFilter = topic; void this.preferences.SetActiveTopicFilter(topic); this.cdr.markForCheck(); }
  public setStreamTypeFilter(streamType: CommunityStreamTypeFilter): void { this.activeStreamTypeFilter = streamType; this.cdr.markForCheck(); }
  public resetCommonsFilters(): void {
    this.activeSpaceFilter = 'all'; this.activeTopicFilter = null; this.activeStreamTypeFilter = 'all';
    this.headerSearchQuery = ''; void this.preferences.SetActiveTopicFilter(null); this.cdr.markForCheck();
  }
  public setMediaLibraryKindFilter(kind: MediaLibraryKindFilter): void { this.mediaLibraryKindFilter = kind; void this.preferences.SetMediaLibraryKind(kind); this.cdr.markForCheck(); }
  public setMediaLibraryScopeFilter(scope: MediaLibraryScopeFilter): void { this.mediaLibraryScopeFilter = scope; void this.preferences.SetMediaLibraryScope(scope); this.cdr.markForCheck(); }
  public setMediaLibrarySearchQuery(query: string): void { this.mediaLibrarySearchQuery = query; this.cdr.markForCheck(); }
  public resetMediaLibraryFilters(): void {
    this.activeSpaceFilter = 'all'; this.mediaLibraryKindFilter = 'all'; this.mediaLibraryScopeFilter = 'all';
    this.mediaLibrarySearchQuery = ''; void this.preferences.SetMediaLibraryKind('all'); void this.preferences.SetMediaLibraryScope('all'); this.cdr.markForCheck();
  }
  public openMediaLibraryThread(sourceItemId: string): void { this.openDetailSheet(sourceItemId); }

  public async refreshDigestPreview(): Promise<void> {
    const nonce = ++this.digestPreviewNonce;
    this.isLoadingDigestPreview = true; this.cdr.markForCheck();
    const user = Metadata.Provider?.CurrentUser;
    try {
      const preview = await BuildPersonalizedDigestPreview({ userId: user?.ID ?? 'demo-member', userName: user?.Name ?? 'Community Member', commonsItems: this.commonsItems, explicitTopicTags: this.activeTopicFilter ? [this.activeTopicFilter] : [], maxItems: 5 });
      if (nonce !== this.digestPreviewNonce) return;
      this.digestProfileSummary = preview.profile; this.digestPreviewItems = preview.items;
    } finally { if (nonce === this.digestPreviewNonce) { this.isLoadingDigestPreview = false; this.cdr.markForCheck(); } }
  }

  public openDigestDrawer(): void {
    if (!this.isDigestDrawerOpen) this.lastDigestTrigger = this.captureTrigger();
    this.isDigestDrawerOpen = true; this.sendTestDigestError = null; this.cdr.markForCheck();
    void this.refreshDigestPreview(); scheduleOverlayInitialFocus(() => this.digestDrawerDialog?.nativeElement, this.doc);
  }
  public closeDigestDrawer(): void {
    const trigger = this.lastDigestTrigger; this.lastDigestTrigger = null; this.isDigestDrawerOpen = false;
    this.cdr.markForCheck(); restoreOverlayTriggerFocus(trigger, '#mjc-header-digest-btn', this.doc);
  }
  public setDigestCadence(cadence: CommunityHubDigestCadence): void { this.digestCadence = cadence; void this.preferences.SetDigestCadence(cadence); this.cdr.markForCheck(); }
  public openDigestItemInDetail(sourceItemId: string): void { this.lastDigestTrigger = null; this.isDigestDrawerOpen = false; this.openDetailSheet(sourceItemId); }

  public async sendTestDigest(): Promise<void> {
    if (this.isSendingTestDigest) return;
    this.isSendingTestDigest = true; this.sendTestDigestError = null; this.sendTestDigestResult = null; this.cdr.markForCheck();
    try {
      const outcome = await executeSendTestDigest({ spaceName: this.spaceName.trim() || 'MemberJunction Community', allowedForumIDs: this.allowedForumIDs, scopeSpaceId: this.ScopeSpaceId, digestPreviewItems: this.digestPreviewItems });
      this.sendTestDigestResult = outcome.result; this.sendTestDigestError = outcome.error;
    } catch (err) { this.sendTestDigestError = err instanceof Error ? err.message : 'Failed to dispatch test digest.'; }
    finally { this.isSendingTestDigest = false; this.cdr.markForCheck(); }
  }

  public async upvoteCommonsItem(itemId: string): Promise<void> {
    this.streamActionError = null; this.detailErrorMessage = null;
    const item = this.commonsItems.find((i) => i.id === itemId);
    if (!item) return;
    const result = await toggleCommonsItemUpvote(item);
    if (!result.success) {
      const msg = result.errorMessage ?? 'Failed to update reaction on server.';
      this.streamActionError = msg; if (this.detailSheetItemId === itemId) this.detailErrorMessage = msg;
      this.cdr.markForCheck(); return;
    }
    const postKey = item.sourcePostId.toLowerCase();
    if (!result.offlineFallback) { if (result.upvotedByMe) this.upvotedPostIds.add(postKey); else this.upvotedPostIds.delete(postKey); }
    this.commonsItems = this.commonsItems.map((e) => (e.id === itemId ? { ...e, upvotedByMe: result.upvotedByMe, upvoteCount: result.upvoteCount } : e));
    this.cdr.markForCheck();
  }
  public toggleSessionRsvp(sessionId: string): void {
    this.sessions = this.sessions.map((s) => (s.id === sessionId ? { ...s, rsvped: !s.rsvped } : s)); this.cdr.markForCheck();
  }

  @HostListener('document:keydown.escape')
  public onDocumentEscape(): void {
    if (this.doc?.querySelector('.mjc-att-modal-backdrop, .mjc-lib-modal-backdrop')) return;
    if (this.isArtifactViewerOpen) { this.closeArtifactViewerDrawer(); return; }
    if (this.isDigestDrawerOpen) { this.closeDigestDrawer(); return; }
    if (this.isAskShareModalOpen) { this.closeAskShareModal(); return; }
    if (this.detailSheetItemId) this.closeDetailSheet();
  }

  public buildDetailArtifactRequest(item: CommunityCommonsItem): CommunityArtifactViewerRequest {
    const built = buildDetailArtifactRequestFromItem(item);
    if (this.cachedDetailArtifactRequest && this.cachedDetailArtifactRequestKey === built.key) return this.cachedDetailArtifactRequest;
    this.cachedDetailArtifactRequestKey = built.key; this.cachedDetailArtifactRequest = built.request;
    return built.request;
  }
  public openArtifactViewerForCommonsItem(item: CommunityCommonsItem): void { this.openArtifactViewerDrawer(this.buildDetailArtifactRequest(item), item.artifactMetadata ?? null); }
  public openArtifactViewerDrawer(request: CommunityArtifactViewerRequest, metadata?: ResolvedCommunityArtifactMetadata | null): void {
    this.activeArtifactViewerRequest = request;
    this.activeArtifactViewerMetadata = metadata !== undefined ? metadata : (this.livingDocItems.find((d) => d.id === request.postId)?.artifactMetadata ?? null);
    this.cdr.markForCheck();
  }
  public closeArtifactViewerDrawer(): void { if (!this.activeArtifactViewerRequest) return; this.activeArtifactViewerRequest = null; this.activeArtifactViewerMetadata = null; this.cdr.markForCheck(); }

  public openDetailSheet(itemId: string): void {
    if (!this.detailSheetItemId) this.lastDetailTrigger = this.captureTrigger();
    this.detailSheetItemId = itemId; this.detailReplyText = ''; this.detailActionMessage = null; this.detailErrorMessage = null; this.cdr.markForCheck();
    queueMicrotask(() => { const hubEl = this.doc?.querySelector<HTMLElement>('.mjc-community-hub'); if (hubEl && typeof hubEl.scrollTo === 'function') hubEl.scrollTo({ top: 0 }); });
    scheduleOverlayInitialFocus(() => this.detailSheetDialog?.nativeElement, this.doc);
  }
  public closeDetailSheet(): void {
    const trigger = this.lastDetailTrigger; this.lastDetailTrigger = null; this.detailSheetItemId = null;
    this.detailReplyText = ''; this.detailActionMessage = null; this.detailErrorMessage = null;
    this.structuredThreadSynthesis = null; this.cdr.markForCheck(); restoreOverlayTriggerFocus(trigger, '.mjc-inspect-btn', this.doc);
  }

  public openGraduatedSpace(event: Event, promotedSpaceId: string): void {
    event.preventDefault();
    const spaceId = promotedSpaceId?.trim();
    if (!spaceId) return;
    this.previousSpaceFilterBeforeWorkingSpace = this.activeSpaceFilter;
    this.activeSection = 'spaces';
    this.embeddedCollaborationMode = true;
    this.activeGraduatedSpaceId = spaceId;
    this.activeSpaceFilter = spaceId; this.graduatedSpaceRecord = null; this.closeDetailSheet();
    this.graduatedSpaceOpened.emit({ spaceId }); this.notifyHostNavigationForWorkingSpace(spaceId);
    this.isLoadingGraduatedSpace = Boolean(Metadata.Provider?.CurrentUser); this.cdr.markForCheck();
    void loadGraduatedWorkingSpaceRecord({ spaceId, spaceNameById: this.spaceNameById }).then((record) => {
      if (this.activeGraduatedSpaceId !== spaceId) return;
      this.graduatedSpaceRecord = record; this.isLoadingGraduatedSpace = false; this.cdr.markForCheck();
    });
  }
  public closeGraduatedWorkingSpace(): void {
    this.activeSection = 'hub'; this.embeddedCollaborationMode = false; this.activeGraduatedSpaceId = null;
    this.activeSpaceFilter = this.previousSpaceFilterBeforeWorkingSpace ?? 'all'; this.previousSpaceFilterBeforeWorkingSpace = null; this.cdr.markForCheck();
  }
  public openCollaborationSpaceRecord(spaceId: string): void {
    if (spaceId?.trim()) try { this.navigationService?.OpenEntityRecord?.('MJ_BizApps_Collaboration: Spaces', CompositeKey.FromID(spaceId.trim())); } catch { /* ignore */ }
  }
  private notifyHostNavigationForWorkingSpace(spaceId: string): void {
    try {
      this.navigationService?.SetAgentContext?.(this, { activeSection: 'spaces', embeddedCollaborationMode: true, activeSpaceId: spaceId });
      if (typeof this.navigationService?.SwitchToApp === 'function') void this.navigationService.SwitchToApp('94F5906B-38AB-4A9F-BFCA-3D395BBBC198', 'Spaces', { view: 'space', space: spaceId, tab: 'overview' }).catch(() => undefined);
    } catch { /* ignore */ }
  }

  public async submitDetailReply(targetItemId?: string, replyTextOverride?: string, replyAttachmentsOverride?: ReadonlyArray<DraftCommunityAttachment>): Promise<void> {
    const item = targetItemId ? (this.commonsItems.find((e) => e.id === targetItemId) ?? null) : this.detailSheetItem;
    const text = (replyTextOverride ?? this.detailReplyText).trim();
    if (!item || !text) return;
    if (replyAttachmentsOverride === undefined && this.detailReplyAttachmentError) {
      this.detailErrorMessage = this.detailReplyAttachmentError; this.streamActionError = this.detailReplyAttachmentError; this.cdr.markForCheck(); return;
    }
    this.detailActionMessage = null; this.detailErrorMessage = null; this.streamActionError = null;
    const outcome = await submitDetailReplyViaHub({
      item, text, drafts: replyAttachmentsOverride ?? this.detailReplyAttachments, authorizedForums: this.authorizedForums,
      forumSpaceIdByForumId: this.forumSpaceIdByForumId, postTypeIdByCode: this.postTypeIdByCode,
      authoredPostIds: this.authoredPostIds, attachmentsByPostId: this.attachmentsByPostId,
    });
    if (!outcome.success) {
      const errMsg = outcome.errorMessage ?? 'Failed to save reply on server.';
      this.detailErrorMessage = errMsg; this.streamActionError = errMsg; this.cdr.markForCheck(); return;
    }
    if (!outcome.offlineFallback) this.repliesByRootPostId.set(item.sourcePostId.toLowerCase(), [...outcome.replies]);
    if (outcome.persistedReplyId) this.authoredPostIds.add(outcome.persistedReplyId.toLowerCase());
    this.commonsItems = this.commonsItems.map((e) => (e.id === item.id ? { ...e, replies: [...outcome.replies], replyCount: outcome.replyCount } : e));
    this.rebuildMediaLibraryEntries();
    if (replyTextOverride === undefined) { this.detailReplyText = ''; this.detailReplyAttachments = []; this.detailReplyAttachmentError = null; }
    else if (targetItemId) this.knowledgeStreamRef?.clearInlineReplyDraft(targetItemId);
    this.detailActionMessage = outcome.statusMessage ?? 'Reply saved to thread.'; this.cdr.markForCheck();
  }

  public async graduateDetailItem(itemId: string): Promise<void> {
    const item = this.commonsItems.find((e) => e.id === itemId);
    if (!item || item.graduatedToDeliverable) return;
    this.detailActionMessage = null; this.detailErrorMessage = null; this.streamActionError = null;
    const provider = Metadata.Provider;
    if (!provider) { this.commonsItems = GraduateStreamItem(this.commonsItems, itemId); this.detailActionMessage = 'Working Group created from this thread.'; this.cdr.markForCheck(); return; }
    const result = await GraduateThreadViaProvider({ rootPostId: item.sourcePostId, targetSpaceTypeCode: 'working-group', targetSpaceName: `${item.title.slice(0, 80)} — Working Group`, seedInitialTaskTitle: `Operationalize: ${item.title.slice(0, 80)}`, provider });
    if (!result.success) { const errMsg = result.errorMessage ?? 'Failed to start Working Group space.'; this.detailErrorMessage = errMsg; this.streamActionError = errMsg; this.cdr.markForCheck(); return; }
    this.commonsItems = GraduateStreamItem(this.commonsItems, itemId, result.promotedToSpaceId);
    this.detailActionMessage = result.promotedToSpaceId ? `Working Group Space created (${result.promotedToSpaceId}).` : 'Working Group created from this thread.'; this.cdr.markForCheck();
  }

  public get askShareAttachmentEntryType(): CommunityAttachmentEntryType { return ResolveComposerAttachmentEntryType('post', this.askShareEntryType); }
  public get compatibleAskShareForums(): ReadonlyArray<AuthorizedForumOption> { return FilterForumsForAskShareEntryType(this.authorizedForums, this.askShareEntryType, this.activeSpaceFilter); }
  public get availableAskShareTopicTags(): ReadonlyArray<LiveForumTopicTagRow> {
    if (this.isOfflineDemoMode) return [];
    const targetSpaceId = this.authorizedForums.find((f) => UUIDsEqual(f.id, this.askShareForumId))?.dbSpaceId?.trim() || null;
    return targetSpaceId ? this.loadedTopicTags.filter((t) => !t.SpaceID || UUIDsEqual(t.SpaceID, targetSpaceId)) : this.loadedTopicTags;
  }
  public get selectedAskShareTopicTags(): ReadonlyArray<LiveForumTopicTagRow> {
    const byId = new Map(this.availableAskShareTopicTags.map((t) => [t.ID.toLowerCase(), t]));
    return this.askShareSelectedTagIds.map((id) => byId.get(id.toLowerCase())).filter((m): m is LiveForumTopicTagRow => Boolean(m));
  }
  public get askShareTagSuggestions(): ReadonlyArray<LiveForumTopicTagRow> {
    return FilterAskShareTopicTagSuggestions({ availableTags: this.availableAskShareTopicTags, query: this.askShareTags, selectedTagIds: this.askShareSelectedTagIds, maxResults: 8 });
  }
  public get isAskShareTagMenuOpen(): boolean { return this.askShareTagInputFocused && this.askShareTagSuggestions.length > 0; }
  public isAskShareTopicTagSelected(tagId: string): boolean { return this.askShareSelectedTagIds.some((id) => UUIDsEqual(id, tagId)); }
  public toggleAskShareTopicTag(tagId: string): void {
    this.askShareSelectedTagIds = this.isAskShareTopicTagSelected(tagId) ? this.askShareSelectedTagIds.filter((id) => !UUIDsEqual(id, tagId)) : [...this.askShareSelectedTagIds, tagId];
    this.cdr.markForCheck();
  }
  public removeAskShareTopicTag(tagId: string): void { this.askShareSelectedTagIds = this.askShareSelectedTagIds.filter((id) => !UUIDsEqual(id, tagId)); this.cdr.markForCheck(); }
  public onAskShareTagInputFocus(): void { this.askShareTagInputFocused = true; this.askShareTagHighlightIndex = 0; this.cdr.markForCheck(); }
  public onAskShareTagInputBlur(): void { this.askShareTagInputFocused = false; this.cdr.markForCheck(); }
  public onAskShareTagInputChange(nextValue: string): void { this.askShareTags = nextValue; this.askShareTagInputFocused = true; this.askShareTagHighlightIndex = 0; this.cdr.markForCheck(); }
  public selectAskShareTagSuggestion(tag: LiveForumTopicTagRow): void {
    if (!this.isAskShareTopicTagSelected(tag.ID)) this.askShareSelectedTagIds = [...this.askShareSelectedTagIds, tag.ID];
    const lastCommaIdx = this.askShareTags.lastIndexOf(',');
    this.askShareTags = lastCommaIdx >= 0 ? (this.askShareTags.slice(0, lastCommaIdx).trim() ? `${this.askShareTags.slice(0, lastCommaIdx).trim()}, ` : '') : '';
    this.askShareTagHighlightIndex = 0; this.cdr.markForCheck();
  }
  public onAskShareTagInputKeydown(event: KeyboardEvent): void {
    const action = resolveTagKeydownAction({ key: event.key, suggestions: this.askShareTagSuggestions, menuOpen: this.isAskShareTagMenuOpen, highlightIndex: this.askShareTagHighlightIndex, tagsInput: this.askShareTags, selectedTagIds: this.askShareSelectedTagIds });
    if (action.type === 'none') return;
    if (action.type === 'highlight') { event.preventDefault(); this.askShareTagInputFocused = true; this.askShareTagHighlightIndex = action.index; }
    else if (action.type === 'select') { event.preventDefault(); this.selectAskShareTagSuggestion(action.tag); }
    else if (action.type === 'close') { event.preventDefault(); event.stopPropagation(); this.askShareTagInputFocused = false; }
    else if (action.type === 'pop') this.askShareSelectedTagIds = this.askShareSelectedTagIds.slice(0, -1);
    this.cdr.markForCheck();
  }
  public onAskShareEntryTypeChange(nextType: AskShareEntryType): void {
    this.askShareEntryType = nextType; this.askShareError = null;
    this.askShareAttachments = SyncDraftsForEntryTypeChange(this.askShareAttachments, ResolveComposerAttachmentEntryType('post', nextType));
    if (!this.isOfflineDemoMode) {
      const prevForum = this.authorizedForums.find((f) => UUIDsEqual(f.id, this.askShareForumId));
      const compatible = this.compatibleAskShareForums;
      if (!compatible.some((f) => UUIDsEqual(f.id, this.askShareForumId))) {
        const nextForum = (prevForum?.dbSpaceId ? compatible.find((f) => f.dbSpaceId && UUIDsEqual(f.dbSpaceId, prevForum.dbSpaceId!)) : undefined) ?? compatible[0] ?? null;
        this.askShareForumId = nextForum?.id ?? ''; if (nextForum) this.askShareSpaceId = nextForum.spaceId;
        if (!prevForum?.dbSpaceId || !nextForum?.dbSpaceId || !UUIDsEqual(prevForum.dbSpaceId, nextForum.dbSpaceId)) this.askShareSelectedTagIds = [];
      }
    }
    this.cdr.markForCheck();
  }
  public openAskShareModal(defaultType: AskShareEntryType = 'Question'): void {
    if (!this.isAskShareModalOpen) this.lastAskShareTrigger = this.captureTrigger();
    this.isAskShareModalOpen = true; this.askShareEntryType = defaultType; this.askShareTitle = '';
    if (!this.isOfflineDemoMode && this.authorizedForums.length > 0) {
      const preferred = this.compatibleAskShareForums[0] ?? this.authorizedForums[0];
      this.askShareForumId = preferred?.id ?? ''; this.askShareSpaceId = preferred?.spaceId ?? 'architecture-standards';
    } else { this.askShareForumId = ''; this.askShareSpaceId = this.activeSpaceFilter !== 'all' ? this.activeSpaceFilter : 'architecture-standards'; }
    this.askShareBody = ''; this.askShareTags = ''; this.askShareSelectedTagIds = [];
    this.askShareTagInputFocused = false; this.askShareTagHighlightIndex = 0;
    this.askShareValidationErrors = {}; this.askShareError = null; this.askShareAttachments = []; this.askShareAttachmentError = null;
    this.cdr.markForCheck(); scheduleOverlayInitialFocus(() => this.askShareDialog?.nativeElement, this.doc);
  }
  public onAskShareForumChange(forumId: string): void {
    const prevForum = this.authorizedForums.find((f) => UUIDsEqual(f.id, this.askShareForumId));
    this.askShareForumId = forumId;
    const matched = this.authorizedForums.find((f) => UUIDsEqual(f.id, forumId));
    if (matched) this.askShareSpaceId = matched.spaceId;
    if (!prevForum?.dbSpaceId || !matched?.dbSpaceId || !UUIDsEqual(prevForum.dbSpaceId, matched.dbSpaceId)) this.askShareSelectedTagIds = [];
    this.askShareTagHighlightIndex = 0; this.askShareError = null; this.cdr.markForCheck();
  }
  public async onAskShareTitleChange(nextTitle: string): Promise<void> {
    this.askShareTitle = nextTitle;
    const nonce = ++this.askShareDeflectionNonce;
    if (nextTitle.trim().length < 4) { this.liveAskShareDeflections = []; this.cdr.markForCheck(); return; }
    const matches = await computeDeflectionMatches({ queryText: nextTitle.trim(), qaCanonItems: this.qaCanonItems, commonsItems: this.commonsItems });
    if (nonce !== this.askShareDeflectionNonce) return;
    this.liveAskShareDeflections = matches; this.cdr.markForCheck();
  }
  public closeAskShareModal(): void {
    const trigger = this.lastAskShareTrigger; this.lastAskShareTrigger = null; this.isAskShareModalOpen = false;
    this.askShareTagInputFocused = false; this.askShareTagHighlightIndex = 0; this.liveAskShareDeflections = [];
    this.askShareValidationErrors = {}; this.askShareError = null; this.askShareAttachments = []; this.askShareAttachmentError = null;
    this.cdr.markForCheck(); restoreOverlayTriggerFocus(trigger, '#mjc-header-ask-share-btn', this.doc);
  }
  public onOverlayKeydown(event: KeyboardEvent, kind: 'detail' | 'ask-share' | 'digest'): void {
    if (event.key !== 'Tab') return;
    const dialogEl = kind === 'detail' ? this.detailSheetDialog?.nativeElement : kind === 'digest' ? this.digestDrawerDialog?.nativeElement : this.askShareDialog?.nativeElement;
    if (!dialogEl) return;
    const focusables = getVisibleFocusableElements(dialogEl);
    if (focusables.length === 0) { event.preventDefault(); dialogEl.focus(); return; }
    const active = this.doc?.activeElement instanceof HTMLElement ? this.doc.activeElement : null;
    const nextTarget = ComputeNextTrapFocusTarget(focusables, active, event.shiftKey);
    if (nextTarget) { event.preventDefault(); nextTarget.focus(); }
  }
  public inspectAskShareDeflection(qaId: string): void {
    this.closeAskShareModal();
    const matchItem = this.commonsItems.find((i) => i.sourcePostId === qaId);
    if (matchItem) this.openDetailSheet(matchItem.id); else this.jumpToQaCanon(qaId);
  }
  public async submitAskShareModal(): Promise<void> {
    this.askShareError = null;
    if (this.askShareAttachmentError) { this.askShareError = this.askShareAttachmentError; this.cdr.markForCheck(); return; }
    const outcome = await submitAskShareViaHub({
      entryType: this.askShareEntryType, title: this.askShareTitle, spaceId: this.askShareSpaceId,
      body: this.askShareBody, tagsInput: this.askShareTags, targetForumId: this.askShareForumId,
      allowedForumIDs: this.allowedForumIDs, authorizedForums: this.authorizedForums,
      postTypeIdByCode: this.postTypeIdByCode, isOfflineDemoMode: this.isOfflineDemoMode,
      selectedTopicTagIds: this.askShareSelectedTagIds, topicTags: this.loadedTopicTags,
      draftAttachments: this.askShareAttachments, attachmentsByPostId: this.attachmentsByPostId,
    });
    if (!outcome.success || !outcome.createdItem) {
      this.askShareValidationErrors = outcome.validationErrors; this.askShareError = outcome.errorMessage; this.cdr.markForCheck(); return;
    }
    const newItem = outcome.createdItem;
    this.authoredPostIds.add(newItem.sourcePostId.toLowerCase());
    if (!this.isOfflineDemoMode && newItem.tags.length > 0) this.tagNamesByPostId.set(newItem.sourcePostId.toLowerCase(), [...newItem.tags]);
    this.userAddedCommonsItems.unshift(newItem);
    this.feedPosts = [{ id: newItem.sourcePostId, forumId: outcome.resolvedForumId ?? newItem.forumId ?? null, title: newItem.title, bodyMarkdown: newItem.bodyMarkdown, status: 'Published', authorName: newItem.authorName, authorRole: newItem.authorRole, replyCount: 0, reactionScore: 0, promotedToSpaceId: null, attachments: newItem.attachments }, ...this.feedPosts];
    if (this.askShareEntryType === 'Question') {
      const qaEntry: CommunityHubQACanonItem = { id: newItem.sourcePostId, questionPostId: newItem.sourcePostId, forumId: outcome.resolvedForumId, title: newItem.title, bodyMarkdown: newItem.bodyMarkdown, epistemicStatus: 'Novel Insight', confidenceScore: null, isAccepted: false, reactionScore: 0, replyCount: 0, promotedToSpaceId: null, attachments: newItem.attachments };
      this.qaCanonItems = [qaEntry, ...this.qaCanonItems]; this.selectedQaId = qaEntry.id;
    } else if (this.askShareEntryType === 'Playbook Note') {
      const docEntry: CommunityHubLivingDocItem = { id: newItem.sourcePostId, forumId: outcome.resolvedForumId, title: newItem.title, bodyMarkdown: newItem.bodyMarkdown, postTypeCode: 'collaborative-doc', reactionScore: 0, replyCount: 0, promotedToSpaceId: null, attachments: newItem.attachments };
      this.livingDocItems = [docEntry, ...this.livingDocItems]; this.selectedLivingDocId = docEntry.id; this.editingDocMarkdown = docEntry.bodyMarkdown;
    }
    this.rebuildCommonsItems(); this.selectedFeedPostId = newItem.sourcePostId;
    this.askShareTitle = ''; this.askShareBody = ''; this.askShareTags = ''; this.askShareSelectedTagIds = [];
    this.askShareAttachments = []; this.askShareAttachmentError = null; this.askShareValidationErrors = {}; this.askShareError = null;
    this.closeAskShareModal();
  }

  public SelectTab(key: CommunityHubTabKey): void {
    this.activeTabKey = key; this.focusedTabKey = key;
    if (this.detailSheetItemId) { this.detailSheetItemId = null; this.detailReplyText = ''; this.detailActionMessage = null; this.detailErrorMessage = null; }
    if (!this.EmbeddedMode) void this.preferences.SetActiveTab(key);
    else if (!this.ShowTabBar) this.embeddedTabRequested.emit(key);
    this.cdr.markForCheck();
  }
  public SelectFeedPost(postId: string): void { this.selectedFeedPostId = postId; this.threadSynthesisResult = null; }
  public async SynthesizeFeedThread(postId: string, forceRegenerate = false): Promise<void> {
    if (this.isSynthesizingFeed) return;
    this.isSynthesizingFeed = true; this.threadSynthesisResult = null; this.structuredThreadSynthesis = null;
    this.detailErrorMessage = null; this.streamActionError = null; this.cdr.markForCheck();
    const post = this.feedPosts.find((p) => p.id === postId);
    const commonsMatch = this.commonsItems.find((item) => item.sourcePostId === postId);
    try {
      const outcome = await executeThreadSynthesis({ postId, title: commonsMatch?.title ?? post?.title ?? postId, bodyMarkdown: commonsMatch?.bodyMarkdown ?? post?.bodyMarkdown ?? '', replies: commonsMatch?.replies ?? [], forceRegenerate });
      this.threadSynthesisResult = outcome.summaryMessage; this.structuredThreadSynthesis = outcome.synthesis;
      this.detailErrorMessage = outcome.error; this.streamActionError = outcome.error;
    } catch (err) { const errMsg = err instanceof Error ? err.message : 'Synthesis failed.'; this.detailErrorMessage = errMsg; this.streamActionError = errMsg; }
    finally { this.isSynthesizingFeed = false; this.cdr.markForCheck(); }
  }
  public SelectQAQuestion(itemId: string): void { this.selectedQaId = itemId; this.qaActionMessage = null; this.cdr.markForCheck(); }
  private resolvePostTypeId(code: string): string | null { return this.postTypeIdByCode.get(code.trim().toLowerCase()) ?? null; }
  public async CreateQuestion(): Promise<void> {
    const title = this.newQuestionTitle.trim(); const body = this.newQuestionBody.trim();
    if (!title || !body) return;
    const outcome = await createQuestionViaProvider({ title, body, targetForumId: resolveTargetForumId({ entryType: 'Question', allowedForumIDs: this.allowedForumIDs, authorizedForums: this.authorizedForums, activeSpaceFilter: this.activeSpaceFilter }), postTypeIdByCode: this.postTypeIdByCode });
    this.qaActionMessage = outcome.message;
    if (outcome.item) { this.qaCanonItems = [outcome.item, ...this.qaCanonItems]; this.rebuildCommonsItems(); this.selectedQaId = outcome.item.id; this.newQuestionTitle = ''; this.newQuestionBody = ''; this.showQuestionComposer = false; }
    this.cdr.markForCheck();
  }
  public async SubmitAnswer(targetItemId?: string, answerBodyOverride?: string): Promise<void> {
    const body = (answerBodyOverride ?? this.newAnswerBody).trim();
    const target = (targetItemId ? this.qaCanonItems.find((q) => q.id === targetItemId) : null) ?? this.selectedQaItem;
    if (!body || !target) return;
    const outcome = await submitAnswerViaProvider({ target, body, targetForumId: resolveTargetForumId({ preferredForumId: target.forumId, allowedForumIDs: this.allowedForumIDs, authorizedForums: this.authorizedForums, activeSpaceFilter: this.activeSpaceFilter }), postTypeIdByCode: this.postTypeIdByCode });
    this.qaActionMessage = outcome.message;
    if (outcome.item) { this.qaCanonItems = [outcome.item, ...this.qaCanonItems]; this.rebuildCommonsItems(); this.selectedQaId = outcome.item.id; this.newAnswerBody = ''; }
    this.cdr.markForCheck();
  }
  public async GradeAnswerWithAI(itemId: string): Promise<void> {
    const item = this.qaCanonItems.find((q) => q.id === itemId);
    if (!item) return;
    try {
      const outcome = await executeGradeAnswerWithAI(item);
      if (outcome.epistemicStatus) item.epistemicStatus = outcome.epistemicStatus;
      if (outcome.confidenceScore !== undefined) item.confidenceScore = outcome.confidenceScore;
      this.qaActionMessage = outcome.message; this.rebuildCommonsItems();
    } catch (err) { this.qaActionMessage = err instanceof Error ? err.message : 'Epistemic grading failed.'; }
    this.cdr.markForCheck();
  }
  public async PromoteAnswerToCanon(itemId: string): Promise<void> {
    const item = this.qaCanonItems.find((q) => q.id === itemId);
    if (!item) return;
    const outcome = await PromoteAnswerToCanonViaProvider({ questionPostId: item.questionPostId, canonAnswerPostId: item.id, provider: Metadata.Provider });
    if (!outcome.success) { this.qaActionMessage = outcome.errorMessage ?? 'Failed to promote answer to Canon.'; this.cdr.markForCheck(); return; }
    for (const q of this.qaCanonItems) { if (item.questionPostId && q.questionPostId && UUIDsEqual(q.questionPostId, item.questionPostId) && q.id !== item.id) q.isAccepted = false; }
    item.isAccepted = true; item.epistemicStatus = 'Canon Verified'; this.qaActionMessage = `Promoted "${item.title}" to Knowledge Canon.`; this.rebuildCommonsItems(); this.cdr.markForCheck();
  }
  public SelectCampaign(campaignId: string): void {
    this.selectedCampaignId = campaignId; this.ideationErrorMessage = null;
    const first = this.visibleIdeationItems[0]?.id ?? null; this.selectedIdeaId = first; this.focusedIdeaId = first; this.cdr.markForCheck();
  }
  public SelectIdea(ideaId: string): void { this.selectedIdeaId = ideaId; this.focusedIdeaId = ideaId; this.ideationErrorMessage = null; this.cdr.markForCheck(); }
  public applyQuickIdeaAllocation(points: number): void { if (this.selectedIdeaId) void this.OnVoteAllocationChanged(this.selectedIdeaId, points, ComputeQuadraticEffectiveVotes(points, this.activeCampaign.allocationMode)); }
  public getIdeaNextVoteDeltaCost(idea: CommunityHubIdeaItem): number { return computeIdeaNextVoteDeltaCost(idea, this.activeCampaign.allocationMode); }
  public canStepIdeaVote(idea: CommunityHubIdeaItem, deltaVotes: 1 | -1): boolean {
    return canStepIdeaVote({ idea, deltaVotes, ideationLoadFailed: this.ideationLoadFailed, remainingWalletPoints: this.remainingWalletPoints, activeCampaign: this.activeCampaign });
  }
  public stepIdeaVote(event: Event, idea: CommunityHubIdeaItem, deltaVotes: 1 | -1): void {
    event.stopPropagation();
    if (!this.canStepIdeaVote(idea, deltaVotes)) return;
    this.SelectIdea(idea.id);
    const { clampedPoints, effectiveVotes } = computeSteppedIdeaAllocation({ idea, deltaVotes, remainingWalletPoints: this.remainingWalletPoints, activeCampaign: this.activeCampaign });
    void this.OnVoteAllocationChanged(idea.id, clampedPoints, effectiveVotes);
  }
  public async ProposeIdea(): Promise<boolean> {
    const title = this.newIdeaTitle.trim();
    if (!title) return false;
    const summary = this.newIdeaSummary.trim() || 'Community member proposal.';
    const created: CommunityHubIdeaItem = { id: crypto.randomUUID(), campaignId: this.activeCampaign.id, title, summary, totalPointsAllocated: 0, effectiveQuadraticVotes: 0, myPointsAllocated: 0, myEffectiveVotes: 0 };
    const provider = Metadata.Provider; const user: UserInfo | undefined = provider?.CurrentUser;
    if (provider && !user?.ID) { this.persistenceErrorMessage = 'Unable to propose idea: no authenticated user in active session.'; this.cdr.markForCheck(); return false; }
    if (provider && user) {
      if (!this.hasActiveCampaign) { this.ideationErrorMessage = 'No ideation campaign is configured for this community space — cannot propose idea.'; this.cdr.markForCheck(); return false; }
      try {
        await ensurePostTypesLoaded(this.postTypeIdByCode, user);
        const persisted = await PersistProposedIdea({ forumId: this.activeCampaign.id, postTypeId: this.resolvePostTypeId(IDEA_POST_TYPE_CODE), title, summary, user });
        if (!persisted.success || !persisted.postId) { this.ideationErrorMessage = persisted.errorMessage ?? 'Failed to save proposed idea.'; this.cdr.markForCheck(); return false; }
        created.id = persisted.postId;
      } catch (err) { this.ideationErrorMessage = err instanceof Error ? err.message : 'Failed to save proposed idea.'; this.cdr.markForCheck(); return false; }
    }
    this.ideationItems = [created, ...this.ideationItems]; this.rebuildCommonsItems();
    this.selectedIdeaId = created.id; this.focusedIdeaId = created.id;
    this.newIdeaTitle = ''; this.newIdeaSummary = ''; this.showIdeaComposer = false; this.ideationErrorMessage = null;
    this.cdr.markForCheck(); return true;
  }
  public OnIdeaKeydown(event: KeyboardEvent, currentIdeaId: string): void {
    const list = this.visibleIdeationItems;
    const currentIndex = list.findIndex((i) => UUIDsEqual(i.id, currentIdeaId));
    if (currentIndex < 0 || list.length === 0) return;
    let nextIndex = currentIndex;
    if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % list.length;
    else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + list.length) % list.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = list.length - 1;
    else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.SelectIdea(currentIdeaId); return; }
    else return;
    event.preventDefault(); this.focusedIdeaId = list[nextIndex].id; this.cdr.markForCheck();
    queueMicrotask(() => this.ideaButtons?.toArray()[nextIndex]?.nativeElement.focus());
  }
  public async OnVoteAllocationChanged(ideaId: string, pointsAllocated: number, effectiveVotes: number): Promise<void> {
    const idea = this.ideationItems.find((i) => UUIDsEqual(i.id, ideaId));
    if (!idea) return;
    this.ideationErrorMessage = null;
    const previous = { totalPointsAllocated: idea.totalPointsAllocated, effectiveQuadraticVotes: idea.effectiveQuadraticVotes, myPointsAllocated: idea.myPointsAllocated, myEffectiveVotes: idea.myEffectiveVotes };
    const prevAllocsSnapshot = [...this.allUserAllocations];
    const otherBackersPoints = idea.totalPointsAllocated - idea.myPointsAllocated;
    const otherBackersVotes = idea.effectiveQuadraticVotes - idea.myEffectiveVotes;
    idea.totalPointsAllocated = otherBackersPoints + pointsAllocated;
    idea.effectiveQuadraticVotes = otherBackersVotes + effectiveVotes;
    idea.myPointsAllocated = pointsAllocated; idea.myEffectiveVotes = effectiveVotes;
    upsertLocalUserAllocation(this.allUserAllocations, ideaId, pointsAllocated, effectiveVotes);
    this.cdr.markForCheck();
    const provider = Metadata.Provider; const user: UserInfo | undefined = provider?.CurrentUser;
    if (!provider || !user) return;
    try {
      const outcome = await PersistIdeaAllocationAtomic({ ideaPostId: ideaId, user, pointsAllocated, effectiveVotes });
      if (!outcome.success) {
        Object.assign(idea, previous);
        this.allUserAllocations = prevAllocsSnapshot;
        this.ideationErrorMessage = outcome.errorMessage ?? 'Could not save allocation — reverted.';
      } else if (outcome.aggregate) {
        idea.totalPointsAllocated = outcome.aggregate.totalPointsAllocated;
        idea.effectiveQuadraticVotes = outcome.aggregate.effectiveQuadraticVotes;
      }
    } catch (err) {
      Object.assign(idea, previous);
      this.allUserAllocations = prevAllocsSnapshot;
      this.ideationErrorMessage = err instanceof Error ? err.message : 'Allocation persistence failed — reverted.';
    } finally {
      this.cdr.markForCheck();
    }
  }
  public SelectLivingDoc(docId: string): void {
    this.selectedLivingDocId = docId;
    const doc = this.livingDocItems.find((d) => d.id === docId) ?? null;
    this.editingDocMarkdown = doc?.bodyMarkdown ?? ''; this.docActionMessage = null; this.formSubmittedMessage = null;
    this.sandboxedMiniAppSrcdoc = doc?.postTypeCode === 'interactive-experience' ? this.sanitizer.bypassSecurityTrustHtml(buildMiniAppSrcdoc(doc.title, doc.experienceKind ?? 'Interactive')) : null;
    this.cdr.markForCheck();
  }
  public async SaveCoAuthoringDocument(targetDocId?: string, markdownOverride?: string): Promise<void> {
    const doc = (targetDocId ? this.livingDocItems.find((d) => d.id === targetDocId) : null) ?? this.selectedLivingDoc;
    if (!doc) return;
    if (targetDocId && this.selectedLivingDocId !== targetDocId) this.selectedLivingDocId = targetDocId;
    const markdownToSave = markdownOverride ?? this.editingDocMarkdown; this.editingDocMarkdown = markdownToSave;
    const outcome = await saveCoAuthoringDocumentViaProvider(doc, markdownToSave);
    if (outcome.success) { this.livingDocItems = this.livingDocItems.map((i) => (i.id === doc.id ? { ...i, bodyMarkdown: markdownToSave } : i)); this.rebuildCommonsItems(); }
    this.docActionMessage = outcome.message; this.cdr.markForCheck();
  }
  public SubmitInlineForm(targetDocId?: string): void {
    const doc = (targetDocId ? this.livingDocItems.find((d) => d.id === targetDocId) : null) ?? this.selectedLivingDoc;
    if (!doc) return;
    if (targetDocId && this.selectedLivingDocId !== targetDocId) this.selectedLivingDocId = targetDocId;
    this.formSubmissionCount += 1;
    this.formSubmittedMessage = `Recorded submission #${this.formSubmissionCount} for "${doc.title}" (Confidence: ${this.formConfidenceRating}).`;
    this.formComments = ''; this.cdr.markForCheck();
  }
  public ResetMiniApp(targetDocId?: string): void {
    const doc = (targetDocId ? this.livingDocItems.find((d) => d.id === targetDocId) : null) ?? this.selectedLivingDoc;
    if (!doc || doc.postTypeCode !== 'interactive-experience') return;
    if (targetDocId && this.selectedLivingDocId !== targetDocId) this.selectedLivingDocId = targetDocId;
    this.miniAppResetNonce += 1;
    this.sandboxedMiniAppSrcdoc = this.sanitizer.bypassSecurityTrustHtml(buildMiniAppSrcdoc(`${doc.title} #${this.miniAppResetNonce}`, doc.experienceKind ?? 'Interactive'));
    this.cdr.markForCheck();
  }
  public OnTabKeydown(event: KeyboardEvent, currentKey: CommunityHubTabKey): void {
    const currentIndex = this.tabs.findIndex((t) => t.key === currentKey);
    let nextIndex = currentIndex;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % this.tabs.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + this.tabs.length) % this.tabs.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = this.tabs.length - 1;
    else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.SelectTab(currentKey); return; }
    else return;
    event.preventDefault(); this.focusedTabKey = this.tabs[nextIndex].key; this.cdr.markForCheck();
    queueMicrotask(() => this.tabButtons?.toArray()[nextIndex]?.nativeElement.focus());
  }
  private captureTrigger(): HTMLElement | null {
    const active = this.doc?.activeElement;
    return active instanceof HTMLElement && active !== this.doc?.body && active !== this.doc?.documentElement && !active.closest('[role="dialog"]') ? active : null;
  }
  public override async GetResourceDisplayName(_data: ResourceData): Promise<string> {
    return this.spaceName ? `${this.spaceName} — Community` : 'Community';
  }
  public override async GetResourceIconClass(_data: ResourceData): Promise<string> { return 'fa-solid fa-comments'; }
}
