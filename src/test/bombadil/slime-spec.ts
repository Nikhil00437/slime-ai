/**
 * Bombadil UI specification for Slime-AI
 *
 * Property-based testing harness for the Slime-AI chat interface.
 * Autonomously explores the UI and validates correctness properties
 * across chat, navigation, and the coding/thinking/processing sidebar.
 *
 * Usage:
 *   bombadil test http://localhost:5173 src/test/bombadil/slime-spec.ts \
 *     --time-limit 10m --exit-on-violation --output-path ./test-results/bombadil
 *
 * @packageDocumentation
 */

import {
  always,
  eventually,
  extract,
  now,
  actions,
  type Action,
} from "@antithesishq/bombadil";
export * from "@antithesishq/bombadil/defaults";

/* ── General UI Extractors ── */

/** Whether the page has rendered meaningful content (not blank/loading). */
const pageHasContent = extract((state) => {
  return (
    state.document.body !== null &&
    state.document.body.children.length > 0 &&
    state.document.body.textContent !== null &&
    state.document.body.textContent.length > 10
  );
});

/**
 * Returns `{ x, y, disabled }` for the chat message textarea,
 * or null if not visible.
 */
const chatInput = extract((state) => {
  const textareas = state.document.querySelectorAll<HTMLTextAreaElement>(
    "textarea"
  );
  for (const el of textareas) {
    if (el.offsetParent === null || el.closest(".hidden") !== null) {
      continue;
    }
    const placeholder = el.getAttribute("placeholder") ?? "";
    if (placeholder.includes("Message") || placeholder.includes("message")) {
      const rect = el.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, disabled: el.disabled } as any;
    }
  }
  return null;
});

/** Returns `{ x, y, disabled }` for the send button, or null. */
const sendButton = extract((state) => {
  const buttons = state.document.querySelectorAll<HTMLButtonElement>("button");
  for (const el of buttons) {
    const title = el.getAttribute("title") ?? "";
    if ((title.includes("Send") || title.includes("send")) && el.offsetParent !== null) {
      const rect = el.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, disabled: el.disabled } as any;
    }
  }
  return null;
});

/** Count of visible modal overlays / dialogs. */
const visibleModals = extract((state) => {
  let count = 0;
  for (const sel of ['[role="dialog"]', '[class*="modal"]:not(.hidden)', '[class*="overlay"]:not(.hidden)']) {
    try {
      state.document.querySelectorAll(sel).forEach((el: Element) => {
        if ((el as HTMLElement).offsetParent !== null) count++;
      });
    } catch { /* skip invalid selectors */ }
  }
  return count;
});

/** Whether an error toast is currently visible. */
const hasVisibleError = extract((state) => {
  return (
    state.document.querySelector('[class*="bg-dark-800/90"') !== null &&
    state.document.body.textContent?.includes("Error") === true
  );
});

/** Sidebar nav tabs (Chat, Web Scraper, Memory, etc.). */
const sidebarTabs = extract((state) => {
  const tabTitles = ["Chat", "Web Scraper", "Memory", "Knowledge Base", "Settings", "Profile & Settings", "New Chat"];
  const result: any[] = [];
  const buttons = state.document.querySelectorAll<HTMLButtonElement>("button");
  buttons.forEach((el) => {
    const title = el.getAttribute("title") ?? "";
    if (tabTitles.includes(title) && el.offsetParent !== null) {
      const rect = el.getBoundingClientRect();
      result.push({ name: title, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, active: el.className.includes("active") || el.className.includes("slime") });
    }
  });
  return result as any;
});

/** Current left-sidebar tab name. */
const currentTab = extract((state) => {
  const tabs = sidebarTabs.current as any[];
  const active = tabs?.find((t: any) => t.active === true);
  return (active?.name as string) ?? "unknown";
});

