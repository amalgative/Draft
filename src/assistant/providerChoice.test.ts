import { afterEach, describe, expect, it } from "vitest";
import {
  getChosenProvider,
  onChosenProviderChange,
  resetChosenProviderForTests,
  setChosenProvider,
} from "./providerChoice";
import { defaultProvider } from "./panelState";

describe("providerChoice", () => {
  afterEach(() => {
    resetChosenProviderForTests();
  });

  it("defaults to defaultProvider() and notifies subscribers on valid changes", () => {
    expect(getChosenProvider()).toBe(defaultProvider());
    const seen: string[] = [];
    const off = onChosenProviderChange(() => seen.push(getChosenProvider()));

    setChosenProvider("claude");
    setChosenProvider("google");
    setChosenProvider("openai");
    expect(seen).toEqual(["claude", "google", "openai"]);

    setChosenProvider("invalid" as never);
    expect(getChosenProvider()).toBe("openai");

    off();
    resetChosenProviderForTests();
    expect(getChosenProvider()).toBe(defaultProvider());
  });
});
