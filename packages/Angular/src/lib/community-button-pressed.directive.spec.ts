// @vitest-environment jsdom
import '@angular/compiler';
import { ChangeDetectionStrategy, Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed, getTestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { MJButtonDirective } from '@memberjunction/ng-ui-components';
import {
  CommunityAttachmentGalleryComponent,
  CommunityButtonPressedDirective,
  CommunityMediaLibraryComponent,
  QuadraticVotingSliderComponent,
} from '@mj-biz-apps/community-ng-widgets';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

beforeAll(() => {
  try {
    getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
  } catch {
    // Environment already initialized
  }
});

afterEach(() => {
  TestBed.resetTestingModule();
  document.body.innerHTML = '';
});

@Component({
  standalone: true,
  imports: [MJButtonDirective, CommunityButtonPressedDirective],
  changeDetection: ChangeDetectionStrategy.Default,
  template: `
    <div role="group" aria-label="Filter pills">
      @for (opt of options; track opt) {
        <button
          mjButton
          Variant="flat"
          Size="sm"
          type="button"
          class="test-pill"
          [attr.data-opt]="opt"
          [mjcPressed]="active === opt"
          (click)="selectExclusive(opt)"
        >
          {{ opt }}
        </button>
      }
    </div>
    <button
      mjButton
      Variant="icon"
      Size="sm"
      type="button"
      class="test-toggle"
      [mjcPressed]="maximized"
      (click)="toggleMaximized()"
    >
      Toggle
    </button>
    <button
      mjButton
      Variant="flat"
      Size="sm"
      type="button"
      class="test-guarded-toggle"
      [mjcPressed]="liked"
      (click)="tryToggleLiked()"
    >
      Like
    </button>
  `,
})
class ToggleHostComponent {
  public options = ['daily', 'weekly', 'off'];
  public active = 'daily';
  public maximized = true;
  public liked = false;
  public allowLikeToggle = false;

  public selectExclusive(opt: string): void {
    this.active = opt;
  }

  public toggleMaximized(): void {
    this.maximized = !this.maximized;
  }

  public tryToggleLiked(): void {
    if (this.allowLikeToggle) {
      this.liked = !this.liked;
    }
  }
}

describe('CommunityButtonPressedDirective with real MJButtonDirective', () => {
  it('renders aria-pressed on first render and never desyncs active exclusive pills or guarded toggles', () => {
    TestBed.configureTestingModule({
      imports: [ToggleHostComponent],
      providers: [provideZonelessChangeDetection()],
    });

    const fixture = TestBed.createComponent(ToggleHostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const dailyBtn = el.querySelector('[data-opt="daily"]') as HTMLButtonElement;
    const weeklyBtn = el.querySelector('[data-opt="weekly"]') as HTMLButtonElement;
    const offBtn = el.querySelector('[data-opt="off"]') as HTMLButtonElement;
    const maxBtn = el.querySelector('.test-toggle') as HTMLButtonElement;
    const likeBtn = el.querySelector('.test-guarded-toggle') as HTMLButtonElement;

    // First render must emit aria-pressed on every button (MJButtonDirective does NOT clear it).
    expect(dailyBtn.getAttribute('aria-pressed')).toBe('true');
    expect(weeklyBtn.getAttribute('aria-pressed')).toBe('false');
    expect(offBtn.getAttribute('aria-pressed')).toBe('false');
    expect(maxBtn.getAttribute('aria-pressed')).toBe('true');
    expect(likeBtn.getAttribute('aria-pressed')).toBe('false');

    // Clicking the ALREADY-active exclusive pill must keep aria-pressed="true".
    dailyBtn.click();
    fixture.detectChanges();
    expect(dailyBtn.getAttribute('aria-pressed')).toBe('true');
    expect(dailyBtn.classList.contains('mj-btn--selected')).toBe(true);

    // Clicking an inactive pill switches selection cleanly.
    weeklyBtn.click();
    fixture.detectChanges();
    expect(dailyBtn.getAttribute('aria-pressed')).toBe('false');
    expect(weeklyBtn.getAttribute('aria-pressed')).toBe('true');

    // Independent toggle flips both ways cleanly.
    maxBtn.click();
    fixture.detectChanges();
    expect(maxBtn.getAttribute('aria-pressed')).toBe('false');
    maxBtn.click();
    fixture.detectChanges();
    expect(maxBtn.getAttribute('aria-pressed')).toBe('true');

    // Rejected/async toggle stays false until parent flips state.
    likeBtn.click();
    fixture.detectChanges();
    expect(likeBtn.getAttribute('aria-pressed')).toBe('false');
    fixture.componentInstance.allowLikeToggle = true;
    likeBtn.click();
    fixture.detectChanges();
    expect(likeBtn.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('Promoted QuadraticVotingSliderComponent from @mj-biz-apps/community-ng-widgets', () => {
  it('renders quadratic vote readout and re-syncs pointsAllocated on input change', () => {
    TestBed.configureTestingModule({
      imports: [QuadraticVotingSliderComponent],
      providers: [provideZonelessChangeDetection()],
    });

    const fixture = TestBed.createComponent(QuadraticVotingSliderComponent);
    fixture.componentRef.setInput('ideaPostId', 'idea-1');
    fixture.componentRef.setInput('allocationMode', 'Quadratic');
    fixture.componentRef.setInput('budgetPoints', 100);
    fixture.componentRef.setInput('existingPointsOnThisIdea', 16);
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('16 pts');
    expect(text).toContain('Effective votes: 4');
    expect(text).toContain('Remaining budget: 84');

    fixture.componentRef.setInput('ideaPostId', 'idea-2');
    fixture.componentRef.setInput('existingPointsOnThisIdea', 25);
    fixture.detectChanges();

    const updatedText = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(updatedText).toContain('25 pts');
    expect(updatedText).toContain('Effective votes: 5');
  });
});

describe('Promoted CommunityAttachmentGalleryComponent & CommunityMediaLibraryComponent from @mj-biz-apps/community-ng-widgets', () => {
  it('renders CommunityAttachmentGalleryComponent with real MJButtonDirective & CommunityButtonPressedDirective', () => {
    TestBed.configureTestingModule({
      imports: [CommunityAttachmentGalleryComponent],
      providers: [provideZonelessChangeDetection()],
    });

    const fixture = TestBed.createComponent(CommunityAttachmentGalleryComponent);
    fixture.componentRef.setInput('attachments', [
      {
        id: 'att-audio-1',
        postId: 'post-1',
        kind: 'audio',
        fileName: 'briefing-1.mp3',
        mimeType: 'audio/mpeg',
        sizeBytes: 1024,
        url: 'https://cdn.example.com/briefing-1.mp3',
        sequence: 1,
      },
      {
        id: 'att-audio-2',
        postId: 'post-1',
        kind: 'audio',
        fileName: 'briefing-2.mp3',
        mimeType: 'audio/mpeg',
        sizeBytes: 2048,
        url: 'https://cdn.example.com/briefing-2.mp3',
        sequence: 2,
      },
    ]);
    fixture.detectChanges();

    const pills = (fixture.nativeElement as HTMLElement).querySelectorAll('.mjc-att-track-pill');
    expect(pills.length).toBe(2);
    expect(pills[0].getAttribute('aria-pressed')).toBe('true');
    expect(pills[1].getAttribute('aria-pressed')).toBe('false');
  });

  it('renders CommunityMediaLibraryComponent filter pills with preserved aria-pressed state', () => {
    TestBed.configureTestingModule({
      imports: [CommunityMediaLibraryComponent],
      providers: [provideZonelessChangeDetection()],
    });

    const fixture = TestBed.createComponent(CommunityMediaLibraryComponent);
    fixture.componentRef.setInput('entries', []);
    fixture.detectChanges();

    const kindPills = (fixture.nativeElement as HTMLElement).querySelectorAll('button[mjButton][aria-pressed]');
    expect(kindPills.length).toBeGreaterThanOrEqual(2);
    expect(kindPills[0].getAttribute('aria-pressed')).toBe('true');
  });
});