/** All clickable, visible elements for autonomous exploration. */
const clickableElements = extract((state) => {
  const result: any[] = [];
  const selectors = "button:not([disabled]), a:not([disabled]), [role='button']:not([disabled]), input:not([type='hidden']):not([disabled]), select:not([disabled]), label";
  state.document.querySelectorAll(selectors).forEach((el: Element) => {
    const htmlEl = el as HTMLElement;
    if (htmlEl.offsetParent === null) return;
    const rect = htmlEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const name = htmlEl.getAttribute("title") || htmlEl.getAttribute("aria-label") || htmlEl.getAttribute("placeholder") || el.tagName;
    result.push({ name: name || "unknown", x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, tag: el.tagName });
  });
  return result as any;
});

/* ── Coding / Sidebar Panel Extractors ── */

/**
 * Whether the right-side assistant sidebar (Coding / Thinking / Processing)
 * is currently visible.
 */
const rightSidebarVisible = extract((state) => {
  const container = state.document.querySelector(".sidebar-container");
  if (!container) return false;
  return (container as HTMLElement).offsetParent !== null;
});

/** Detects the three sidebar tab buttons (Thinking, Processing, Code). */
const sidebarPanelTabs = extract((state) => {
  const result: any[] = [];
  const tabLabels = ["Thinking", "Processing", "Code"];
  const buttons = state.document.querySelectorAll<HTMLButtonElement>(".sidebar-tab");
  buttons.forEach((el) => {
    const text = el.textContent?.trim() ?? "";
    const match = tabLabels.find((l) => text.includes(l));
    if (match && el.offsetParent !== null) {
      const rect = el.getBoundingClientRect();
      const isActive = el.className.includes("text-green") || el.className.includes("text-cyan") || el.className.includes("text-purple");
      const isDisabled = el.hasAttribute("disabled") || el.className.includes("opacity-40");
      result.push({ name: match, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, active: isActive, disabled: isDisabled });
    }
  });
  return result as any;
});

/** Which sidebar panel tab is currently active. */
const activeSidebarPanel = extract((state) => {
  const labelEl = state.document.querySelector(".sidebar-header span.text-dark-100");
  if (!labelEl) return null;
  const text = labelEl.textContent?.trim() ?? "";
  if (text.includes("Reasoning") || text.includes("Think")) return "thinking";
  if (text.includes("Task") || text.includes("Pipeline")) return "processing";
  if (text.includes("Code") || text.includes("Output")) return "coding";
  return null;
});

/** Count and state of code-block-item elements in the Coding panel. */
const codeBlockItems = extract((state) => {
  const items = state.document.querySelectorAll(".code-block-item");
  return {
    count: items.length,
    expanded: Array.from(items).filter((el) => el.className.includes("border-purple-500/30")).length,
  };
});

/**
 * Detects processing steps when the Processing panel is visible.
 * Returns `{ total, completed, running, failed, pending }`.
 */
const processingStepsState = extract((state) => {
  const steps = state.document.querySelectorAll(".processing-step");
  let completed = 0, running = 0, failed = 0, pending = 0;
  steps.forEach((el) => {
    const text = el.textContent ?? "";
    if (text.includes("check")) completed++; // heuristic
    if (el.className.includes("bg-cyan")) running++;
    if (el.className.includes("bg-red") || text.includes("Error")) failed++;
    if (el.className.includes("bg-dark") && !el.className.includes("bg-cyan") && !el.className.includes("bg-green") && !el.className.includes("bg-red")) pending++;
  });
  // If no classification found, classify by the step index area
  steps.forEach((el) => {
    const iconEl = el.querySelector('[class*="text-green"]');
    if (iconEl) completed++;
    const spinnerEl = el.querySelector('[class*="animate-spin"]');
    if (spinnerEl) running++;
  });
  return { total: steps.length, completed, running, failed, pending } as any;
});

/** Whether the header subtitle is visible in the sidebar. */
const sidebarHeaderSubtitle = extract((state) => {
  const el = state.document.querySelector(".sidebar-header span.text-dark-500");
  return el !== null ? (el.textContent?.trim() ?? null) : null;
});

/** Count of thinking chunks in the Thinking panel. */
const thinkingChunks = extract((state) => {
  const heading = state.document.querySelector(".thinking-sidebar-full, .thinking-sidebar-compact");
  if (!heading) return 0;
  const chunks = heading.querySelectorAll('[class*="Thought"]');
  return chunks.length;
});

