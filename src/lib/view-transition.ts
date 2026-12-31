import { flushSync } from "react-dom";

/**
 * Apply a navigation in the same user interaction, in request order. No native
 * View Transition is started: it used to be skipped immediately, but still
 * delayed the update to a rendering task. The glass seat and incoming content
 * animate independently in place. The synchronous commit keeps `onApplied`
 * handoff acknowledgements behind the source editor's removal, while existing
 * async shell warm-up and Settings leave guards still control WHEN it lands.
 *
 * Only call from event handlers, never during render or an effect.
 */
export function startViewTransition(
  update: () => void,
  _options: { animate?: boolean } = {},
): void {
  flushSync(update);
}
