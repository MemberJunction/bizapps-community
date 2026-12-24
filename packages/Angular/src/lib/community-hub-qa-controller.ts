import { Metadata } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import { executeGradeAnswerWithAI } from './community-hub-actions-service.ts';
import type {
  AuthorizedForumOption,
  CommunitySpaceFilterId,
} from './community-hub-commons.ts';
import type { CommunityHubQACanonItem } from './community-hub-models.ts';
import { PromoteAnswerToCanonViaProvider } from './community-hub-mutations.ts';
import {
  createQuestionViaProvider,
  resolveTargetForumId,
  submitAnswerViaProvider,
} from './community-hub-qa-ideation.ts';

export interface QaCanonHostContext {
  allowedForumIDs: () => ReadonlyArray<string>;
  authorizedForums: () => ReadonlyArray<AuthorizedForumOption>;
  activeSpaceFilter: () => CommunitySpaceFilterId;
  postTypeIdByCode: Map<string, string>;
  onItemsChanged: () => void;
  markForCheck: () => void;
}

export class QaCanonController {
  public items: CommunityHubQACanonItem[] = [];
  public selectedId: string | null = null;
  public showQuestionComposer = false;
  public newQuestionTitle = '';
  public newQuestionBody = '';
  public newAnswerBody = '';
  public actionMessage: string | null = null;
  private readonly host: QaCanonHostContext;

  constructor(host: QaCanonHostContext) {
    this.host = host;
  }

  public get selectedItem(): CommunityHubQACanonItem | null {
    return this.items.find((q) => q.id === this.selectedId) ?? this.items[0] ?? null;
  }

  public resetTransient(): void {
    this.actionMessage = null;
    this.showQuestionComposer = false;
  }

  public clear(): void {
    this.items = [];
    this.selectedId = null;
  }

  public selectQuestion(itemId: string): void {
    this.selectedId = itemId;
    this.actionMessage = null;
    this.host.markForCheck();
  }

  public async createQuestion(): Promise<void> {
    const title = this.newQuestionTitle.trim();
    const body = this.newQuestionBody.trim();
    if (!title || !body) {
      return;
    }
    const targetForumId = resolveTargetForumId({
      entryType: 'Question',
      allowedForumIDs: this.host.allowedForumIDs(),
      authorizedForums: this.host.authorizedForums(),
      activeSpaceFilter: this.host.activeSpaceFilter(),
    });
    const outcome = await createQuestionViaProvider({
      title,
      body,
      targetForumId,
      postTypeIdByCode: this.host.postTypeIdByCode,
    });
    this.actionMessage = outcome.message;
    if (outcome.item) {
      this.items = [outcome.item, ...this.items];
      this.host.onItemsChanged();
      this.selectedId = outcome.item.id;
      this.newQuestionTitle = '';
      this.newQuestionBody = '';
      this.showQuestionComposer = false;
    }
    this.host.markForCheck();
  }

  public async submitAnswer(targetItemId?: string, answerBodyOverride?: string): Promise<void> {
    const body = (answerBodyOverride ?? this.newAnswerBody).trim();
    const target =
      (targetItemId ? this.items.find((q) => q.id === targetItemId) : null) ?? this.selectedItem;
    if (!body || !target) {
      return;
    }
    const targetForumId = resolveTargetForumId({
      preferredForumId: target.forumId,
      allowedForumIDs: this.host.allowedForumIDs(),
      authorizedForums: this.host.authorizedForums(),
      activeSpaceFilter: this.host.activeSpaceFilter(),
    });
    const outcome = await submitAnswerViaProvider({
      target,
      body,
      targetForumId,
      postTypeIdByCode: this.host.postTypeIdByCode,
    });
    this.actionMessage = outcome.message;
    if (outcome.item) {
      this.items = [outcome.item, ...this.items];
      this.host.onItemsChanged();
      this.selectedId = outcome.item.id;
      this.newAnswerBody = '';
    }
    this.host.markForCheck();
  }

  public async gradeAnswerWithAI(itemId: string): Promise<void> {
    const item = this.items.find((q) => q.id === itemId);
    if (!item) {
      return;
    }
    try {
      const outcome = await executeGradeAnswerWithAI(item);
      if (outcome.epistemicStatus) {
        item.epistemicStatus = outcome.epistemicStatus;
      }
      if (outcome.confidenceScore !== undefined) {
        item.confidenceScore = outcome.confidenceScore;
      }
      this.actionMessage = outcome.message;
      this.host.onItemsChanged();
    } catch (err) {
      this.actionMessage = err instanceof Error ? err.message : 'Epistemic grading failed.';
    }
    this.host.markForCheck();
  }

  public async promoteAnswerToCanon(itemId: string): Promise<void> {
    const item = this.items.find((q) => q.id === itemId);
    if (!item) {
      return;
    }
    const outcome = await PromoteAnswerToCanonViaProvider({
      questionPostId: item.questionPostId,
      canonAnswerPostId: item.id,
      provider: Metadata.Provider,
    });
    if (!outcome.success) {
      this.actionMessage = outcome.errorMessage ?? 'Failed to promote answer to Canon.';
      this.host.markForCheck();
      return;
    }
    for (const q of this.items) {
      if (
        item.questionPostId &&
        q.questionPostId &&
        UUIDsEqual(q.questionPostId, item.questionPostId) &&
        q.id !== item.id
      ) {
        q.isAccepted = false;
      }
    }
    item.isAccepted = true;
    item.epistemicStatus = 'Canon Verified';
    this.actionMessage = `Promoted "${item.title}" to Knowledge Canon.`;
    this.host.onItemsChanged();
    this.host.markForCheck();
  }
}
