/**
 * Sidebar Organizer 0.5: keep Workspace Sessions out of Recents.
 *
 * The only job is the Recents filter. Projects, native sections, the composer,
 * New Session, and every other surface stay exactly as the Host renders them.
 * Workspace membership comes from the Host's own `workspace/follow` stream.
 */
import { createDirectory, hiddenRecentIds, recentRowId, updateDirectory } from "./state.mjs";

const RECENT = '[data-row-key^="recent:"]';
const MIRROR_RECENT = '[data-cxh-row-key^="recent:"]';
const RECENT_ROWS = `${RECENT}, ${MIRROR_RECENT}`;
const HANDOFF_UNIT = ".cxh-handoff-unit";
const MIRROR_KEY_ATTR = "data-cxh-row-key";
const RECENT_GROUP =
  '[data-row-key^="recent-group:"], [data-cxh-row-key^="recent-group:"]';
const GROUP_ENTRY = '[data-row-key^="group:"], [data-row-key^="pinned-group:"]';
const GROUP_SECTION = "[data-sidebar-group-chats]";

export function activate(api) {
  if (api.signal.aborted) return;
  const directory = createDirectory();
  const marked = new Set();
  const markedBranches = new Set();
  const markedGroups = new Set();
  const markedGroupBranches = new Set();
  const markedLabels = new Set();
  let sidebar;
  let socket;
  let retryTimer;
  let retries = 0;
  let queued = false;
  let stopped = false;

  function queueRender() {
    if (queued || stopped) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!stopped) render();
    });
  }

  const RELEVANT =
    '[data-row-key], [data-cxh-row-key], [data-thread-branch], [data-sidebar-group-chats], [data-slot="sidebar"]';

  const observer = new MutationObserver((records) => {
    const relevant = records.some((record) => record.type === "attributes" ||
      [...record.addedNodes, ...record.removedNodes].some((node) =>
        node instanceof Element && (node.matches(RELEVANT) || node.querySelector(RELEVANT))));
    if (relevant) queueRender();
  });

  /**
   * Bind the observer to the sidebar that currently exists. While it is absent
   * (late load) watch the document for its appearance; once mounted, watch its
   * content plus the direct children of its ancestors, so a replaced ancestor or
   * removed sidebar rebinds without observing the rest of the document.
   */
  function watchSidebar(next) {
    if (next === sidebar && (next ? next.isConnected : sidebar === null)) return;
    observer.disconnect();
    sidebar = next;
    if (next) {
      observer.observe(next, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-row-key", "data-cxh-row-key"],
      });
      for (let node = next.parentElement; node; node = node.parentElement)
        observer.observe(node, { childList: true });
    } else {
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
  }

  function render() {
    watchSidebar(document.querySelector('[data-slot="sidebar"]'));
    const hidden = new Set();
    const hiddenBranches = new Set();
    const hiddenGroups = new Set();
    const hiddenGroupBranches = new Set();
    const hiddenLabels = new Set();
    if (sidebar && directory.ready) {
      // Native rows and sidebar-thread-tree handoff mirrors (whose row key is
      // data-cxh-row-key and whose extension markers are stripped) share the same
      // recent id, so the decision is made once per id.
      const candidates = [];
      for (const row of sidebar.querySelectorAll(RECENT_ROWS)) {
        const key = row.dataset.rowKey ?? row.dataset.cxhRowKey;
        if (typeof key !== "string" || !key.startsWith("recent:")) continue;
        candidates.push({ row, id: key.slice("recent:".length), parent: row.dataset.threadParent });
      }
      const hiddenIds = hiddenRecentIds(candidates, directory.assigned);
      const recentHosts = new Set();
      for (const { row, id } of candidates) {
        recentHosts.add(row.closest("[data-thread-branch]") ?? row);
        if (hiddenIds.has(id)) hidden.add(row);
      }
      // Handoff units are inspected only inside a recent row's own subtree: a unit's
      // identity is the row key it mirrors (recent:/handoff:), never the template
      // branch id copied around it, and project-area handoff mirrors are untouched.
      const hiddenUnits = new Set();
      for (const host of recentHosts) {
        for (const unit of host.querySelectorAll(HANDOFF_UNIT)) {
          const row = unit.querySelector(`[${MIRROR_KEY_ATTR}]`);
          if (!row) continue;
          const key = row.getAttribute(MIRROR_KEY_ATTR);
          const id = recentRowId(key);
          if (id !== undefined && hiddenIds.has(id)) hiddenUnits.add(unit);
          // A synthetic handoff row is cloned from an unrelated template row; the
          // template's group/role prefix is not this Thread's label. Hide only those
          // inherited bits through markers so dispose restores them.
          if (typeof key === "string" && key.startsWith("handoff:")) {
            for (const badge of row.querySelectorAll("[data-group-prefix], [data-role-badge]"))
              hiddenLabels.add(badge);
            const slot = row.querySelector('[data-slot="sidebar.session.row.titlePrefix"]');
            if (slot) for (const child of slot.children) hiddenLabels.add(child);
          }
        }
      }
      // Hide a row's own branch only when no handoff sibling would survive inside it;
      // otherwise the frame that carries the visible handoff must stay.
      for (const { row, id } of candidates) {
        if (!hiddenIds.has(id)) continue;
        const branch = row.closest("[data-thread-branch]");
        if (!branch || branch.dataset.threadBranch !== id) continue;
        let carriesVisibleHandoff = false;
        for (const unit of branch.querySelectorAll(HANDOFF_UNIT))
          if (!hiddenUnits.has(unit)) {
            carriesVisibleHandoff = true;
            break;
          }
        if (!carriesVisibleHandoff) hiddenBranches.add(branch);
      }
      for (const unit of hiddenUnits) hiddenBranches.add(unit);
    }
    if (sidebar) {
      // A group entry already exists in the sidebar: the Group chats section owns it,
      // and only when that section is gone may a standalone/pinned entry justify
      // hiding the recent duplicate. Workspace data is irrelevant here.
      const sectionPresent = sidebar.querySelector(GROUP_SECTION) !== null;
      const standaloneRooms = new Set();
      for (const row of sidebar.querySelectorAll(GROUP_ENTRY)) {
        const key = row.dataset.rowKey;
        standaloneRooms.add(
          key.startsWith("pinned-group:")
            ? key.slice("pinned-group:".length)
            : key.slice("group:".length),
        );
      }
      for (const row of sidebar.querySelectorAll(RECENT_GROUP)) {
        const key = row.dataset.rowKey ?? row.dataset.cxhRowKey;
        const roomId = key.slice("recent-group:".length);
        if (!sectionPresent && !standaloneRooms.has(roomId)) continue;
        hiddenGroups.add(row);
        const branch = row.closest("[data-thread-branch]");
        if (branch && branch.dataset.threadBranch === roomId) hiddenGroupBranches.add(branch);
      }
    }
    for (const row of marked) {
      if (!hidden.has(row)) {
        api.dom.unmark(row, "filtered");
        marked.delete(row);
      }
    }
    for (const branch of markedBranches) {
      if (!hiddenBranches.has(branch)) {
        api.dom.unmark(branch, "filtered");
        markedBranches.delete(branch);
      }
    }
    for (const label of markedLabels) {
      if (!hiddenLabels.has(label)) {
        api.dom.unmark(label, "filtered");
        markedLabels.delete(label);
      }
    }
    for (const label of hiddenLabels) {
      if (!markedLabels.has(label)) {
        api.dom.mark(label, "filtered");
        markedLabels.add(label);
      }
    }
    for (const row of hidden) {
      if (!marked.has(row)) {
        api.dom.mark(row, "filtered");
        marked.add(row);
      }
    }
    for (const branch of hiddenBranches) {
      if (!markedBranches.has(branch)) {
        api.dom.mark(branch, "filtered");
        markedBranches.add(branch);
      }
    }
    for (const row of markedGroups) {
      if (!hiddenGroups.has(row)) {
        api.dom.unmark(row, "filtered");
        markedGroups.delete(row);
      }
    }
    for (const branch of markedGroupBranches) {
      if (!hiddenGroupBranches.has(branch)) {
        api.dom.unmark(branch, "filtered");
        markedGroupBranches.delete(branch);
      }
    }
    for (const row of hiddenGroups) {
      if (!markedGroups.has(row)) {
        api.dom.mark(row, "filtered");
        markedGroups.add(row);
      }
    }
    for (const branch of hiddenGroupBranches) {
      if (!markedGroupBranches.has(branch)) {
        api.dom.mark(branch, "filtered");
        markedGroupBranches.add(branch);
      }
    }
  }

  function connect() {
    if (stopped || socket) return;
    clearTimeout(retryTimer);
    const url = new URL("api/remote.mux", document.baseURI);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const current = new WebSocket(url);
    socket = current;
    current.addEventListener("open", () => {
      if (stopped) return;
      current.send(JSON.stringify({
        type: "open",
        streamId: "sidebar-organizer",
        endpoint: "workspace/follow",
        payload: { args: {} },
      }));
    });
    current.addEventListener("message", (event) => {
      if (stopped || current !== socket) return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.streamId !== "sidebar-organizer") return;
      if (message.type !== "item") return;
      try {
        if (updateDirectory(directory, message.value)) {
          retries = 0;
          queueRender();
        }
      } catch {
        // An incompatible frame keeps the last known membership.
      }
    });
    current.addEventListener("close", () => {
      if (current !== socket) return;
      socket = undefined;
      directory.ready = false;
      queueRender();
      if (!stopped && !document.hidden && retries < 3) {
        retryTimer = setTimeout(connect, [1000, 2000, 5000][retries++]);
      }
    });
  }

  function resume() {
    if (document.hidden) return;
    queueRender();
    if (!socket) {
      retries = 0;
      connect();
    }
  }

  document.addEventListener("visibilitychange", resume);
  window.addEventListener("online", resume);
  window.addEventListener("resize", queueRender);
  connect();
  render();

  function dispose() {
    if (stopped) return;
    stopped = true;
    clearTimeout(retryTimer);
    socket?.close();
    socket = undefined;
    observer.disconnect();
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("online", resume);
    window.removeEventListener("resize", queueRender);
    for (const row of marked) api.dom.unmark(row, "filtered");
    marked.clear();
    for (const branch of markedBranches) api.dom.unmark(branch, "filtered");
    markedBranches.clear();
    for (const row of markedGroups) api.dom.unmark(row, "filtered");
    markedGroups.clear();
    for (const branch of markedGroupBranches) api.dom.unmark(branch, "filtered");
    markedGroupBranches.clear();
    for (const label of markedLabels) api.dom.unmark(label, "filtered");
    markedLabels.clear();
    api.signal.removeEventListener("abort", dispose);
  }
  api.signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
