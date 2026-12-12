import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "./session";
import type { CommandDef } from "./types";

/**
 * ⚠⚠ **DRAFT HAD NO WAY TO ASK FOR A SECRET, and the gap was invisible from a
 * command's side.** `submitText` echoes every typed answer as `"input"`
 * unconditionally, so an API key entered at an ordinary string prompt lands in
 * the command log — which §10.4 caps and a drafter can scroll back through.
 *
 * ⚠ **A command choosing not to echo the value cannot help**: by the time it is
 * resumed the echo has already happened. So the mask belongs to the session, and
 * these are the cases that prove it does.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));
const KEY = "sk-ant-not-a-real-key-000000";

function ask(secret: boolean): { said: string[]; got: Promise<string> } {
  const said: string[] = [];
  const session = new CommandSession(new Drawing("d1", "D1"), {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => said.push(text),
  });
  let resolve!: (v: string) => void;
  const got = new Promise<string>((r) => (resolve = r));
  const def: CommandDef = {
    id: "test.secret",
    title: "Secret",
    aliases: ["tsecret"],
    async run(ctx) {
      const res = await ctx.getString({ prompt: "Key:", secret });
      resolve(res.kind === "string" ? res.value : `<${res.kind}>`);
    },
  };
  void session.run(def);
  void settle().then(() => session.submitText(KEY));
  return { said, got };
}

describe("⚠⚠ a secret answer never reaches the transcript", () => {
  it("an ordinary prompt echoes what was typed", async () => {
    const { said, got } = ask(false);
    await got;
    expect(said).toContain(KEY);
  });

  it("a SECRET prompt does not", async () => {
    const { said, got } = ask(true);
    await got;
    expect(said.join("\n")).not.toContain(KEY);
    // ⚠ And not a fragment of it either — a partial key is still a key leak.
    expect(said.join("\n")).not.toContain("sk-ant");
  });

  it("⚠ the command still RECEIVES the real value", async () => {
    const { got } = ask(true);
    expect(await got).toBe(KEY);
  });

  it("something is shown, so the transcript is not silently missing a turn", async () => {
    const { said, got } = ask(true);
    await got;
    expect(said.some((s) => /^•+$/.test(s))).toBe(true);
  });

  /**
   * ⚠⚠ **The mask does not carry the key's LENGTH.** A mask that matched it
   * would publish how long the key is, which is information about the key.
   */
  it("the mask is a fixed length, whatever the secret's", async () => {
    const one = ask(true);
    await one.got;
    const shortSession = new CommandSession(new Drawing("d2", "D2"), {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    shortSession.cancel();
    const masksOf = (said: string[]) => said.filter((s) => /^•+$/.test(s));
    expect(masksOf(one.said)[0]?.length).toBe(8);
    expect(KEY.length).not.toBe(8);
  });
});
