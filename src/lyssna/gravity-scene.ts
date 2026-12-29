import type { RefObject } from "react";
import type { Entity, prepareGravity } from "./gravity-timeline";
import {
  adjustRotation,
  bounceWordsApart,
  createBody,
  GRAVITY,
  hash,
  lineHeight,
  lineLayout,
  random,
  measure,
  spawn,
  staticLayout,
  step,
  trackWindow,
  visibleWordCount,
  type Field,
  type Rect,
  type WindowMotion,
} from "./space-gravity";
import { frameDue } from "./frame-cap";
import { trackGravityStage, type GravityBody } from "../gravity-frame";
import { collideWithVisualiser } from "./gravity-visualiser";
import type { VisualiserFrame } from "./visualiser-frame";
import { drawLinks } from "./gravity-links";

function relative(element: Element | null | undefined, stage: DOMRect) {
  const rect = element?.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return undefined;
  return {
    left: rect.left - stage.left,
    top: rect.top - stage.top,
    right: rect.right - stage.left,
    bottom: rect.bottom - stage.top,
  };
}
const union = (rects: (Rect | undefined)[]) =>
  rects.reduce<Rect | undefined>(
    (all, rect) =>
      !rect
        ? all
        : !all
          ? rect
          : {
              left: Math.min(all.left, rect.left),
              top: Math.min(all.top, rect.top),
              right: Math.max(all.right, rect.right),
              bottom: Math.max(all.bottom, rect.bottom),
            },
    undefined,
  );
const contains = (outer: Rect | undefined, inner: Rect | undefined) =>
  !!outer &&
  !!inner &&
  outer.left <= inner.left &&
  outer.top <= inner.top &&
  outer.right >= inner.right &&
  outer.bottom >= inner.bottom;

/** Where words may float on this page, as the fork measures it: the whole
 * page above the credits. Over Canvas only the song details and controls
 * block words; otherwise words also drift around the artwork, above it and
 * below the title. Lines start laid out in the lyrics column. */
type GravityField = Field & { bars?: Rect };

function measureField(stage: HTMLElement, visualiser?: HTMLCanvasElement): GravityField {
  const box = stage.getBoundingClientRect();
  const page = stage.closest(".lyrics-page");
  const bounds = { width: stage.clientWidth, height: stage.clientHeight };
  const bars = relative(visualiser, box);
  const canvas =
    !!page?.matches(".canvas-lyrics:not(.narrow)") &&
    !page.matches(".no-artwork");
  const footer = relative(page?.querySelector(".gravity-credits"), box);
  const column = relative(page?.querySelector(".lyrics-body"), box);
  const area = { left: 0, top: 0, right: bounds.width, bottom: bounds.height };
  area.bottom = Math.min(area.bottom, footer?.top ?? area.bottom);
  const toolbar = relative(page?.querySelector(".lyrics-toolbar"), box);
  // Title and artists sit together; the full screen controls can be far
  // from them (over a canvas, title bottom left and controls top left), so
  // they block on their own rather than as one box across the page.
  const dock = union(
    [".lyrics-title", ".lyrics-artists"].map((selector) =>
      relative(page?.querySelector(selector), box),
    ),
  );
  const controls = relative(
    page?.querySelector(".lyrics-fullscreen-controls"),
    box,
  );
  const cover = canvas
    ? undefined
    : relative(
        page?.querySelector(".lyrics-media .cover") ??
          page?.querySelector(".lyrics-media"),
        box,
      );
  return {
    bounds,
    bars: bars && box.width && box.height ? {
      left: bars.left * bounds.width / box.width, right: bars.right * bounds.width / box.width,
      top: bars.top * bounds.height / box.height, bottom: bars.bottom * bounds.height / box.height,
    } : undefined,
    area,
    layout: column && {
      ...column,
      bottom: Math.min(column.bottom, area.bottom),
    },
    footer,
    cover,
    blockers: [
      dock,
      controls,
      contains(dock, toolbar) ||
      contains(controls, toolbar) ||
      contains(cover, toolbar)
        ? undefined
        : toolbar,
    ].filter((rect): rect is Rect => !!rect),
  };
}

export type { GravityBody } from "../gravity-frame";

