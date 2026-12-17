import { describe, expect, it } from "vitest";
import { VersionLog, TRUNK, type Delta } from "../engine/version/versionLog";
import { DraftTransport, type Incoming } from "./draftTransport";
import type { DraftClientMsg, DraftLogEntry } from "./draftWire";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";

/**
 * §18.5's transport, client side.
 *
 * ⚠⚠ **The offline case is FIRST in this file on purpose.** It is the case that
 * proves the design — "deltas queue; the merge runs on reconnect" — and the way it
 * gets lost is by being written last, as a recovery path beside the happy one. There
 * is no queue class and no replay branch in `draftTransport.ts`: `unshared` answers
 * "what has this drawing not told anyone", so a drafter back from a tunnel and one
 * who blinked take the same line.
 *
 * ⚠ **No socket anywhere below.** `send` is injected, so every reconciliation rule is
 * tested as data in and data out — which is what let the offline case be written
 * before the wiring existed rather than after it.
 */

const step = (id: string, y = 0, label = "Line"): Delta => ({
  label,
  time: 0,
  author: "",
  before: [],
  after: [makeLine(id, pt(0, y), pt(10, y), "0")],
});

/** A step that MOVES an entity, so two of them can genuinely disagree. */
const move = (id: string, y: number): Delta => ({
  label: "Move",
  time: 0,
  author: "",
  before: [makeLine(id, pt(0, 0), pt(10, 0), "0")],
  after: [makeLine(id, pt(0, y), pt(10, y), "0")],
});

function rig() {
  const versions = new VersionLog();
  const sent: DraftClientMsg[] = [];
  const incoming: Incoming[] = [];
  const notices: string[] = [];
  const refusals: { reason: string; branch?: string }[] = [];
  let identity: { tag: string } | null = null;
  const t = new DraftTransport(versions, {
    onIncoming: (i) => {
      incoming.push(i);
      return true;
    },
    onIdentity: (tag) => (identity = { tag }),
    onRefused: (reason, branch) => refusals.push({ reason, branch }),
    onNotice: (n) => notices.push(n),
  });
  return {
    versions,
    t,
    sent,
    incoming,
    notices,
    refusals,
    id: () => identity,
    /** Connect, and let the server answer the catch-up pull for every branch. */
    go: (clientId = "me") => {
      t.connect(clientId, (m) => sent.push(m));
      for (const b of versions.branches()) {
        t.receive({ t: "draftLog", branch: b.name, entries: [], head: 0 });
      }
    },
    /** Connect and leave the catch-up outstanding — for the ordering tests. */
    goRaw: (clientId = "me") => t.connect(clientId, (m) => sent.push(m)),
    catchUp: (branch = TRUNK) =>
      t.receive({ t: "draftLog", branch, entries: [], head: 0 }),
    pushes: () => sent.filter((m) => m.t === "draftPush") as Extract<
      DraftClientMsg,
      { t: "draftPush" }
    >[],
  };
}

/** A server frame carrying somebody else's work. */
const logFrame = (branch: string, from: string, deltas: Delta[], startSeq = 1) => ({
  t: "draftLog",
  branch,
  head: startSeq + deltas.length - 1,
  entries: deltas.map(
    (delta, i): DraftLogEntry => ({ seq: startSeq + i, branch, delta, clientId: from }),
  ),
});

describe("⚠⚠ offline — the case the design exists for", () => {
  it("work drawn with no connection is pushed whole on connect", () => {
    const { versions, sent, go, pushes } = rig();
    // Nothing is connected. A drafter draws anyway, which is the ordinary case on a
    // train and must not be a special one in the code.
    versions.append(step("e1"));
    versions.append(step("e2", 5));
    versions.append(step("e3", 9));
    expect(sent, "nothing was sent, and nothing threw trying").toEqual([]);

    go();
    const push = pushes();
    expect(push).toHaveLength(1);
    expect(push[0].deltas.map((d) => d.after[0].id)).toEqual(["e1", "e2", "e3"]);
  });

  it("⚠ and work drawn BEFORE the transport existed is pushed too", () => {
    // The half a "draw, then connect" test misses. A transport that only knew about
    // deltas it had watched arrive would silently skip everything in a drawing that
    // was opened from a file — which is most of them.
    const versions = new VersionLog();
    versions.append(step("old1"));
    versions.append(step("old2", 5));

    const sent: DraftClientMsg[] = [];
    const t = new DraftTransport(versions, { onIncoming: () => {} });
    t.connect("me", (m) => sent.push(m));
    t.receive({ t: "draftLog", branch: TRUNK, entries: [], head: 0 });

    const push = sent.find((m) => m.t === "draftPush") as Extract<
      DraftClientMsg,
      { t: "draftPush" }
    >;
    expect(push.deltas.map((d) => d.after[0].id)).toEqual(["old1", "old2"]);
  });

  it("a disconnection loses nothing, and reconnecting sends only what is new", () => {
    const { versions, t, go, pushes } = rig();
    versions.append(step("e1"));
    go();
    expect(pushes()).toHaveLength(1);

    t.disconnect();
    versions.append(step("e2", 5));
    versions.append(step("e3", 9));
    expect(pushes(), "nothing left while the socket was down").toHaveLength(1);

    go();
    // ⚠ The second push carries e2 and e3 and NOT e1. A transport that re-sent
    // everything would work — the server dedups nothing, it appends — and would
    // therefore double every edit made before a reconnection.
    expect(pushes()).toHaveLength(2);
    expect(pushes()[1].deltas.map((d) => d.after[0].id)).toEqual(["e2", "e3"]);
  });

  it("⚠ reconnecting with nothing new sends no push at all", () => {
    // The vacuity guard for the test above: an empty push would still "carry only
    // what is new" and would still be wrong. `draftPush` requires a non-empty array
    // server-side, so an empty one is a `bad_message`, not a no-op.
    const { versions, t, go, pushes } = rig();
    versions.append(step("e1"));
    go();
    t.disconnect();
    go();
    expect(pushes()).toHaveLength(1);
  });

  it("⚠ drawing while CONNECTED pushes straight away, with no flush call", () => {
    // The other half of the subscription, and the one the offline tests cannot see:
    // they all connect after the work. Without `onAppend`, a live drafter's edits sit
    // unshared until something else happened to call `flush` — so §18.5's "live
    // editing" would be a manual sync wearing a live session's clothes.
    const { versions, go, pushes } = rig();
    go();
    expect(pushes()).toHaveLength(0);
    versions.append(step("live"));
    expect(pushes()).toHaveLength(1);
    expect(pushes()[0].deltas.map((d) => d.after[0].id)).toEqual(["live"]);
  });

  it("and stops pushing once disposed", () => {
    const { versions, t, go, pushes } = rig();
    go();
    t.dispose();
    versions.append(step("after-dispose"));
    expect(pushes()).toEqual([]);
  });

  it("pushes each branch's OWN chain, never the prefix it inherits", () => {
    // ⚠ A branch inherits its parent's history rather than copying it. Pushing the
    // effective chain would send the trunk's steps a second time under the branch's
    // name — and the server would append them, because a push cannot conflict and it
    // never looks inside one.
    const { versions, go, pushes } = rig();
    versions.append(step("trunk1"));
    versions.createBranch("wip");
    versions.checkout("wip");
    versions.append(step("wip1", 5));

    go();
    const byBranch = new Map(pushes().map((p) => [p.branch, p.deltas.map((d) => d.after[0].id)]));
    expect(byBranch.get(TRUNK)).toEqual(["trunk1"]);
    expect(byBranch.get("wip")).toEqual(["wip1"]);
  });
});

