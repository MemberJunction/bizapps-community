import {
  BuildWidgetDiscoveryFromCompiledClass,
  type WidgetDiscoveryMetadata,
} from '@memberjunction/ng-dashboard-viewer';

type WidgetSurface = WidgetDiscoveryMetadata['SupportedSurfaces'][number];
type WidgetSizeClass = NonNullable<WidgetDiscoveryMetadata['DefaultSizeClass']>;
type ComponentProperty = NonNullable<WidgetDiscoveryMetadata['Properties']>[number];
type ComponentEvent = NonNullable<WidgetDiscoveryMetadata['Events']>[number];
type WidgetSettingsSchema = NonNullable<WidgetDiscoveryMetadata['SettingsSchema']>;

/** Canonical `MJ: Applications.ID` for BizApps Community (`metadata/applications/.applications.json`). */
export const COMMUNITY_APPLICATION_ID = 'C8A17000-4E12-4B8F-9A10-100000000001';
export const COMMUNITY_APPLICATION_NAME = 'Community';
export const COMMUNITY_APPLICATION_ICON = 'fa-solid fa-comments';
export const COMMUNITY_WIDGET_NAMESPACE = 'Community/Widgets';
export const COMMUNITY_WIDGET_CATEGORY = 'Community';
export const COMMUNITY_WIDGET_VERSION = '1.0.0';

/** Stable `BaseDashboardPart` ClassFactory registration keys for all compiled Community widgets. */
export const COMMUNITY_WIDGET_KEYS = {
  AskFirstDeflection: 'BizAppsCommunity.AskFirstDeflectionWidget',
  KnowledgeStream: 'BizAppsCommunity.KnowledgeStreamWidget',
  QaCanon: 'BizAppsCommunity.QaCanonWidget',
  IdeationWallet: 'BizAppsCommunity.IdeationWalletWidget',
  LivingDocs: 'BizAppsCommunity.LivingDocsWidget',
  CommunityDigest: 'BizAppsCommunity.CommunityDigestWidget',
  CommunityPulse: 'BizAppsCommunity.CommunityPulseWidget',
  ModerationQueue: 'BizAppsCommunity.ModerationQueueWidget',
} as const;

export type CommunityWidgetKey = (typeof COMMUNITY_WIDGET_KEYS)[keyof typeof COMMUNITY_WIDGET_KEYS];

export interface CommunityWidgetCatalogEntry {
  readonly componentId: string;
  readonly key: CommunityWidgetKey;
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly icon: string;
  readonly sizeClass: WidgetSizeClass;
  readonly colSpan: number;
  readonly rowSpan: number;
  readonly supportedSurfaces: readonly WidgetSurface[];
  readonly properties: readonly ComponentProperty[];
  readonly settingsSchema?: WidgetSettingsSchema;
  readonly events: readonly ComponentEvent[];
}

const COMPACT_SURFACES: readonly WidgetSurface[] = [
  'home',
  'dashboard',
  'tray',
  'desktop-widget',
  'companion',
];
const BOARD_SURFACES: readonly WidgetSurface[] = ['home', 'dashboard'];

const SPACE_FILTER_PROPERTY: ComponentProperty = {
  name: 'spaceId',
  type: 'string',
  required: false,
  description: 'Optional Community Space ID to scope results.',
};

const FORUM_FILTER_PROPERTY: ComponentProperty = {
  name: 'forumId',
  type: 'string',
  required: false,
  description: 'Optional Forum ID to scope results.',
};

const MAX_ITEMS_PROPERTY: ComponentProperty = {
  name: 'maxItems',
  type: 'number',
  required: false,
  description: 'Maximum number of rows to display.',
};

const CAMPAIGN_FILTER_PROPERTY: ComponentProperty = {
  name: 'campaignId',
  type: 'string',
  required: false,
  description: 'Optional Idea Campaign Forum ID to focus.',
};

const POST_SELECTED_EVENT: ComponentEvent = {
  name: 'postSelected',
  description: 'Fired when opening a community post.',
  parameters: [{ name: 'postId', type: 'string', description: 'Selected Forum Post ID.' }],
};

const IDEA_SELECTED_EVENT: ComponentEvent = {
  name: 'ideaSelected',
  description: 'Fired when opening an ideation proposal.',
  parameters: [{ name: 'ideaId', type: 'string', description: 'Selected Forum Idea Post ID.' }],
};

function buildSettingsSchema(
  title: string,
  fields: ReadonlyArray<readonly [key: string, fieldTitle: string, fieldType: 'string' | 'number']>,
): WidgetSettingsSchema {
  return {
    type: 'object',
    title,
    additionalProperties: false,
    properties: Object.fromEntries(
      fields.map(([fieldKey, fieldTitle, fieldType]) => [
        fieldKey,
        fieldType === 'number'
          ? { type: 'number', title: fieldTitle }
          : { type: 'string', title: fieldTitle },
      ]),
    ),
  };
}