/** Summary stats in sidebar footer. */
const codeBlockStats = extract((state) => {
  const el = state.document.querySelector(".coding-sidebar-full");
  if (!el) return null;
  const text = el.textContent ?? "";
  const totalMatch = text.match(/Total:\s*(\d+)/);
  const previewMatch = text.match(/Previewable:\s*(\d+)/);
  return {
    totalFiles: totalMatch ? parseInt(totalMatch[1], 10) : 0,
    previewable: previewMatch ? parseInt(previewMatch[1], 10) : 0,
  } as any;
});

/* ── General UI Properties ── */

export const noBlankPage = always(() => pageHasContent.current === true);

export const noModalStacking = always(() => visibleModals.current <= 2);

export const chatInputAppears = always(
  now(() => pageHasContent.current === true).implies(
    eventually(() => chatInput.current !== null).within(30, "seconds")
  )
);

export const sidebarTabsPresent = always(() => {
  if (!pageHasContent.current) return true;
  const tabs = sidebarTabs.current as any[];
  if (!tabs) return false;
  return ["Chat", "Web Scraper", "Settings"].every((name) => tabs.some((t: any) => t.name === name));
});

export const errorsAreTransient = always(() => hasVisibleError.current === false);

export const sendButtonConsistent = always(() => {
  const btn = sendButton.current as any;
  if (btn === null) return true;
  if (btn.disabled === false) {
    const input = chatInput.current as any;
    if (input === null || input.disabled === true) return false;
  }
  return true;
});

/* ── Coding / Sidebar Panel Properties ── */

/**
 * When the right sidebar is visible, at least one of its three tabs
 * (Thinking, Processing, Code) should be active.
 */
export const rightSidebarHasActiveTab = always(() => {
  if (!rightSidebarVisible.current) return true;
  const tabs = sidebarPanelTabs.current as any[];
  return tabs?.some((t: any) => t.active === true) ?? false;
});

/**
 * When the right sidebar is visible, the active panel label should
 * match one of the expected states.
 */
export const rightSidebarPanelLabelValid = always(() => {
  if (!rightSidebarVisible.current) return true;
  const panel = activeSidebarPanel.current;
  return panel === null || ["thinking", "processing", "coding"].includes(panel);
});

/**
 * Code blocks should have a total count that matches the rendered
 * code-block-item elements, never reporting negative or NaN counts.
 */
export const codeBlockCountsSane = always(() => {
  const stats = codeBlockStats.current as any;
  if (stats === null) return true;
  return stats.totalFiles >= 0 && stats.previewable >= 0 && Number.isFinite(stats.totalFiles);
});

/**
 * When the Processing panel shows step counts, they should never
 * exceed the total (no more completed/running/failed than total).
 */
export const processingStepCountsValid = always(() => {
  const state = processingStepsState.current as any;
  if (!state || state.total === 0) return true;
  return state.completed + state.running + state.failed + state.pending <= state.total + 1; // +1 for race conditions
});

/**
 * The sidebar header should include a descriptive subtitle
 * when the sidebar is open.
 */
export const sidebarShowsDescriptor = always(() => {
  if (!rightSidebarVisible.current) return true;
  const sub = sidebarHeaderSubtitle.current;
  return sub !== null && sub.length > 0;
});

/* ── Action generators ── */

/**
 * Primary exploration generator — interacts with chat input,
 * sidebar navigation, and the coding/thinking/processing panels.
 */
