import assert from "node:assert/strict";
import { test } from "node:test";
import { createDirectory, projectOnlyRooms, updateDirectory } from "../state.mjs";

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
