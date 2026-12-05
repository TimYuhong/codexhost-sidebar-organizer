/** Workspace membership from the Host's `workspace/follow` directory stream. */

function records(items, key, members) {
  if (!Array.isArray(items) || items.some(item =>
    !item || typeof item[key] !== "string" || !Array.isArray(item[members]) ||
    item[members].some(id => typeof id !== "string"))) {
    throw new Error("目录数据格式不兼容");
  }
  return new Map(items.map(item => [item[key], item]));
}

export function createDirectory() {
  return { workspaces: new Map(), assigned: new Set(), ready: false };
}

/**
 * Apply one directory frame. Thread-section frames are deliberately ignored:
 * custom-section membership is not Workspace membership and must not dedupe Recents.
 */
export function updateDirectory(state, frame) {
  switch (frame?.type) {
    case "baseline":
      state.workspaces = records(frame.value?.items, "workspaceId", "sessionIds");
      state.ready = true;
      break;
    case "upsert":
      for (const [id, workspace] of records([frame.workspace], "workspaceId", "sessionIds")) {
        state.workspaces.set(id, workspace);
      }
      break;
    case "remove":
      if (typeof frame.workspaceId !== "string") throw new Error("目录数据格式不兼容");
      state.workspaces.delete(frame.workspaceId);
      break;
    default:
      return false;
  }
  state.assigned = new Set(
    [...state.workspaces.values()].flatMap((workspace) => workspace.sessionIds),
  );
  return true;
}

/**
 * Room ids whose every non-removed member already belongs to a Workspace.
 * Those recent group titles duplicate project conversations; mixed rooms, rooms
 * with unassigned members, and empty rooms keep the author's display.
 */
export function projectOnlyRooms(rooms, assigned) {
  const hidden = new Set();
  for (const room of Array.isArray(rooms) ? rooms : []) {
    if (!room || typeof room.roomId !== "string") continue;
    const members = (Array.isArray(room.members) ? room.members : [])
      .filter((member) => member && member.status !== "removed" && typeof member.threadId === "string")
      .map((member) => member.threadId);
    if (members.length > 0 && members.every((threadId) => assigned.has(threadId)))
      hidden.add(room.roomId);
  }
  return hidden;
}

/**
 * Recents ids that duplicate a Workspace Session, plus displayed descendants of a
 * hidden parent. Entries are built by this plugin from the sidebar's own recent
 * rows; native rows and sidebar-thread-tree mirrors share one id space.
 */
export function hiddenRecentIds(entries, assigned) {
  // Project membership is hidden even when its row is not currently rendered, so a
  // handoff mirror of that Thread is still deduplicated.
  const hidden = new Set(assigned);
  for (const { id, parent } of entries) {
    if (hidden.has(id) || (parent !== undefined && hidden.has(parent))) hidden.add(id);
  }
  return hidden;
}

/** The real Thread/Session id of a recent row or a handoff row key, if any. */
export function recentRowId(key) {
  const match = /^(?:recent|handoff):(.+)$/u.exec(typeof key === "string" ? key : "");
  return match?.[1];
}

