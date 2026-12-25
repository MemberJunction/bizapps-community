import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import { CommunityHubResourceModel, LoadBizAppsCommunityClient } from './lib/client-bootstrap.ts';

describe('@mj-biz-apps/community-ng client bootstrap', () => {
  it('bootstraps client entities and UI drivers and exposes primary hub views', () => {
    LoadBizAppsCommunityClient();
    const model = new CommunityHubResourceModel();
    const views = model.GetPrimaryViews();
    expect(views.length).toBe(5);
    expect(views[0].key).toBe('stream');
  });
});
