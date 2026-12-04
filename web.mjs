/**
 * Sidebar Organizer 0.5: keep Workspace Sessions out of Recents.
 *
 * The only job is the Recents filter. Projects, native sections, the composer,
 * New Session, and every other surface stay exactly as the Host renders them.
 * Workspace membership comes from the Host's own `workspace/follow` stream.
 */
import { createDirectory, projectOnlyRooms, updateDirectory } from "./state.mjs";

const RECENT = '[data-row-key^="recent:"]';
const RECENT_GROUP = '[data-row-key^="recent-group:"]';
const GROUPS_CHANGED = "codexhost/groups/changed";

export function activate(api) {
  if (api.signal.aborted) return;
  const directory = createDirectory();
  const marked = new Set();
  const markedBranches = new Set();
  const markedGroups = new Set();
  const markedGroupBranches = new Set();
  let groupRooms = [];
  let groupsLoading = false;
  let groupsDirty = false;
  let groupsTimer;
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

  const observer = new MutationObserver((records) => {
    const relevant = records.some((record) => record.type === "attributes" ||
      [...record.addedNodes, ...record.removedNodes].some((node) =>
        node instanceof Element &&
        (node.matches("[data-row-key]") || node.querySelector("[data-row-key]"))));
    if (relevant) queueRender();
  });

  // Management-style RPC: its schema parses `args` directly (no requestOf wrapper).
  async function call(method, args) {
    const response = await fetch(new URL(`api/${method}`, document.baseURI), {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "client-request",
        rpcId: `sidebar-organizer-${crypto.randomUUID()}`,
        method,
        payload: { args },
      }),
      signal: AbortSignal.any([api.signal, AbortSignal.timeout(15000)]),
    });
    if (!response.ok) throw new Error(`请求失败（HTTP ${response.status}）`);
    const envelope = await response.json();
    if (envelope?.result?.ok !== true)
      throw new Error(envelope?.result?.error?.message ?? "请求未完成");
    return envelope.result.value;
  }

  /** One-shot read of room summaries; never messages. Batched, single flight. */
  async function refreshGroups() {
    if (stopped) return;
    if (groupsLoading) {
      groupsDirty = true;
      return;
    }
    groupsLoading = true;
    groupsDirty = false;
    try {
      const value = await call("codexhost/groups/list", {});
      if (stopped) return;
      groupRooms = Array.isArray(value?.rooms) ? value.rooms : [];
      queueRender();
    } catch {
      // An older Host without group support keeps the normal project dedupe.
    } finally {
      groupsLoading = false;
      if (groupsDirty && !stopped) {
        groupsDirty = false;
        scheduleGroups();
      }
    }
  }

  function scheduleGroups() {
    if (stopped) return;
    clearTimeout(groupsTimer);
    groupsTimer = setTimeout(() => {
      groupsTimer = undefined;
      void refreshGroups();
    }, 120);
  }

  function render() {
    const next = document.querySelector('[data-slot="sidebar"]');
    if (next !== sidebar) {
      observer.disconnect();
      sidebar = next;
      if (sidebar) {
        observer.observe(sidebar, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["data-row-key"],
        });
      }
    }
    const hidden = new Set();
    const hiddenBranches = new Set();
    const hiddenGroups = new Set();
    const hiddenGroupBranches = new Set();
    if (sidebar && directory.ready) {
      const hiddenIds = new Set();
      for (const row of sidebar.querySelectorAll(RECENT)) {
        const id = row.dataset.rowKey.slice("recent:".length);
        const parent = row.dataset.threadParent;
        // A Workspace Session and its shown descendants both leave Recents.
        if (directory.assigned.has(id) || (parent !== undefined && hiddenIds.has(parent))) {
          hidden.add(row);
          hiddenIds.add(id);
          // Hide the row's own branch frame, not an ancestor: a hidden child must not
          // take a still-visible parent's tree with it. Without its own frame, the
          // row stays hidden on its own.
          const branch = row.closest("[data-thread-branch]");
          if (branch && branch.dataset.threadBranch === id) hiddenBranches.add(branch);
        }
      }
      // A recent group title whose members are all project Sessions duplicates them.
      const projectRooms = projectOnlyRooms(groupRooms, directory.assigned);
      if (projectRooms.size > 0) {
        for (const row of sidebar.querySelectorAll(RECENT_GROUP)) {
          const roomId = row.dataset.rowKey.slice("recent-group:".length);
          if (!projectRooms.has(roomId)) continue;
          hiddenGroups.add(row);
          const branch = row.closest("[data-thread-branch]");
          if (branch && branch.dataset.threadBranch === roomId) hiddenGroupBranches.add(branch);
        }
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
      current.send(JSON.stringify({
        type: "open",
        streamId: "sidebar-organizer-events",
        endpoint: "$events",
        payload: { args: {} },
      }));
      void refreshGroups();
    });
    current.addEventListener("message", (event) => {
      if (stopped || current !== socket) return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.streamId === "sidebar-organizer-events") {
        // Only the official group-change notification is consumed.
        if (message.type !== "item") return;
        const frame = message.value;
        if (frame?.type === "emit" && frame.event === GROUPS_CHANGED) scheduleGroups();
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
    clearTimeout(groupsTimer);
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
    api.signal.removeEventListener("abort", dispose);
  }
  api.signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
