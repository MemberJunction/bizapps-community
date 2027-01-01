import { DestroyRef, Directive, Input, inject } from '@angular/core';
import { MJButtonDirective } from '@memberjunction/ng-ui-components';

/**
 * Controlled `aria-pressed` adapter for `<button mjButton>`.
 *
 * `MJButtonDirective` unconditionally host-binds `attr.aria-pressed` to `null` whenever
 * `Toggleable` is `false`, wiping out any template `[attr.aria-pressed]` binding. When
 * `Toggleable` is `true`, `MJButtonDirective.OnClick()` unconditionally toggles `Selected`
 * on click — which desyncs exclusive filter/tab/track pills when the active button is clicked
 * and the parent expression stays `true`.
 *
 * Attaching `[mjcPressed]="expr"` enables `Toggleable`, sets `Selected` synchronously from the
 * parent expression before first-render host bindings run, and immediately reverts any internal
 * self-toggle on `SelectedChange` so the parent's `(click)` handler and expression remain the
 * single source of truth for `aria-pressed` and `.mj-btn--selected`.
 */
@Directive({
  standalone: true,
  selector: 'button[mjButton][mjcPressed]',
})
export class CommunityButtonPressedDirective {
  private readonly btn = inject(MJButtonDirective, { self: true });
  private readonly destroyRef = inject(DestroyRef);
  private pressed = false;

  constructor() {
    const subscription = this.btn.SelectedChange.subscribe(() => {
      if (this.btn.Selected !== this.pressed) {
        this.btn.Selected = this.pressed;
      }
    });
    this.destroyRef.onDestroy(() => {
      subscription.unsubscribe();
    });
  }

  @Input({ required: true })
  public set mjcPressed(value: boolean) {
    this.pressed = Boolean(value);
    this.btn.Toggleable = true;
    this.btn.Selected = this.pressed;
  }

  public get mjcPressed(): boolean {
    return this.pressed;
  }
}