function spawnLines(
  lines: Map<string, string[]>,
  bodies: Map<string, GravityBody>,
  elements: Map<string, HTMLElement>,
  byKey: ReadonlyMap<string, Entity>,
  field: GravityField,
  element: HTMLElement,
  reduceMotion: boolean,
  renderFrame: number,
) {
  // Each new word starts near its place in its line, laid out across
  // the play area and centred in it, then drifts from there.
  // Beside artwork, words start in the lyrics column. Over a canvas
  // nothing needs dodging, so they start spread across the stage.
  const spread = !field.cover && !!element.closest(".canvas-lyrics");
  const area = spread ? field.area! : (field.layout ?? field.area!);
  const occupied: GravityBody[] = [];
  for (const [key, body] of bodies)
    if (body.entryFrame !== undefined && elements.has(key)) occupied.push(body);
  for (const keys of lines.values()) {
    const members = keys.map((key) => bodies.get(key)!);
    if (members.every((body) => body.entryFrame !== undefined)) continue;
    const width = area.right - area.left - GRAVITY.edgePadding * 2;
    const layout = lineLayout(
      members,
      width,
      !!byKey.get(keys[0])?.opposite,
      spread ? lineHeight(members) * 1.1 : 0,
    );
    // Spread lines each start at their own seeded spot across the
    // stage, so lines don't all pile up from the middle and get pushed
    // to one side.
    const placeX = spread ? random(hash(`${keys[0]}:x`)) * 2 - 1 : 0,
      placeY = spread ? random(hash(`${keys[0]}:y`)) * 2 - 1 : 0;
    let left = Infinity, right = -Infinity;
    for (let i = 0; i < members.length; i++) {
      const x = layout.places[i].x, half = members[i].width / 2;
      left = Math.min(left, x - half);
      right = Math.max(right, x + half);
    }
    const rowWidth = right - left;
    const slackX = Math.max(0, width - rowWidth) / 2,
      slackY = Math.max(0, area.bottom - area.top - layout.height) / 2;
    const top =
      area.top +
      (area.bottom - area.top - layout.height) / 2 +
      placeY * slackY * 0.8;
    for (let index = 0; index < members.length; index++) {
      const body = members[index];
      body.naturalX =
        area.left +
        GRAVITY.edgePadding +
        layout.places[index].x +
        placeX * slackX * 0.8;
      body.naturalY = top + layout.places[index].y;
    }
    for (const body of members) {
      if (body.entryFrame !== undefined) continue;
      spawn(body, occupied, field, reduceMotion);
      body.entryFrame = renderFrame;
      occupied.push(body);
    }
  }
}

interface GravitySettings {
  maxRotation: number;
  rotationSpeed: number;
  bounceWords: boolean;
  shownKeys: ReadonlySet<string>;
  prepared: ReturnType<typeof prepareGravity>;
  reduceMotion: boolean;
  waitKey: string;
  linkWidth: number;
  visualiser?: RefObject<VisualiserFrame | null>;
}

export type GravityView = ReturnType<typeof trackGravityStage>;