/**
 * Single source of truth for compiled BizApps Community Home and dashboard widget metadata.
 * Kept in sync with `metadata/applications/.applications.json` (`relatedEntities["MJ: Components"]`).
 */
export const COMMUNITY_WIDGET_CATALOG: readonly CommunityWidgetCatalogEntry[] = [
  {
    componentId: 'B485DE19-6185-47E2-95B5-89EA6F66B71F',
    key: COMMUNITY_WIDGET_KEYS.AskFirstDeflection,
    name: 'AskFirstDeflection',
    title: 'Ask-First Canon Search',
    description:
      'Search verified community answers before posting a new question using live semantic matching and Community.AskFirstDeflection.',
    icon: 'fa-solid fa-magnifying-glass',
    sizeClass: 'md',
    colSpan: 6,
    rowSpan: 2,
    supportedSurfaces: COMPACT_SURFACES,
    properties: [SPACE_FILTER_PROPERTY, FORUM_FILTER_PROPERTY],
    settingsSchema: buildSettingsSchema('Ask-First Canon Search', [
      ['spaceId', 'Community Space ID', 'string'],
      ['forumId', 'Forum ID', 'string'],
    ]),
    events: [POST_SELECTED_EVENT],
  },
  {
    componentId: '47BA28E3-0AAD-4E9F-8D1F-48D31ECAEE99',
    key: COMMUNITY_WIDGET_KEYS.KnowledgeStream,
    name: 'KnowledgeStream',
    title: 'Knowledge Stream',
    description:
      'Live feed of recent published community discussions, featured highlights, replies, and reactions across accessible forums.',
    icon: 'fa-solid fa-stream',
    sizeClass: 'wide',
    colSpan: 12,
    rowSpan: 4,
    supportedSurfaces: BOARD_SURFACES,
    properties: [SPACE_FILTER_PROPERTY, FORUM_FILTER_PROPERTY, MAX_ITEMS_PROPERTY],
    settingsSchema: buildSettingsSchema('Knowledge Stream', [
      ['spaceId', 'Community Space ID', 'string'],
      ['forumId', 'Forum ID', 'string'],
      ['maxItems', 'Maximum items', 'number'],
    ]),
    events: [POST_SELECTED_EVENT],
  },
  {
    componentId: '084C51F3-C76C-43D6-9B71-4A473E30D06B',
    key: COMMUNITY_WIDGET_KEYS.QaCanon,
    name: 'QaCanon',
    title: 'Q&A Canon',
    description:
      'Epistemic Q&A Canon summary tracking Canon Verified answers, acceptance rate, AI confidence, and items needing review.',
    icon: 'fa-solid fa-check-double',
    sizeClass: 'md',
    colSpan: 6,
    rowSpan: 3,
    supportedSurfaces: BOARD_SURFACES,
    properties: [SPACE_FILTER_PROPERTY, MAX_ITEMS_PROPERTY],
    settingsSchema: buildSettingsSchema('Q&A Canon', [
      ['spaceId', 'Community Space ID', 'string'],
      ['maxItems', 'Maximum items', 'number'],
    ]),
    events: [POST_SELECTED_EVENT],
  },
  {
    componentId: '5A56D1AF-2497-4BD4-A098-94553FB4E6CE',
    key: COMMUNITY_WIDGET_KEYS.IdeationWallet,
    name: 'IdeationWallet',
    title: 'Ideation Wallet & Campaigns',
    description:
      'Active ideation campaigns, personal point wallet budget balance, and top ideas ranked by quadratic effective votes.',
    icon: 'fa-solid fa-lightbulb',
    sizeClass: 'md',
    colSpan: 6,
    rowSpan: 3,
    supportedSurfaces: BOARD_SURFACES,
    properties: [CAMPAIGN_FILTER_PROPERTY, MAX_ITEMS_PROPERTY],
    settingsSchema: buildSettingsSchema('Ideation Wallet & Campaigns', [
      ['campaignId', 'Idea Campaign Forum ID', 'string'],
      ['maxItems', 'Maximum ideas', 'number'],
    ]),
    events: [IDEA_SELECTED_EVENT],
  },
  {
    componentId: '2C5C2712-0B69-4B56-ACAF-F7E06689B1F2',
    key: COMMUNITY_WIDGET_KEYS.LivingDocs,
    name: 'LivingDocs',
    title: 'Living Docs & Mini-Apps',
    description:
      'Collaborative documents, artifacts, and interactive mini-apps across accessible community forums with modality and play metrics.',
    icon: 'fa-solid fa-file-signature',
    sizeClass: 'md',
    colSpan: 6,
    rowSpan: 3,
    supportedSurfaces: BOARD_SURFACES,
    properties: [SPACE_FILTER_PROPERTY, MAX_ITEMS_PROPERTY],
    settingsSchema: buildSettingsSchema('Living Docs & Mini-Apps', [
      ['spaceId', 'Community Space ID', 'string'],
      ['maxItems', 'Maximum items', 'number'],
    ]),
    events: [POST_SELECTED_EVENT],
  },
  {
    componentId: 'E0085306-6DA6-4AE9-8891-3C4CDFF97B00',
    key: COMMUNITY_WIDGET_KEYS.CommunityDigest,
    name: 'CommunityDigest',
    title: 'Community Digest & Highlights',
    description:
      'Featured and top community posts paired with your digest cadence and one-click server-side PDF digest export.',
    icon: 'fa-solid fa-newspaper',
    sizeClass: 'md',
    colSpan: 6,
    rowSpan: 2,
    supportedSurfaces: COMPACT_SURFACES,
    properties: [SPACE_FILTER_PROPERTY, MAX_ITEMS_PROPERTY],
    settingsSchema: buildSettingsSchema('Community Digest & Highlights', [
      ['spaceId', 'Community Space ID', 'string'],
      ['maxItems', 'Maximum highlights', 'number'],
    ]),
    events: [POST_SELECTED_EVENT],
  },
  {
    componentId: 'EACCB8B7-7C77-4677-94FA-B1106B6AE14D',
    key: COMMUNITY_WIDGET_KEYS.CommunityPulse,
    name: 'CommunityPulse',
    title: 'Community Pulse',
    description:
      'Compact health snapshot across accessible forums, published posts, unanswered questions, active ideation campaigns, and open flags.',
    icon: 'fa-solid fa-heart-pulse',
    sizeClass: 'md',
    colSpan: 6,
    rowSpan: 2,
    supportedSurfaces: COMPACT_SURFACES,
    properties: [SPACE_FILTER_PROPERTY],
    settingsSchema: buildSettingsSchema('Community Pulse', [
      ['spaceId', 'Community Space ID', 'string'],
    ]),
    events: [],
  },
  {
    componentId: '71856307-8F9C-49EA-94BB-4B30C2DE7937',
    key: COMMUNITY_WIDGET_KEYS.ModerationQueue,
    name: 'ModerationQueue',
    title: 'Moderation Queue',
    description:
      'Open community post flags awaiting moderator review with reason categories, details, and direct post navigation.',
    icon: 'fa-solid fa-flag',
    sizeClass: 'md',
    colSpan: 6,
    rowSpan: 2,
    supportedSurfaces: COMPACT_SURFACES,
    properties: [MAX_ITEMS_PROPERTY],
    settingsSchema: buildSettingsSchema('Moderation Queue', [
      ['maxItems', 'Maximum flags', 'number'],
    ]),
    events: [POST_SELECTED_EVENT],
  },
];

