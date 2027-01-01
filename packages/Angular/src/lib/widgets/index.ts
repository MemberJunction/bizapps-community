import {
  AskFirstDeflectionDashboardWidgetComponent,
  CommunityDigestDashboardWidgetComponent,
  CommunityPulseDashboardWidgetComponent,
  IdeationWalletDashboardWidgetComponent,
  KnowledgeStreamDashboardWidgetComponent,
  LivingDocsDashboardWidgetComponent,
  ModerationQueueDashboardWidgetComponent,
  QaCanonDashboardWidgetComponent,
} from './community-dashboard-widgets.component.ts';

export * from './community-dashboard-widget-metadata.ts';
export * from './community-dashboard-widget-data.ts';
export * from './community-dashboard-widget-part-base.ts';
export * from './community-dashboard-widgets.component.ts';

/**
 * Retention helper ensuring bundlers keep every compiled BizApps Community dashboard widget
 * class and its `@RegisterClass(BaseDashboardPart, ...)` registration alive at runtime.
 */
export function LoadCommunityDashboardWidgetParts(): void {
  void AskFirstDeflectionDashboardWidgetComponent;
  void KnowledgeStreamDashboardWidgetComponent;
  void QaCanonDashboardWidgetComponent;
  void IdeationWalletDashboardWidgetComponent;
  void LivingDocsDashboardWidgetComponent;
  void CommunityDigestDashboardWidgetComponent;
  void CommunityPulseDashboardWidgetComponent;
  void ModerationQueueDashboardWidgetComponent;
}