/** Owns the stage observer and frame loop for the lifetime of one mounted view. */
export function runGravityScene({
  stage, stageView, elements, bodies, live, links, lastTime, setBaselineCount,
}: {
  stage: RefObject<HTMLElement | null>;
  stageView: RefObject<GravityView | undefined>;
  elements: Map<string, HTMLElement>;
  bodies: Map<string, GravityBody>;
  live: RefObject<GravitySettings>;
  links: RefObject<SVGSVGElement | null>;
  lastTime: RefObject<number>;
  setBaselineCount: (count: number) => void;
}) {
  const element = stage.current;
  if (!element) return;
  const frameWindow = element.ownerDocument.defaultView ?? window;
  const view = stageView.current = trackGravityStage(element);
  for (const node of elements.values()) view.add(node);
  let frame = 0,
    renderFrame = 0,
    last = frameWindow.performance.now(),
    fieldAt = 0,
    field: GravityField | undefined,
    lastCanvas: HTMLCanvasElement | undefined,
    staticKey = "";
  const motion: WindowMotion = { vx: 0, vy: 0 };
  let nextSample = last;
  // Keep element order for writes and body order for physics. Rebuild
  // these lists together on visibility, ref or measurement changes.
  const { mounted } = view;
  const active: GravityBody[] = [];
  const exiting: GravityBody[] = [];
  let lastShown: ReadonlySet<string> | undefined;
  let wasStatic = false;
  let bodyCount = 0;
  let revealing = false;
  let staticRows: GravityBody[][] = [];

  const syncWords = (field: GravityField, measured: boolean) => {
    const { shownKeys, prepared, reduceMotion, waitKey } = live.current;
    const { byKey } = prepared;
    let wordResized = false, needsSpawn = false;
    mounted.length = 0;
    for (const [key, node] of elements) {
      const word = view.word(node);
      mounted.push(word);
      word.body = bodies.get(key);
      const size = word.size;
      if (!size?.width || !size.height) continue;
      let body = word.body;
      if (!body) {
        const entity = byKey.get(key);
        body = createBody(
          entity?.seed ?? hash(key),
          entity?.speed ?? 1,
          entity ? prepared.leads[entity.lead].start : 0,
          entity?.order ?? -1,
        );
        word.body = body;
        bodies.set(key, body);
      }
      if (body.entryFrame === undefined && shownKeys.has(key)) needsSpawn = true;
      if (body.width !== size.width || body.height !== size.height) {
        measure(body, size.width, size.height);
        wordResized = true;
      }
    }
    // Moving bodies keep their coordinates between spawns.
    if (needsSpawn || reduceMotion) {
      const lines = new Map<string, string[]>();
      for (const key of shownKeys) {
        const node = elements.get(key);
        if (!node || !view.word(node).size?.width || !bodies.has(key)) continue;
        const line = key === waitKey ? key : String(byKey.get(key)?.line);
        const group = lines.get(line);
        if (group) group.push(key);
        else lines.set(line, [key]);
      }
      if (needsSpawn) {
        spawnLines(lines, bodies, elements, byKey, field, element, reduceMotion, renderFrame);
      }
      if (reduceMotion) {
        const rows = [...lines.values()];
        const key = rows.flat().join("|");
        staticRows = rows.map(row => row.map(key => bodies.get(key)!));
        if (key !== staticKey || measured || wordResized) staticLayout(staticRows, field);
        staticKey = key;
      }
    }
    if (!reduceMotion) staticRows = [];
    active.length = exiting.length = 0;
    for (const [key, body] of bodies) {
      // Words that left the screen start fresh when they return.
      if (!elements.has(key)) bodies.delete(key);
      else if (!reduceMotion && body.entryFrame !== undefined) (shownKeys.has(key) ? active : exiting).push(body);
    }
  };

  const tick = (now: number) => {
    frame = frameWindow.requestAnimationFrame(tick);
    if (!frameDue(last, now)) return;
    renderFrame += 1;
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    let measured = false;
    const visualiser = live.current.visualiser?.current;
    const canvas = visualiser?.canvas;
    if (view.takeStageResize() || !field || canvas !== lastCanvas || now - fieldAt > 250) {
      fieldAt = now;
      measured = true;
      lastCanvas = canvas;
      field = measureField(element, canvas);
      const next = visibleWordCount(field);
      setBaselineCount(next);
    }
    if (field.bounds.width < 1 || field.bounds.height < 1) return;
    const { shownKeys, prepared, reduceMotion } = live.current;
    // React replaces shownKeys on a visibility change. ResizeObserver and
    // word refs report the remaining changes to the measured word set.
    const changed = view.takeWordChanges() || shownKeys !== lastShown ||
      reduceMotion !== wasStatic || bodies.size !== bodyCount;
    const layout = changed || (reduceMotion && measured);
    if (changed) {
      if (wasStatic && !reduceMotion) nextSample = now;
      lastShown = shownKeys;
      wasStatic = reduceMotion;
      revealing = true;
      syncWords(field, measured);
      bodyCount = bodies.size;
    } else if (layout) {
      // Only the field changed. Keep the same row membership.
      staticLayout(staticRows, field);
    }
    if (!reduceMotion) {
      // Read the main window at 10 Hz and external windows on every frame.
      // Between samples the last position is stationary, so velocity decays.
      if (frameWindow !== window || now >= nextSample || motion.x === undefined) {
        trackWindow(motion, dt, frameWindow.screenX, frameWindow.screenY);
        // Keep the cadence after a late or skipped frame.
        nextSample = now + 100 - (now - nextSample) % 100;
      } else trackWindow(motion, dt);
      const { maxRotation, rotationSpeed, bounceWords } = live.current;
      const adjust = maxRotation !== 180 || rotationSpeed !== 1;
      if (adjust) for (const body of active) body.previousAngle = body.angle;
      step(active, dt, field, motion, exiting);
      if (adjust) for (const body of active)
        adjustRotation(body, body.previousAngle!, maxRotation, rotationSpeed);
      if (visualiser && field.bars) collideWithVisualiser(active, renderFrame, visualiser, field.bars);
      if (bounceWords) bounceWordsApart(active, field);
    }
    if (!reduceMotion || layout) view.paint();
    if (links.current)
      drawLinks(
        links.current,
        prepared.byKey,
        bodies,
        elements,
        lastTime.current,
        live.current.linkWidth,
        reduceMotion ? undefined : dt,
      );
    if (revealing) {
      revealing = false;
      for (const { body, node } of mounted) {
        if (body?.entryFrame === undefined || node.hasAttribute("data-spawned")) continue;
        // Wait one frame so a moving word fades in where it spawned.
        if (reduceMotion || body.entryFrame < renderFrame)
          node.setAttribute("data-spawned", "");
        else revealing = true;
      }
    }
  };
  frame = frameWindow.requestAnimationFrame(tick);
  return () => {
    frameWindow.cancelAnimationFrame(frame);
    view.dispose();
    stageView.current = undefined;
  };
}
