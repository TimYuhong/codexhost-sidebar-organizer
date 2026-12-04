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