describe("⚠⚠ catch up BEFORE publishing — the ordering that was wrong", () => {
  it("offline work is still UNSHARED when the catch-up answer arrives, so it merges", () => {
    // **THE BUG THIS ORDERING EXISTS FOR, pinned.** `connect` used to flush and then
    // pull. `unshared` is what tells this client which of its deltas the peer had not
    // seen — so flushing first marked the divergent work shared, `mine` came back
    // empty, and the merge between two people who moved the same wall never ran.
    // Their version applied straight over the offline drafter's, silently.
    const { versions, goRaw, t, incoming } = rig();
    versions.append(move("w1", 5));
    goRaw("me");

    t.receive(logFrame(TRUNK, "them", [move("w1", 9)]));
    expect(incoming).toHaveLength(1);
    expect(incoming[0].merge, "divergence, not a clean apply").not.toBeNull();
    expect(incoming[0].merge!.entities.conflicts).toHaveLength(1);
    expect(incoming[0].merge!.entities.conflicts[0].id).toBe("w1");
  });

  it("nothing is pushed until the catch-up answer lands", () => {
    const { versions, goRaw, catchUp, pushes } = rig();
    versions.append(step("offline"));
    goRaw();
    expect(pushes(), "held").toEqual([]);
    catchUp();
    expect(pushes(), "released").toHaveLength(1);
  });

  it("⚠ and a local edit made mid-catch-up does not jump the queue", () => {
    // The hole a `connect`-only guard would leave: `onAppend` flushes, so the very
    // next edit would publish the divergent work a moment before the pull answer
    // could reconcile against it — the same silent loss, arriving later.
    const { versions, goRaw, catchUp, pushes } = rig();
    versions.append(step("offline"));
    goRaw();
    versions.append(step("during", 5));
    expect(pushes(), "still held").toEqual([]);
    catchUp();
    expect(pushes()).toHaveLength(1);
    expect(pushes()[0].deltas.map((d) => d.after[0].id)).toEqual(["offline", "during"]);
  });

  it("an empty catch-up answer still releases the hold", () => {
    // A branch nobody else has touched answers with no entries. A client that waited
    // for entries before publishing would never publish at all — which is the common
    // case, not an edge one.
    const { versions, goRaw, t, pushes } = rig();
    versions.append(step("mine"));
    goRaw();
    t.receive({ t: "draftLog", branch: TRUNK, entries: [], head: 0 });
    expect(pushes()).toHaveLength(1);
  });

  it("every branch is caught up, not only the one the drafter is standing on", () => {
    // Divergence on a branch nobody is looking at is still divergence, and it would
    // be published unreconciled the moment anything called flush.
    const { versions, goRaw, sent, pushes, catchUp } = rig();
    versions.append(step("t1"));
    versions.createBranch("wip");
    versions.checkout("wip");
    versions.append(step("w1", 5));

    goRaw();
    // ⚠ The TRUNK is pulled at connect and the branch is not, and that ordering is
    // load-bearing rather than incidental: `wip`'s fork point names a position in a
    // trunk the room has not been sent yet, so announcing it — which a pull requires —
    // comes back `bad-fork`. It is pulled the moment the trunk is up; see the
    // cascade's own describe block below.
    expect(sent.filter((m) => m.t === "draftPull").map((m) => m.branch)).toEqual([TRUNK]);
    expect(pushes()).toEqual([]);

    catchUp(TRUNK);
    expect(pushes().map((p) => p.branch)).toEqual([TRUNK]);
    // ⚠ And NOW the branch is caught up, which is the property this test is about.
    expect(sent.filter((m) => m.t === "draftPull").map((m) => m.branch).sort()).toEqual([
      TRUNK,
      "wip",
    ]);
    catchUp("wip");
    expect(pushes().map((p) => p.branch)).toEqual([TRUNK, "wip"]);
  });

  it("a reconnection re-establishes the hold rather than inheriting a stale one", () => {
    const { versions, t, go, goRaw, catchUp, pushes } = rig();
    versions.append(step("a"));
    go();
    t.disconnect();
    versions.append(step("b", 5));
    goRaw();
    expect(pushes(), "held again on the second connection").toHaveLength(1);
    catchUp();
    expect(pushes()).toHaveLength(2);
  });
});

describe("⚠⚠ what has been shared survives a save — the re-push defect", () => {
  /** Connect a transport for a room and let the catch-up answer land. */
  function session(versions: VersionLog, room: string) {
    const sent: DraftClientMsg[] = [];
    const t = new DraftTransport(versions, { onIncoming: () => {} }, room);
    t.connect("me", (m) => sent.push(m));
    for (const b of versions.branches()) {
      t.receive({ t: "draftLog", branch: b.name, entries: [], head: 0 });
    }
    const pushed = () =>
      sent
        .filter((m): m is Extract<DraftClientMsg, { t: "draftPush" }> => m.t === "draftPush")
        .flatMap((m) => m.deltas.map((d) => d.after[0].id));
    return { t, pushed };
  }

  it("a reopened drawing does NOT push its history again", () => {
    // **THE DEFECT, PINNED.** The mark lived only in memory, so a reopened drawing
    // believed it had shared nothing. A push cannot conflict and the server's log is
    // never pruned, so every delta was appended a second time and every peer recorded
    // the duplicates. The DRAWINGS stayed correct — identical entities are skipped on
    // apply — so what corrupted was the history, which is the one thing §18 protects.
    const first = new VersionLog();
    first.append(step("a"));
    first.append(step("b", 5));
    first.append(step("c", 9));
    expect(session(first, "room1").pushed()).toEqual(["a", "b", "c"]);

    // SAVE, then OPEN: a fresh log hydrated from what the file holds.
    const reopened = new VersionLog();
    reopened.hydrate(first.serialize());
    expect(reopened.deltas(), "the history came back").toHaveLength(3);
    expect(session(reopened, "room1").pushed(), "and nothing was sent twice").toEqual([]);
  });

  it("but work drawn since the save IS pushed", () => {
    // The vacuity half. A mark that suppressed everything would also "not re-push",
    // and would silently stop sharing the drawing altogether.
    const first = new VersionLog();
    first.append(step("a"));
    session(first, "room1");

    const reopened = new VersionLog();
    reopened.hydrate(first.serialize());
    reopened.append(step("new-work", 5));
    expect(session(reopened, "room1").pushed()).toEqual(["new-work"]);
  });

  it("⚠⚠ a SECOND room is told everything, because it has been told nothing", () => {
    // The reason the mark is keyed on the room and not merely the branch. A bare
    // per-branch number would claim the second room already had the history; it would
    // receive nothing, and the two rooms would disagree about the drawing forever.
    const versions = new VersionLog();
    versions.append(step("a"));
    versions.append(step("b", 5));
    expect(session(versions, "room1").pushed()).toEqual(["a", "b"]);
    expect(session(versions, "room2").pushed()).toEqual(["a", "b"]);
    // And room1 still knows it has been told.
    expect(session(versions, "room1").pushed()).toEqual([]);
  });

  it("the mark only ever grows", () => {
    // ⚠ Moving it backwards makes the drawing believe pushed work is unshared and
    // push it again — the defect, arriving from the write side.
    const versions = new VersionLog();
    versions.append(step("a"));
    versions.append(step("b", 5));
    versions.markShared(TRUNK, "r");
    versions.markShared(TRUNK, "r");
    expect(versions.unshared(TRUNK, "r")).toEqual([]);
    expect(versions.sharedMarks()).toEqual([{ room: "r", branch: TRUNK, n: 2 }]);
  });

  it("a drawing nobody has shared carries no marks", () => {
    // The ordinary case, and the guard against a mark that suppresses a first push.
    const versions = new VersionLog();
    versions.append(step("a"));
    expect(versions.sharedMarks()).toEqual([]);
    expect(versions.serialize().shared).toEqual([]);
  });

  it("⚠ a peer's delta is shared with the room it CAME from, and no other", () => {
    // `appendShared` marks against one room. A drawing in two rooms has not told the
    // second about a delta merely because the first sent it.
    const versions = new VersionLog();
    versions.appendShared(step("theirs"), TRUNK, "room1");
    expect(versions.unshared(TRUNK, "room1")).toEqual([]);
    expect(versions.unshared(TRUNK, "room2").map((d) => d.after[0].id)).toEqual(["theirs"]);
  });
});

