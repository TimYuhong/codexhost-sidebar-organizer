import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createDirectory,
  hiddenRecentIds,
  projectOnlyRooms,
  recentRowId,
  updateDirectory,
} from "../state.mjs";

const baseline = (items, extra = {}) => ({ type: "baseline", value: { items, ...extra } });

test("project membership filters Recents whether the project is collapsed or expanded", () => {
  const directory = createDirectory();
  updateDirectory(directory, baseline([
    { workspaceId: "a", sessionIds: ["root", "child"] },
    { workspaceId: "b", sessionIds: [] },
  ]));
  assert.deepEqual([...directory.assigned], ["root", "child"]);
  updateDirectory(directory, { type: "upsert", workspace: { workspaceId: "a", sessionIds: ["root"] } });
  assert.equal(directory.assigned.has("child"), false, "moved out of the project restores the row");
  updateDirectory(directory, { type: "remove", workspaceId: "a" });
  assert.deepEqual([...directory.assigned], []);
});

test("custom Thread sections never enter the Workspace dedupe set", () => {
  const directory = createDirectory();
  updateDirectory(directory, baseline(
    [{ workspaceId: "a", sessionIds: ["root"] }],
    { threadSections: [{ id: "sec", name: "chat", threadIds: ["section-only"] }] },
  ));
  assert.deepEqual([...directory.assigned], ["root"]);
  assert.equal(updateDirectory(directory, { type: "threadSections", threadSections: [
    { id: "sec", name: "chat", threadIds: ["section-only"] },
  ] }), false);
  assert.equal(directory.assigned.has("section-only"), false);
});

test("rejects incompatible directory payloads instead of hiding list rows", () => {
  assert.throws(() => updateDirectory(createDirectory(), baseline([{ workspaceId: "x", sessionIds: "invalid" }])));
  assert.throws(() => updateDirectory(createDirectory(), { type: "remove" }));
});

test("recent group titles hide only when every active member is a project Session", () => {
  const assigned = new Set(["m1", "m2", "other"]);
  const rooms = [
    { roomId: "all-project", members: [{ threadId: "m1", status: "active" }, { threadId: "m2", status: "idle" }] },
    { roomId: "mixed", members: [{ threadId: "m1", status: "active" }, { threadId: "solo", status: "active" }] },
    { roomId: "empty", members: [] },
    { roomId: "removed-only", members: [{ threadId: "m1", status: "removed" }] },
    { roomId: "removed-and-project", members: [{ threadId: "m1", status: "active" }, { threadId: "m2", status: "removed" }] },
    { roomId: "solo", members: [{ threadId: "solo", status: "active" }] },
  ];
  assert.deepEqual([...projectOnlyRooms(rooms, assigned)].sort(), ["all-project", "removed-and-project"]);

  // A member leaving the project restores the title; a mixed room never hides it.
  const afterMoveOut = new Set(["m2", "other"]);
  assert.deepEqual([...projectOnlyRooms(rooms, afterMoveOut)], []);
  assert.equal(projectOnlyRooms([{ roomId: "all-project", members: [{ threadId: "m1", status: "active" }] }], new Set()).size, 0);
});

test("mirror and synthetic handoff rows use their own row key, not the template branch id", () => {
  const assigned = new Set(["project-root", "project-child", "assigned-but-off-list"]);
  // Each project id appears twice: the native row and its sidebar-thread-tree mirror
  // (same recent id, extension markers stripped). A project child under a visible
  // parent hides only itself. The off-list project id is hidden even without a row.
  const entries = [
    { id: "project-root" },
    { id: "project-root" },
    { id: "visible-parent" },
    { id: "project-child", parent: "visible-parent" },
    { id: "visible-leaf" },
    { id: "visible-leaf" },
  ];
  const hidden = hiddenRecentIds(entries, assigned);
  assert.deepEqual(
    [...hidden].sort(),
    ["assigned-but-off-list", "project-child", "project-root"],
  );

  // Row keys carry the real identity for both mirrors and drawn handoff nodes.
  assert.equal(recentRowId("recent:project-root"), "project-root");
  assert.equal(recentRowId("handoff:project-root"), "project-root");
  assert.equal(recentRowId("session:project-root"), undefined);
  assert.equal(recentRowId("recent-group:51e35eae"), undefined, "group titles are not handoff units");
  assert.equal(hidden.has(recentRowId("handoff:project-root")), true);
  assert.equal(hidden.has(recentRowId("handoff:assigned-but-off-list")), true);
  assert.equal(hidden.has(recentRowId("handoff:visible-leaf")), false);
  // The template branch id is never consulted: a non-project drawn row stays visible
  // even when its template branch belongs to a project Thread.
  assert.equal(hidden.has("project-template-branch-id"), false);
});
