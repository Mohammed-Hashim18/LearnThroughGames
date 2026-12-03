/**
 * One window for the whole app: the main window keeps its side menu, and every other page
 * (settings, progress, knowledge map, weekly summary, phone, make a pack, review) shows in the
 * area next to it instead of in a window of its own.
 *
 * Each page is still its own sandboxed web page with its own preload and IPC (a WebContentsView
 * inside the main window), so nothing about what a page may do changes. The main window's page
 * tells us where the page area is (the side menu's box), and which page the menu shows as open.
 */
import { type BrowserWindow, WebContentsView, type WebPreferences } from 'electron';
import type { HomePage } from '../shared/home-bridge.ts';

export type PageId = HomePage;

/** The side menu's width (home.css .shell) until the page reports where it really is. */
const SIDE_WIDTH = 248;

/** The side menu's box in the main window's page, in CSS pixels. */
export interface SideBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the rest of the app needs from a page (the old windows' API, for the parts used). */
export interface Page {
  readonly id: PageId;
  readonly webContents: Electron.WebContents;
  /** The window the page lives in (for dialogs). */
  readonly owner: BrowserWindow;
  isDestroyed(): boolean;
  show(): void;
  focus(): void;
  close(): void;
  on(event: 'closed', listener: () => void): void;
}

export interface PageHost {
  /** The page if it is open, else a new one (not loaded: the caller loads it). */
  open(id: PageId, webPreferences: WebPreferences): Page;
  get(id: PageId): Page | undefined;
  /** Back to the main window's own content (pages stay open behind it). */
  home(): void;
  /** The page shown now, or null for the main window's content. */
  current(): PageId | null;
  /** The main window's page reports where its side menu is. */
  setSide(box: SideBox): void;
}

export function createPageHost(deps: {
  /** The main window (opened if needed). */
  window: () => BrowserWindow;
  /** The menu shows which page is open. */
  changed: () => void;
  background: string;
  /** Arabic: the side menu is on the right. */
  rtl: () => boolean;
  /**
   * Pages closed as soon as another one (or the main page) is shown, instead of waiting in the
   * background: the ones a PIN unlocks (settings, review), so leaving them locks them again.
   */
  closeWhenLeft?: readonly PageId[];
}): PageHost {
  const pages = new Map<PageId, { view: WebContentsView; page: Page; closed: (() => void)[] }>();
  let shown: PageId | null = null;
  let side: SideBox | undefined;
  let owner: BrowserWindow | undefined;

  /** The page area: the window minus the side menu (beside it, or under it when narrow). */
  const area = (win: BrowserWindow) => {
    const [width = 0, height = 0] = win.getContentSize();
    const zoom = win.webContents.getZoomFactor();
    const box = side ?? {
      x: deps.rtl() ? width / zoom - SIDE_WIDTH : 0,
      y: 0,
      width: SIDE_WIDTH,
      height: height / zoom,
    };
    const s = {
      x: Math.round(box.x * zoom),
      y: Math.round(box.y * zoom),
      width: Math.round(box.width * zoom),
      height: Math.round(box.height * zoom),
    };
    // Narrow window: the menu is a bar on top.
    if (s.width >= width * 0.8) {
      const top = s.y + s.height;
      return { x: 0, y: top, width, height: Math.max(0, height - top) };
    }
    // The menu on the left (English) or the right (Arabic).
    const left = s.x < width / 2;
    return left
      ? { x: s.x + s.width, y: 0, width: Math.max(0, width - s.x - s.width), height }
      : { x: 0, y: 0, width: Math.max(0, s.x), height };
  };

  const layout = () => {
    if (!owner || owner.isDestroyed()) return;
    const bounds = area(owner);
    for (const [id, entry] of pages) {
      entry.view.setVisible(id === shown);
      if (id === shown) entry.view.setBounds(bounds);
    }
  };

  const attach = (win: BrowserWindow) => {
    if (owner === win) return;
    owner = win;
    win.on('resize', layout);
    win.webContents.on('zoom-changed', () => setTimeout(layout, 50));
    // The main window closes: its pages go with it.
    win.on('closed', () => {
      for (const entry of [...pages.values()]) entry.page.close();
      owner = undefined;
      side = undefined;
      shown = null;
    });
  };

  const remove = (id: PageId) => {
    const entry = pages.get(id);
    if (!entry) return;
    pages.delete(id);
    if (owner && !owner.isDestroyed()) {
      try {
        owner.contentView.removeChildView(entry.view);
      } catch {
        // Already gone with the window.
      }
    }
    if (shown === id) {
      shown = null;
      if (owner && !owner.isDestroyed()) owner.webContents.focus();
    }
    for (const listener of entry.closed) listener();
    deps.changed();
  };

  /** Closes the pages that lock again when left (closeWhenLeft), except the one shown. */
  const closeLeft = (keep: PageId | null) => {
    for (const id of deps.closeWhenLeft ?? []) {
      if (id !== keep) pages.get(id)?.page.close();
    }
  };

  const show = (id: PageId) => {
    const win = deps.window();
    attach(win);
    closeLeft(id);
    shown = id;
    layout();
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    pages.get(id)?.view.webContents.focus();
    deps.changed();
  };

  return {
    open(id, webPreferences) {
      const existing = pages.get(id);
      if (existing) return existing.page;
      const win = deps.window();
      attach(win);
      const view = new WebContentsView({ webPreferences });
      view.setBackgroundColor(deps.background);
      view.setVisible(false);
      win.contentView.addChildView(view);
      const closed: (() => void)[] = [];
      const page: Page = {
        id,
        webContents: view.webContents,
        owner: win,
        isDestroyed: () => view.webContents.isDestroyed() || pages.get(id)?.page !== page,
        show: () => show(id),
        focus: () => show(id),
        close: () => {
          if (!view.webContents.isDestroyed()) view.webContents.close();
          remove(id);
        },
        on: (_event, listener) => void closed.push(listener),
      };
      // A page may close itself (window.close()), or be closed from outside.
      view.webContents.on('destroyed', () => remove(id));
      pages.set(id, { view, page, closed });
      return page;
    },
    get: (id) => pages.get(id)?.page,
    home() {
      closeLeft(null);
      shown = null;
      layout();
      if (owner && !owner.isDestroyed()) owner.webContents.focus();
      deps.changed();
    },
    current: () => shown,
    setSide(box) {
      side = box;
      layout();
    },
  };
}