describe("what comes back", () => {
  it("⚠⚠ this client's OWN echo is not treated as a peer's work", () => {
    // A push is echoed to its author — that is how a client learns the `seq` its work
    // landed at. Read as a peer's, it would merge the drawing against itself, and the
    // symptom would be an "everyone changed this" conflict on every edit made while
    // anybody else was connected.
    const { versions, t, go, incoming } = rig();
    versions.append(step("mine"));
    go("me");
    t.receive(logFrame(TRUNK, "me", [step("mine")]));
    expect(incoming).toEqual([]);
  });

  it("⚠⚠ an echo that arrives AFTER the socket drops is still recognised as ours", () => {
    // **Found by running this transport against the real server, and no test using a
    // fake `send` could have caught it.** `disconnect` used to clear `clientId` —
    // reasonable, since it names the connection's identity. But a socket goes on
    // delivering after a transport considers itself offline, so a push made a moment
    // before a drop comes back with nothing left to recognise it by. Every entry then
    // read as a peer's, and the drawing merged against ITSELF.
    const { versions, t, go, incoming } = rig();
    go("me");
    versions.append(step("mine"));
    t.disconnect();

    t.receive(logFrame(TRUNK, "me", [step("mine")]));
    expect(incoming, "our own work, not a peer's").toEqual([]);

    // And a real peer's work still arrives while offline — the merge is local, so
    // being disconnected is no reason to ignore work somebody else did.
    t.receive(logFrame(TRUNK, "them", [step("theirs", 5)], 2));
    expect(incoming).toHaveLength(1);
    expect(incoming[0].theirs.map((d) => d.after[0].id)).toEqual(["theirs"]);
  });

  it("a peer's work arrives, with no merge when this client had shared everything", () => {
    // ⚠ `merge: null` means "no divergence" and is not an empty merge. A drafter who
    // had pushed everything has two states, not three: their peers' deltas apply in
    // order, exactly as if they had drawn them.
    const { versions, t, go, incoming } = rig();
    versions.append(step("mine"));
    go("me");
    t.receive(logFrame(TRUNK, "them", [step("theirs", 5)]));

    expect(incoming).toHaveLength(1);
    expect(incoming[0].theirs.map((d) => d.after[0].id)).toEqual(["theirs"]);
    expect(incoming[0].merge, "nothing to reconcile").toBeNull();
  });

  it("⚠⚠ a peer's work against UNSHARED local work is a MERGE", () => {
    // THE CASE §18.5 IS FOR. This client drew offline; a peer drew too. Reconnecting
    // is not "who wins" — it is §18.3's merge, run here, on the client, because a
    // conflict is resolved by a drafter looking at a drawing.
    const { versions, t, incoming } = rig();
    versions.append(step("mine"));
    // ⚠ Deliberately NOT connected, so `mine` stays unshared while theirs arrives.
    t.receive(logFrame(TRUNK, "them", [step("theirs", 5)]));

    expect(incoming).toHaveLength(1);
    const m = incoming[0].merge;
    expect(m, "divergence, so a merge").not.toBeNull();
    expect(m!.entities.conflicts, "different entities do not conflict").toEqual([]);
    expect(m!.entities.merged.map((e) => e.id).sort()).toEqual(["mine", "theirs"]);
  });

  /**
   * ⚠⚠ **The drafter's own work reaches the room BEFORE the peer's is recorded, and
   * this is silent data loss when it does not.** The shared mark is a prefix count:
   * `applyIncoming` records a peer's delta with `appendShared`, which advances the
   * mark to the chain's whole length — so every unsent delta already in the chain is
   * marked published without ever having been sent.
   *
   * Measured live against the real server before the fix: two drafters each drew
   * three lines offline, the merge succeeded with no conflict, and the one who
   * connected second finished holding all six while `unshared` sat at 0 and the room
   * had only three. **Six lines drawn, three published, no error anywhere.**
   */
  /**
   * ⚠⚠ **`onIncoming` RECORDS, the way the only real caller does.** The first version
   * of these three gates used the file's default rig, whose `onIncoming` just returns
   * `true` — so `appendShared` was never called, the mark was never over-advanced, and
   * **deleting the fix outright left all three green.** A harness that stubs the seam
   * a defect travels through tests the stub; `applyIncoming`'s last act is
   * `appendShared` per peer delta and that is the whole mechanism.
   */
  function recordingRig(applies = true) {
    const versions = new VersionLog();
    const sent: DraftClientMsg[] = [];
    const offered: (Incoming["merge"])[] = [];
    const t = new DraftTransport(versions, {
      onIncoming: (i) => {
        offered.push(i.merge);
        if (!applies) return false;
        for (const d of i.theirs) versions.appendShared(d, i.branch, i.room);
        return true;
      },
    });
    return {
      versions,
      t,
      goRaw: () => t.connect("me", (m) => sent.push(m)),
      pushed: () =>
        sent
          .filter((m): m is Extract<DraftClientMsg, { t: "draftPush" }> => m.t === "draftPush")
          .flatMap((p) => p.deltas.flatMap((d) => d.after.map((e) => e.id))),
      pushes: () => sent.filter((m) => m.t === "draftPush"),
      merges: () => offered,
    };
  }

  it("⚠⚠ pushes the drafter's OWN unsent work before a peer's is recorded", () => {
    const { versions, t, goRaw, pushed } = recordingRig();
    versions.append(step("mine"));
    versions.append(step("mine2", 1));
    // ⚠ `goRaw`, so the branch is still HELD when the answer lands — the catch-up
    // frame is exactly the moment this matters, and `flush` skips a held branch.
    goRaw();
    t.receive(logFrame(TRUNK, "them", [step("theirs", 5)]));

    expect(pushed(), "the drafter's own work never left").toEqual(["mine", "mine2"]);
    expect(versions.unshared(TRUNK, ""), "and nothing is left outstanding").toEqual([]);
  });

  it("⚠ nothing outstanding means no push at all", () => {
    // A frame full of a peer's work, against a drawing that has told the room
    // everything. An empty `draftPush` is a frame the room has to parse for nothing.
    const { t, goRaw, pushes } = recordingRig();
    goRaw();
    t.receive(logFrame(TRUNK, "them", [step("theirs", 5)]));
    expect(pushes()).toEqual([]);
  });

  /**
   * ⚠⚠ **A CONFLICT PUBLISHES NOTHING UNTIL IT IS SETTLED**, and this gate used to
   * assert the opposite — "publishes the drafter's own work exactly once" — which was
   * true, deliberate, and the defect. Publishing an edit nobody has agreed to yet
   * means every peer takes it silently, and it can never be offered as a conflict
   * again: the drafter's side is marked shared, so the next pull computes no merge at
   * all. Measured live — A moved a wall to 5, B to 9, and A ended up on 9 with A's
   * edit gone and no conflict shown to anybody.
   *
   * ⚠ **A gate can be correct, deliberate, and become the thing in the way.** The
   * second one this session; the first was `draftIds` with no range.
   */
  it("⚠⚠ publishes NOTHING while a conflict is unsettled, either side of it", () => {
    const { versions, t, goRaw, pushed } = recordingRig(false);
    versions.append(move("w1", 5));
    goRaw();
    t.receive(logFrame(TRUNK, "them", [move("w1", 9)]));
    expect(pushed(), "an unresolved edit reached the room").toEqual([]);

    // ⚠ And it stays held: a later local edit does not carry it out either, which is
    // the half a single-frame assertion would miss.
    versions.append(step("drawn-later", 3));
    expect(pushed(), "a later edit dragged the unresolved one out with it").toEqual([]);

    // The drafter's own side is still THERE, which is what makes the second offer a
    // real merge rather than a one-sided answer.
    expect(versions.unshared(TRUNK, "").length).toBe(2);
  });

  it("⚠ and the SAME two sides are offered again on the next pull", () => {
    // §18.4's abandon path, as the transport has always claimed it behaves. It did
    // not: the drafter's side was gone by the second offer.
    const { versions, t, goRaw, merges } = recordingRig(false);
    versions.append(move("w1", 5));
    goRaw();
    const frame = logFrame(TRUNK, "them", [move("w1", 9)]);
    t.receive(frame);
    t.receive(frame);
    expect(merges().length).toBe(2);
    expect(merges()[1], "the drafter's own side vanished before the second offer")
      .not.toBeNull();
    expect(merges()[1]!.entities.conflicts.map((c) => c.id)).toEqual(["w1"]);
  });

  it("⚠ and the hold LIFTS once the drafter settles it", () => {
    // `resolved` is told rather than inferred — a resolution is applied outside this
    // transport, minutes later, by somebody pointing at geometry.
    const { versions, t, goRaw, pushed } = recordingRig(false);
    versions.append(move("w1", 5));
    goRaw();
    t.receive(logFrame(TRUNK, "them", [move("w1", 9)]));
    expect(pushed()).toEqual([]);
    t.resolved(TRUNK);
    expect(pushed(), "the resolution was never published").toEqual(["w1"]);
  });

  it("and two sides moving ONE entity conflicts rather than picking", () => {
    // §18.3's rule, over the wire. The server ordered them and resolved neither —
    // which is the whole reason a Draft room is not LWW.
    const { versions, t, incoming } = rig();
    versions.append(move("w1", 5));
    t.receive(logFrame(TRUNK, "them", [move("w1", 9)]));

    const m = incoming[0].merge!;
    expect(m.entities.conflicts).toHaveLength(1);
    expect(m.entities.conflicts[0].id).toBe("w1");
    expect(m.entities.conflicts[0].kind).toBe("property");
  });

  it("a name-table change merges too, by name", () => {
    // §18.3's other half over the wire — the half the server could not carry at all
    // until `DraftDeltaSchema` grew a `tables` field.
    const { versions, t, incoming } = rig();
    versions.append({
      label: "Layer", time: 0, author: "", before: [], after: [],
      tables: { before: [], after: [{ kind: "layer", name: "WALLS", value: { color: "#f00" } }] },
    });
    t.receive(
      logFrame(TRUNK, "them", [
        {
          label: "Layer", time: 0, author: "", before: [], after: [],
          tables: { before: [], after: [{ kind: "layer", name: "GRID", value: { color: "#00f" } }] },
        },
      ]),
    );
    const m = incoming[0].merge!;
    expect(m.tables.conflicts).toEqual([]);
    expect(m.tables.merged.map((r) => r.name).sort()).toEqual(["GRID", "WALLS"]);
  });

  it("⚠⚠ work the caller could NOT apply is delivered again on the next pull", () => {
    // §18.4: a conflicted merge is not committed. Those peer deltas are therefore
    // still outstanding — so `head` must not move, or they are lost to this client
    // forever and the drafter's eventual resolution has nothing to resolve against.
    //
    // ⚠ This is what saves the conflicted path from needing a holding pen here. A
    // field of pending deltas would be a second copy of the log that does not survive
    // a reload, and the server already has the only copy that matters.
    const versions = new VersionLog();
    const sent: DraftClientMsg[] = [];
    let applied = false;
    const t = new DraftTransport(versions, { onIncoming: () => applied });
    t.connect("me", (m) => sent.push(m));

    t.receive(logFrame(TRUNK, "them", [step("a"), step("b", 5)]));
    sent.length = 0;
    t.pull();
    expect(sent, "not applied, so ask for them again").toEqual([
      { t: "draftPull", branch: TRUNK, since: 0 },
    ]);

    // Once the drafter resolves it and the caller applies, the head moves on.
    applied = true;
    t.receive(logFrame(TRUNK, "them", [step("a"), step("b", 5)]));
    sent.length = 0;
    t.pull();
    expect(sent).toEqual([{ t: "draftPull", branch: TRUNK, since: 2 }]);
  });

  it("a caller that returns nothing counts as applied", () => {
    // The ceremony-free path: a caller with no conflict surface should not have to
    // say `return true` on every frame to avoid an infinite re-pull.
    const versions = new VersionLog();
    const sent: DraftClientMsg[] = [];
    const t = new DraftTransport(versions, { onIncoming: () => {} });
    t.connect("me", (m) => sent.push(m));
    t.receive(logFrame(TRUNK, "them", [step("a")]));
    sent.length = 0;
    t.pull();
    expect(sent).toEqual([{ t: "draftPull", branch: TRUNK, since: 1 }]);
  });

  it("⚠ a pull asks from the last seq this client holds, not from zero", () => {
    // Asking from zero would work and would re-send a drawing's whole history on
    // every reconnection — which for a drawing worked on for a week is the difference
    // between a reconnection and a download.
    const { t, go, sent } = rig();
    go("me");
    t.receive(logFrame(TRUNK, "them", [step("a"), step("b", 5)]));
    (sent as DraftClientMsg[]).length = 0;
    t.pull();
    expect(sent).toEqual([{ t: "draftPull", branch: TRUNK, since: 2 }]);
  });

  it("an empty log frame does not disturb the head", () => {
    // A pull that finds nothing is the ordinary answer for a caught-up client, and
    // `head` on an empty frame is the server's idea of the branch, not this client's.
    const { t, go, sent, incoming } = rig();
    go("me");
    t.receive({ t: "draftLog", branch: TRUNK, entries: [], head: 0 });
    expect(incoming).toEqual([]);
    (sent as DraftClientMsg[]).length = 0;
    t.pull();
    expect(sent).toEqual([{ t: "draftPull", branch: TRUNK, since: 0 }]);
  });
});