const CATALOG_BY_KEY = new Map<CommunityWidgetKey, CommunityWidgetCatalogEntry>(
  COMMUNITY_WIDGET_CATALOG.map((entry) => [entry.key, entry]),
);

/** Look up the canonical catalog definition for a compiled Community widget key. */
export function GetCommunityWidgetCatalogEntry(key: CommunityWidgetKey): CommunityWidgetCatalogEntry {
  const entry = CATALOG_BY_KEY.get(key);
  if (!entry) {
    throw new Error(`Unknown Community widget key: ${key}`);
  }
  return entry;
}

/** Build `WidgetDiscoveryMetadata` for a compiled BizApps Community dashboard widget class. */
export function DescribeCommunityWidget(key: CommunityWidgetKey): WidgetDiscoveryMetadata {
  const entry = GetCommunityWidgetCatalogEntry(key);
  return BuildWidgetDiscoveryFromCompiledClass(entry.key, {
    Name: entry.name,
    Title: entry.title,
    Description: entry.description,
    Icon: entry.icon,
    Category: COMMUNITY_WIDGET_CATEGORY,
    ApplicationID: COMMUNITY_APPLICATION_ID,
    ApplicationName: COMMUNITY_APPLICATION_NAME,
    ApplicationIcon: COMMUNITY_APPLICATION_ICON,
    SelfHeaded: true,
    DefaultSizeClass: entry.sizeClass,
    DefaultColSpan: entry.colSpan,
    DefaultRowSpan: entry.rowSpan,
    SupportedSurfaces: entry.supportedSurfaces,
    Properties: entry.properties,
    SettingsSchema: entry.settingsSchema,
    Events: entry.events,
  });
}