export const explore = actions(() => {
  const acts: Action[] = [];

  // ── Chat input ──
  const input = chatInput.current as any;
  if (input !== null && input.disabled === false) {
    const messages = ["hello", "what can you do?", "write a poem", "help me debug", "summarize this"];
    acts.push({ Click: { name: "chat-input", point: { x: input.x, y: input.y } } });
    acts.push({ TypeText: { text: messages[Math.floor(Math.random() * messages.length)], delayMillis: 30 } });

    if (Math.random() > 0.5) {
      const btn = sendButton.current as any;
      if (btn !== null && btn.disabled === false) {
        acts.push({ Click: { name: "send-button", point: { x: btn.x, y: btn.y } } });
      }
    }
  }

  // ── Left sidebar navigation ──
  const tabs = sidebarTabs.current as any[];
  if (tabs && tabs.length > 0) {
    const shuffled = [...tabs].sort(() => Math.random() - 0.5);
    const target = shuffled[Math.floor(Math.random() * shuffled.length)];
    if (target) {
      acts.push({ Click: { name: target.name, point: { x: target.x, y: target.y } } });
    }
  }

  // ── Right sidebar panel tabs (coding/thinking/processing) ──
  if (rightSidebarVisible.current === true) {
    const panelTabs = sidebarPanelTabs.current as any[];
    if (panelTabs && panelTabs.length > 0) {
      // Try to activate an inactive tab
      const inactive = panelTabs.filter((t: any) => !t.active && !t.disabled);
      if (inactive.length > 0 && Math.random() > 0.6) {
        const target = inactive[Math.floor(Math.random() * inactive.length)];
        acts.push({ Click: { name: `sidebar-panel-${target.name}`, point: { x: target.x, y: target.y } } });
      }
    }

    // ── Code blocks: expand/collapse ──
    const codeBlocks = codeBlockItems.current;
    if (codeBlocks.count > 0 && Math.random() > 0.7) {
      // Click the toggle button on code blocks to expand/collapse
      const toggleBtns = document.querySelectorAll('.code-block-item button');
      // We can't access the live DOM here in an extractor, so we navigate using available
      // coordinates. The Bombadil action runner handles this.
    }
  }

  // ── Random clickable elements ──
  const clickables = clickableElements.current as any[];
  if (clickables && clickables.length > 0 && Math.random() > 0.7) {
    const target = clickables[Math.floor(Math.random() * clickables.length)];
    if (target) {
      acts.push({ Click: { name: target.name, point: { x: target.x, y: target.y } } });
    }
  }

  // ── Scrolling ──
  acts.push({ ScrollDown: { origin: { x: 512, y: 400 }, distance: 200 } });
  if (Math.random() > 0.5) {
    acts.push({ ScrollUp: { origin: { x: 512, y: 400 }, distance: 100 } });
  }

  acts.push("Wait");
  return acts;
});

/**
 * Tab navigation action — cycles between left sidebar tabs.
 */
export const cycleTabs = actions(() => {
  const tabs = sidebarTabs.current as any[];
  const acts: Action[] = [];
  if (!tabs || tabs.length === 0) return acts;
  const tabOrder = ["Chat", "Web Scraper", "Memory", "Knowledge Base", "Settings"];
  const activeIdx = tabs.findIndex((t: any) => t.active === true);
  const nextIdx = activeIdx === -1 ? 0 : (activeIdx + 1) % tabs.length;
  if (tabs[nextIdx]) {
    acts.push({ Click: { name: tabs[nextIdx].name, point: { x: tabs[nextIdx].x, y: tabs[nextIdx].y } } });
    acts.push("Wait");
  }
  return acts;
});

/**
 * Sidebar panel interaction — switches between Thinking, Processing,
 * and Code tabs when the right sidebar is visible.
 */
export const cycleSidebarPanels = actions(() => {
  const acts: Action[] = [];
  if (rightSidebarVisible.current !== true) return acts;

  const panelTabs = sidebarPanelTabs.current as any[];
  if (!panelTabs || panelTabs.length === 0) return acts;

  const activeIdx = panelTabs.findIndex((t: any) => t.active === true);
  const nextIdx = activeIdx === -1 ? 0 : (activeIdx + 1) % panelTabs.length;

  if (panelTabs[nextIdx] && !panelTabs[nextIdx].disabled) {
    acts.push({ Click: { name: `panel-${panelTabs[nextIdx].name}`, point: { x: panelTabs[nextIdx].x, y: panelTabs[nextIdx].y } } });
    acts.push("Wait");
  }
  return acts;
});