describe("§9's spaces over the wire", () => {
  it("⚠⚠ a step made on a SHEET keeps its space, both ways", () => {
    // Against a 1.1.0 server this frame is rejected whole — `DraftDeltaSchema` is
    // `.strict()` — and title blocks and viewports live on sheets. The transport
    // does not read the field; the APPLIER does, to put geometry back on the right
    // sheet. So what matters here is that it survives untouched in both directions.
    const { versions, go, pushes, t, incoming } = rig();
    const sheetStep: Delta = { ...step("titleblock"), space: "layout:1" };
    versions.append(sheetStep);
    go();
    expect(pushes()[0].deltas[0].space).toBe("layout:1");

    t.receive(logFrame(TRUNK, "them", [{ ...step("theirs", 5), space: "layout:2" }]));
    expect(incoming[0].theirs[0].space).toBe("layout:2");
  });

  it("⚠ a MODEL-space step carries no space at all", () => {
    // Absence means model. Writing it explicitly would change every frame an
    // ordinary drawing sends, for no gain.
    const { versions, go, pushes } = rig();
    versions.append(step("wall"));
    go();
    expect(pushes()[0].deltas[0].space).toBeUndefined();
  });
});

describe("branches and identity over the wire", () => {
  it("adopts a branch a peer cut, at THEIR fork point", () => {
    // ⚠ Not `createBranch`, which forks from where this drafter is standing. Adopting
    // at the local position would give two clients different answers to "what does
    // this branch inherit", and the disagreement would only surface later as a merge
    // replaying work that was already merged.
    const { versions, t } = rig();
    versions.append(step("a"));
    versions.append(step("b", 5));
    versions.append(step("c", 9));
    t.receive({
      t: "draftBranches",
      branches: [
        { name: TRUNK, from: null, forkSeq: 0, createdAt: 0, author: "" },
        { name: "theirs", from: TRUNK, forkSeq: 1, createdAt: 5, author: "sam" },
      ],
    });
    const rec = versions.branches().find((b) => b.name === "theirs");
    expect(rec).toBeDefined();
    expect(rec!.forkAt, "their fork point, not this drawing's position").toBe(1);
  });

  it("⚠ never overwrites a branch this drawing already has", () => {
    // A branch record is written once and never edited — the same rule the `.amdr`
    // enforces with OR IGNORE. A fork point that moved would silently change which
    // deltas the branch inherits, and no merge would mention it.
    const { versions, t } = rig();
    versions.append(step("a"));
    versions.append(step("b", 5));
    versions.createBranch("wip");
    expect(versions.branches().find((b) => b.name === "wip")!.forkAt).toBe(2);

    t.receive({
      t: "draftBranches",
      branches: [{ name: "wip", from: TRUNK, forkSeq: 99, createdAt: 1, author: "mallory" }],
    });
    expect(versions.branches().find((b) => b.name === "wip")!.forkAt).toBe(2);
  });

  it("announces a locally cut branch with the fork point the log holds", () => {
    const { versions, t, go, sent } = rig();
    versions.append(step("a"));
    versions.createBranch("wip", "sam", 7);
    go();
    (sent as DraftClientMsg[]).length = 0;
    t.announceBranch("wip");
    expect(sent).toEqual([{ t: "draftBranch", name: "wip", from: TRUNK, forkSeq: 1 }]);
  });

  it("takes an author tag", () => {
    // ⚠ The frame still carries a `range` — this is today's server, and every one
    // shipped so far. It is read and dropped, which is what it always was.
    const { t, go, id } = rig();
    go();
    t.receive({ t: "draftIds", tag: "k7", range: { start: 100, end: 199 } });
    expect(id()).toEqual({ tag: "k7" });
  });

  /**
   * ⚠⚠ **A `draftIds` WITHOUT a range still grants the tag**, and the inverse of this
   * was gated until now — a frame with no range sat in "a malformed draft frame is
   * ignored" as something to drop whole.
   *
   * The leased range is dead: `onIdentity` took it and no caller ever read it, and
   * `createDrawing` minting a tag removes its last stated justification, *"the
   * backstop for an UNSCOPED drawing"*. It is being deleted from the server in a
   * second step, and **this parse is what makes that step safe**. There is no schema
   * version on any Draft frame in either direction, so a client that REQUIRED the
   * field would silently drop every identity frame the day the server stopped sending
   * one — taking no tag, and handing back the collision the tag exists to prevent.
   * The reader has to be the tolerant one, and it has to be tolerant FIRST.
   */
  it("⚠⚠ takes the tag from a frame carrying NO range, for the server that is coming", () => {
    const { t, go, id } = rig();
    go();
    t.receive({ t: "draftIds", tag: "k7" });
    expect(id(), "the tag was dropped with the range").toEqual({ tag: "k7" });
  });

  it("⚠⚠ REFUSES a tag this drawing's id grammar cannot use", () => {
    // A tag with a `-` in it makes Draft parse half of itself as the sequence — an id
    // that looks valid and collides, which is the exact failure tags exist to remove.
    // A server is a peer, not an authority on this client's id grammar.
    const { t, go, id, notices } = rig();
    go();
    t.receive({ t: "draftIds", tag: "bad-tag" });
    expect(id(), "not adopted").toBeNull();
    expect(notices.join(" ")).toContain("bad-tag");
  });

  it("reports a refusal rather than dropping it", () => {
    // A client told nothing shows the work as pushed forever — and for Draft that is
    // worse than for a cell, because the drafter's own log says it is shared.
    const { t, go, refusals } = rig();
    go();
    t.receive({ t: "draftRefused", reason: "unknown-branch", branch: "ghost" });
    expect(refusals).toEqual([{ reason: "unknown-branch", branch: "ghost" }]);
  });
});

describe("frames this transport is not for", () => {
  it("⚠ ignores every other product's frames rather than throwing in their loop", () => {
    // The editor's and Manage's frames arrive on this same socket — the discriminator
    // is what separates the three products. A transport that threw on one it did not
    // recognise would take down a message loop it does not own.
    const { t, go, incoming, refusals } = rig();
    go();
    for (const m of [
      { t: "op", ops: [] },
      { t: "sheetOp" },
      { t: "welcome", clientId: "me" },
      { t: "somethingNewerServersSay", data: 1 },
      null,
      "not an object",
      42,
    ]) {
      expect(() => t.receive(m)).not.toThrow();
    }
    expect(incoming).toEqual([]);
    expect(refusals).toEqual([]);
  });

  it("a malformed draft frame is ignored, not half-read", () => {
    const { t, go, incoming, notices } = rig();
    go();
    t.receive({ t: "draftLog", branch: TRUNK }); // no entries, no head
    // ⚠ `{ t: "draftIds", tag: "k7" }` was here, as a frame to DROP for having no
    // range. It is now the shape the next server sends; see the identity block above.
    t.receive({ t: "draftIds" }); // no tag — which is the whole frame
    expect(incoming).toEqual([]);
    // ⚠ **Dropped at the PARSE, not reported as a bad tag.** A frame with no tag is
    // malformed; a frame with `bad-tag` is a server saying something this drawing's
    // id grammar cannot use, and only the second is worth a line in front of a
    // drafter. Letting the tagless one through produced the notice
    // "Ignored an author tag the drawing cannot use: undefined".
    expect(notices, "a malformed frame was reported as a refused tag").toEqual([]);
  });
});

describe("the log's transport seam", () => {
  it("unshared is measured against a branch's OWN chain", () => {
    const versions = new VersionLog();
    versions.append(step("a"));
    versions.createBranch("wip");
    versions.checkout("wip");
    versions.append(step("b", 5));
    // The branch's effective length is 2; what it has to SAY is one step.
    expect(versions.length).toBe(2);
    expect(versions.unshared("wip").map((d) => d.after[0].id)).toEqual(["b"]);
    expect(versions.unshared(TRUNK).map((d) => d.after[0].id)).toEqual(["a"]);
  });

  it("markShared takes no count, so it cannot disagree with the chain", () => {
    const versions = new VersionLog();
    versions.append(step("a"));
    versions.markShared();
    expect(versions.unshared()).toEqual([]);
    versions.append(step("b", 5));
    expect(versions.unshared().map((d) => d.after[0].id)).toEqual(["b"]);
  });

  it("onAppend fires on work and returns its own unsubscribe", () => {
    const versions = new VersionLog();
    const seen: string[] = [];
    const off = versions.onAppend((d, branch) => seen.push(`${branch}:${d.after[0]?.id}`));
    versions.append(step("a"));
    versions.createBranch("wip");
    versions.checkout("wip");
    versions.append(step("b", 5));
    off();
    versions.append(step("c", 9));
    expect(seen).toEqual([`${TRUNK}:a`, "wip:b"]);
  });

  it("⚠ a no-op step fires nothing, because it is not history", () => {
    // The emptiness guard in `append` runs first. A transport woken by a step the log
    // refused to record would push an empty array, which the server answers with
    // `bad_message`.
    const versions = new VersionLog();
    let fired = 0;
    versions.onAppend(() => fired++);
    versions.append({ label: "Nothing", time: 0, author: "", before: [], after: [] });
    expect(fired).toBe(0);
    expect(versions.length).toBe(0);
  });
});

/**
 * A branch cut HERE reaching the room — §18.5's fourth seam.
 *
 * ⚠⚠ **`announceBranch` had no caller anywhere in the app**, and the cost was
 * measured against the real server rather than reasoned about: a drafter who cut a
 * branch while shared and drew on it saw `unknown-branch`, the peer's branch list
 * held only the trunk, and — because `flush` marks work shared ON SEND — `unshared`
 * on that branch went to 0 and the deltas were never sent again. The work was gone.
 *
 * ⚠ Found by asking of the transport's public surface "which of these does anything
 * call?", which is the same question that found `mergeChains` sitting callerless for
 * two slices. `requestIdentity` and `onIdentity` have a caller in `SHARE`; this one
 * did not.
 */
describe("⚠⚠ a branch cut HERE is announced to the room", () => {
  const branchFrames = (sent: DraftClientMsg[]) =>
    sent.filter((m) => m.t === "draftBranch") as Extract<DraftClientMsg, { t: "draftBranch" }>[];

  it("cutting one while connected sends `draftBranch` with THIS drawing's fork point", () => {
    const { versions, t, sent, go } = rig();
    versions.append(step("a"));
    versions.append(step("b", 5));
    go();
    versions.createBranch("wip");

    const frames = branchFrames(sent);
    expect(frames.map((f) => f.name)).toEqual(["wip"]);
    expect(frames[0].from).toBe(TRUNK);
    // ⚠ The fork point is where this drafter is standing, which is what the room has
    // to record for anybody else to merge the branch correctly.
    expect(frames[0].forkSeq).toBe(2);
    void t;
  });

  it("⚠⚠ and it goes out BEFORE the first push naming that branch", () => {
    // The whole reason no acknowledgement is needed: a socket delivers in order, so
    // a `draftBranch` sent when the branch is cut is always ahead of its deltas. If
    // these ever swap the server answers `unknown-branch` and the work is marked
    // shared anyway.
    const { versions, sent, go } = rig();
    go();
    versions.createBranch("wip");
    versions.checkout("wip");
    versions.append(step("onBranch"));

    const kinds = sent.map((m) => m.t);
    const announce = kinds.indexOf("draftBranch");
    const push = kinds.findIndex(
      (k, i) => k === "draftPush" && (sent[i] as { branch: string }).branch === "wip",
    );
    expect(announce, "no announcement at all").toBeGreaterThanOrEqual(0);
    expect(push, "the branch's work was never pushed").toBeGreaterThanOrEqual(0);
    expect(announce).toBeLessThan(push);
  });

  it("⚠ a branch cut OFFLINE is announced AFTER its parent's deltas, and before its own pull", () => {
    // ⚠⚠ **This test asserted the opposite and was the defect.** It read "announced on
    // connect, before its pull", which is half the requirement: the pull does have to
    // come second, and the announcement ALSO has to come after the trunk deltas its
    // fork point names. Measured live against the real server, announcing at connect:
    //
    //   A -> draftBranch wip
    //   A <- draftRefused wip bad-fork        <- forkSeq 2 into a trunk the server has at 0
    //   A -> draftPush wip                    <- the refusal RELEASED the hold
    //   A -> draftPush main                   <- the trunk arrives AFTER
    //   A <- draftRefused wip unknown-branch  <- and the branch work is refused, and
    //                                            `flush` had marked it shared on send
    const { versions, sent, goRaw, catchUp } = rig();
    versions.append(step("t1"));
    versions.append(step("t2", 5));
    versions.createBranch("wip");
    goRaw();

    expect(sent.filter((m) => m.t === "draftBranch"), "announced before the trunk was up").toEqual(
      [],
    );

    catchUp(TRUNK);
    const kinds = sent.map((m) => m.t);
    const trunkPush = kinds.findIndex(
      (k, i) => k === "draftPush" && (sent[i] as { branch: string }).branch === TRUNK,
    );
    const announce = kinds.indexOf("draftBranch");
    const pullWip = sent.findIndex(
      (m) => m.t === "draftPull" && (m as { branch: string }).branch === "wip",
    );
    expect(announce, "the branch was never announced").toBeGreaterThanOrEqual(0);
    expect(trunkPush, "the trunk was never pushed").toBeGreaterThanOrEqual(0);
    expect(trunkPush, "announced before the fork point could be validated").toBeLessThan(announce);
    expect(announce, "pulled a branch the room has not been told about").toBeLessThan(pullWip);
    // ⚠ The frame carries THIS drawing's fork point, unchanged by the new schedule.
    const frame = sent[announce] as { name: string; from: string; forkSeq: number };
    expect([frame.name, frame.from, frame.forkSeq]).toEqual(["wip", TRUNK, 2]);
  });

  it("⚠⚠ a branch's work is NOT pushed while it is still waiting for its parent", () => {
    // The half that made it a silent loss rather than an inconvenience: `flush` marks
    // shared ON SEND, so a push naming a branch the room has never heard of takes the
    // deltas out of `unshared` and puts them nowhere.
    const { versions, sent, goRaw, pushes, catchUp } = rig();
    versions.append(step("t1"));
    versions.createBranch("wip");
    versions.checkout("wip");
    versions.append(step("w1", 5));
    goRaw();

    expect(pushes().map((p) => p.branch), "pushed to an unannounced branch").toEqual([]);
    expect(versions.unshared("wip").length, "marked shared without being sent").toBe(1);

    catchUp(TRUNK);
    catchUp("wip");
    expect(pushes().map((p) => p.branch)).toEqual([TRUNK, "wip"]);
    expect(versions.unshared("wip").length, "the branch work never went out").toBe(0);
    void sent;
  });

  it("⚠ the cascade goes one level down: a branch cut from a BRANCH waits for that branch", () => {
    // `wip2`'s fork point is a position in `wip`'s chain, so it is refused `bad-fork`
    // until `wip`'s own deltas are up — the same rule, one level down, and the reason
    // `advanceAnnouncements` loops rather than making a single pass.
    const { versions, sent, goRaw, catchUp } = rig();
    versions.append(step("t1"));
    versions.createBranch("wip");
    versions.checkout("wip");
    versions.append(step("w1", 5));
    versions.createBranch("wip2");
    goRaw();

    const announced = () =>
      sent.filter((m) => m.t === "draftBranch").map((m) => (m as { name: string }).name);
    expect(announced()).toEqual([]);
    catchUp(TRUNK);
    expect(announced(), "wip2 announced before wip's deltas were up").toEqual(["wip"]);
    catchUp("wip");
    expect(announced()).toEqual(["wip", "wip2"]);
  });

  it("⚠⚠ a branch ADOPTED from the room is never announced back at it", () => {
    // `adoptBranch` exists because a peer's fork point is theirs, not ours — and a
    // branch that arrived in a `draftBranches` frame is one the room already has.
    // Announcing it would be this client telling the server something the server
    // just told it, answered `branch-exists` forever.
    const { t, sent, go } = rig();
    go();
    const before = branchFrames(sent).length;
    t.receive({
      t: "draftBranches",
      branches: [{ name: "theirs", from: TRUNK, forkSeq: 0, createdAt: 0, author: "sam" }],
    });
    expect(branchFrames(sent).length, "adopting announced it back").toBe(before);
  });

  it("⚠ `branch-exists` is the expected answer to a re-announcement, not an error", () => {
    // `connect` announces every local branch because it cannot know which the room
    // already holds. Forwarding this would put an error in front of the drafter on
    // every reconnection of every shared drawing.
    const { t, refusals, go } = rig();
    go();
    t.receive({ t: "draftRefused", reason: "branch-exists", branch: "wip" });
    expect(refusals).toEqual([]);
  });

  it("⚠⚠ any OTHER refusal HOLDS the branch — releasing it is what lost the work", () => {
    // ⚠⚠ **This test asserted the release, and the release is the mechanism.** It read
    // "releasing means the next flush pushes, which is the better failure: a push
    // cannot conflict, and the alternative is silence" — and the two alternatives are
    // the wrong way round. Every refusal this server sends means the request was NOT
    // served: `unknown-branch` and `bad-fork` say the branch is not there, `role` says
    // this connection may not write. `flush` marks shared ON SEND, so pushing into any
    // of them takes the drafter's deltas out of `unshared` and puts them nowhere.
    //
    // **Holding is not silence.** The work stays in the log — the drawing's own
    // durable record — `onRefused` tells the drafter once, and the next connection
    // re-announces and retries from scratch.
    const { versions, t, refusals, goRaw, pushes } = rig();
    versions.append(step("a"));
    goRaw(); // the catch-up pull is outstanding, so nothing may be pushed yet
    expect(pushes().length, "published before catching up").toBe(0);

    t.receive({ t: "draftRefused", reason: "unknown-branch", branch: TRUNK });
    expect(refusals.map((r) => r.reason), "the drafter was not told").toEqual(["unknown-branch"]);
    expect(pushes().map((p) => p.branch), "pushed into a branch the server refused").toEqual([]);
    // ⚠ And the work is still THERE, which is the difference between held and lost.
    expect(versions.unshared(TRUNK).length, "marked shared into a refusal").toBe(1);

    // A later append must not sneak past the hold either — `onAppend` flushes.
    versions.append(step("b", 5));
    expect(pushes(), "a later append pushed into the refused branch").toEqual([]);
    expect(versions.unshared(TRUNK).length).toBe(2);
  });

  it("⚠ a reconnection retries a refused branch, because the refusal was that connection's", () => {
    const { versions, t, goRaw, catchUp, pushes } = rig();
    versions.append(step("a"));
    goRaw();
    t.receive({ t: "draftRefused", reason: "role", branch: TRUNK });
    expect(pushes()).toEqual([]);

    t.disconnect();
    goRaw();
    catchUp(TRUNK);
    expect(pushes().map((p) => p.branch), "the hold outlived the socket that earned it").toEqual([
      TRUNK,
    ]);
  });

  it("⚠ `branch-exists` still releases, because the room HAS a branch of that name", () => {
    // The one refusal that means the announcement got what it was sent for. Lumping it
    // in with the others would hold every re-announced branch on every reconnection.
    const { versions, t, goRaw, pushes } = rig();
    versions.append(step("t1"));
    versions.createBranch("wip");
    versions.checkout("wip");
    versions.append(step("w1", 5));
    goRaw();
    t.receive({ t: "draftLog", branch: TRUNK, entries: [], head: 0 });
    t.receive({ t: "draftRefused", reason: "branch-exists", branch: "wip" });
    expect(pushes().map((p) => p.branch)).toEqual([TRUNK, "wip"]);
  });
});

/**
 * ⚠⚠ **§18.5's branch NAME COLLISION, which §13 recorded as undetectable and is not.**
 * That note said the client "cannot tell its own re-announcement from somebody else
 * having cut the name first" — true of the `branch-exists` REFUSAL, which carries a
 * reason and a name, and false of the client: `draftBranches` arrives on join with
 * every branch's `from`, `forkSeq`, `createdAt` and `author`.
 *
 * ⚠ **The hazard is not "two branches with one name".** `connect` announces every
 * local branch, the refusal RELEASES the hold and flushes, and `flush` marks on send —
 * so a drafter's branch work went onto a stranger's branch of the same name and the
 * drawing recorded it as published.
 */
describe("two clients, one branch name", () => {
  const branchFrame = (from: string, forkSeq: number, author: string) => ({
    t: "draftBranches",
    branches: [{ name: "wip", from, forkSeq, createdAt: 999, author }],
  });

  function withLocalWip() {
    const r = rig();
    r.versions.append(step("t1"));
    r.versions.append(step("t2", 4));
    r.versions.createBranch("wip");     // MY wip, forked at 2
    r.versions.checkout("wip");
    r.versions.append(step("w1", 9));   // and work on it
    return r;
  }

  it("⚠⚠ a DIFFERENT branch of the same name holds this drawing's work back", () => {
    const { versions, t, goRaw, pushes, notices } = withLocalWip();
    goRaw();
    t.receive(branchFrame(TRUNK, 1, "sam"));    // theirs forked at 1, mine at 2
    t.receive({ t: "draftLog", branch: TRUNK, entries: [], head: 0 });
    t.receive({ t: "draftLog", branch: "wip", entries: [], head: 0 });

    expect(
      pushes().map((p) => p.branch),
      "a drafter's work went onto a stranger's branch",
    ).not.toContain("wip");
    expect(notices.join(" "), "and nobody was told").toContain('"wip"');
    // ⚠ The work is not lost, only unsent — it is in the log, which is the drawing.
    expect(versions.unshared("wip", "").length).toBeGreaterThan(0);
  });

  /**
   * ⚠⚠ **THE NOTICE USED TO NAME A REMEDY THAT COULD NOT WORK, AND NO TEST COULD SEE
   * IT.** It said *"rename it with VBRANCH to publish it"*. `VBRANCH` is **New
   * Branch** — it forks from where the drafter stands, so the new branch's own chain
   * is empty and the work stays on the collided branch; and **there is no branch
   * rename anywhere in this app**, only name-table renames. Measured by following the
   * advice exactly: the new branch's own chain was 0, `unshared` on the collided
   * branch was unchanged, and **no branch was announced at all**, because the new
   * branch's PARENT is the collided one and that is held forever.
   *
   * ⚠ **A notice is a string; every assertion about it passed.** This is the same
   * class as the author tag that driving found — correct code, correct strings, and
   * an instruction a drafter cannot follow.
   */
  it("⚠⚠ names a remedy that EXISTS — VMERGE, not the rename this app does not have", () => {
    const { t, goRaw, notices } = withLocalWip();
    goRaw();
    t.receive(branchFrame(TRUNK, 1, "sam"));

    const said = notices.join(" ");
    expect(said, "still names a rename this app cannot do").not.toContain("VBRANCH");
    expect(said, "the remedy is VMERGE onto the parent").toContain("VMERGE");
    // ⚠ It must name the PARENT to check out, not just any branch.
    expect(said).toContain(`VCHECKOUT "${TRUNK}"`);
  });

  it("⚠ but this drawing's OWN branch, announced back, is not held", () => {
    // The ordinary case, and the reason the refusal is swallowed: `connect` announces
    // every local branch because it cannot know which the room already has. Same name,
    // same fork point, same branch — nothing to warn about and nothing to hold.
    const { t, goRaw, pushes, notices } = withLocalWip();
    goRaw();
    t.receive(branchFrame(TRUNK, 2, ""));       // identical fork point
    t.receive({ t: "draftLog", branch: TRUNK, entries: [], head: 0 });
    t.receive({ t: "draftLog", branch: "wip", entries: [], head: 0 });

    expect(pushes().map((p) => p.branch), "its own branch was held back").toContain("wip");
    expect(notices.join(" "), "warned about its own branch").not.toContain('"wip"');
  });

  /**
   * ⚠⚠ **THE HOLD LEAKED IN THREE PLACES, and none of them was reachable until a
   * branch cut offline could register at all.** §14 recorded this hold as unit-gated,
   * correct, and NOT live-verified, for exactly that reason. The first live run that
   * could reach the precondition found the drafter told *"Yours stays in this drawing
   * and is not being shared"* while their `wip` chain went from the one step they drew
   * to four, and their own work was pushed onto the stranger's branch and marked
   * shared:
   *
   * ```
   * B <- draftBranches      <- collided, and the drafter is told
   * B -> draftBranch wip    <- announced anyway
   * B -> draftPull wip      <- and pulled, so a stranger's branch arrives
   * B <- draftLog wip
   * B -> draftPush wip      <- and `receive`'s publish consults no hold at all
   * ```
   *
   * ⚠ **All three are older than the announcement fix**: `connect` announced and
   * pulled every branch unconditionally, and `receive`'s publish has never read a
   * hold. Making a branch cut offline reach the room is what made them observable.
   */
  it("⚠⚠ a collided branch is never announced and never pulled", () => {
    const { t, goRaw, sent } = withLocalWip();
    goRaw();
    t.receive(branchFrame(TRUNK, 1, "sam"));
    t.receive({ t: "draftLog", branch: TRUNK, entries: [], head: 0 });

    const naming = sent.filter(
      (m) => (m as { branch?: string; name?: string }).branch === "wip" ||
        (m as { name?: string }).name === "wip",
    );
    expect(naming, "a frame naming the collided branch").toEqual([]);
  });

  it("⚠⚠ a stranger's branch deltas are DROPPED, not applied into the drafter's branch", () => {
    // The damage the pull did. `applyIncoming` would put somebody else's work into a
    // chain the drafter has just been told is theirs alone — and a frame already in
    // flight when `draftBranches` landed is a race the client does not get to order,
    // so this is checked on arrival as well as never asked for.
    const { t, goRaw, incoming } = withLocalWip();
    goRaw();
    t.receive(branchFrame(TRUNK, 1, "sam"));
    t.receive(logFrame("wip", "sam", [step("stranger", 42)]));
    expect(incoming.filter((i) => i.branch === "wip"), "a stranger's branch was applied").toEqual(
      [],
    );
  });

  it("⚠⚠ `receive`'s publish respects the holds too — it is the SECOND push site", () => {
    // `flush` consulted every hold and this line consulted none, so a held branch was
    // published from the catch-up frame regardless. One predicate now, read by both.
    const { versions, t, goRaw, pushes } = rig();
    versions.append(step("mine"));
    goRaw();
    t.receive({ t: "draftRefused", reason: "role", branch: TRUNK });
    t.receive(logFrame(TRUNK, "them", [step("theirs", 7)]));
    expect(pushes(), "published into a refused branch from the catch-up frame").toEqual([]);
    expect(versions.unshared(TRUNK).length, "marked shared without being sent").toBe(1);
  });
});

/**
 * ⚠⚠ **A branch ADOPTED from the room arrived as an empty chain and nothing ever
 * filled it.** `connect` pulls the branches it knew about when the socket opened, and
 * a branch that arrives in `draftBranches` is by definition not one of them — so a
 * peer's branch was taken on as a record with no deltas: `VCHECKOUT` onto it showed
 * the drafter nothing and `VMERGE` merged nothing. Measured live, with the room
 * holding that branch's delta the whole time.
 */
describe("a branch adopted from the room brings its work with it", () => {
  it("⚠⚠ adopting one pulls it", () => {
    const { t, go, sent } = rig();
    go();
    (sent as DraftClientMsg[]).length = 0;
    t.receive({
      t: "draftBranches",
      branches: [{ name: "theirs", from: TRUNK, forkSeq: 0, createdAt: 0, author: "sam" }],
    });
    expect(sent, "the record arrived without the work").toEqual([
      { t: "draftPull", branch: "theirs", since: 0 },
    ]);
  });

  it("⚠ and a name this drawing already holds is NOT pulled — that is the collision", () => {
    // `adoptBranch`'s answer is what separates the two: it is true only for a name this
    // drawing did not have, so this can never pull a stranger's branch over the
    // drafter's own.
    const { t, goRaw, sent, versions } = rig();
    versions.append(step("t1"));
    versions.createBranch("wip");
    goRaw();
    (sent as DraftClientMsg[]).length = 0;
    t.receive({
      t: "draftBranches",
      branches: [{ name: "wip", from: TRUNK, forkSeq: 0, createdAt: 0, author: "sam" }],
    });
    expect(sent, "pulled a stranger's branch over the drafter's own").toEqual([]);
  });

  it("emits onRemotePush and onRemoteBranch only after initial catch-up replay", () => {
    const versions = new VersionLog();
    const pushes: Array<{ branch: string; count: number; room: string }> = [];
    const branches: Array<{ branch: string; from: string; author: string }> = [];
    const t = new DraftTransport(
      versions,
      {
        onIncoming: () => true,
        onRemotePush: (info) => pushes.push(info),
        onRemoteBranch: (info) => branches.push(info),
      },
      "room-1",
    );
    t.connect("me", () => {});

    // While trunk is still catching up, initial branch roster + catch-up log do not fire live events.
    t.receive({
      t: "draftBranches",
      branches: [{ name: "existing", from: TRUNK, forkSeq: 0, createdAt: 0, author: "sam" }],
    });
    t.receive(logFrame(TRUNK, "them", [step("catchup-1", 1)]));
    expect(pushes).toEqual([]);
    expect(branches).toEqual([]);

    // Post-catch-up frames fire live activity callbacks.
    t.receive({
      t: "draftBranches",
      branches: [{ name: "feature", from: TRUNK, forkSeq: 1, createdAt: 2, author: "sam" }],
    });
    t.receive(logFrame(TRUNK, "them", [step("live-1", 2), step("live-2", 3)]));
    expect(branches).toEqual([{ branch: "feature", from: TRUNK, author: "sam" }]);
    expect(pushes).toEqual([{ branch: TRUNK, count: 2, room: "room-1" }]);
  });
});
