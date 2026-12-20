// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { useSecureQuery, type UseSecureQueryResult } from "../src/react";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

/** Render the hook and return a getter for its latest result. */
function renderHook(props: { enabled: boolean; client: (...a: any[]) => Promise<any> }) {
  let latest!: UseSecureQueryResult<unknown>;
  function Probe(p: typeof props) {
    latest = useSecureQuery("x", undefined, p);
    return null;
  }
  root = createRoot(document.createElement("div"));
  act(() => root!.render(createElement(Probe, props)));
  return {
    get: () => latest,
    rerender: (p: typeof props) => act(() => root!.render(createElement(Probe, p))),
  };
}

describe("useSecureQuery", () => {
  it("loads data", async () => {
    const h = renderHook({ enabled: true, client: async () => 42 });
    await act(async () => {});
    expect(h.get()).toMatchObject({ data: 42, loading: false, error: undefined });
  });

  it("does not stay loading when disabled while a request is in flight", async () => {
    const never = () => new Promise(() => {});
    const h = renderHook({ enabled: true, client: never });
    expect(h.get().loading).toBe(true);
    h.rerender({ enabled: false, client: never });
    await act(async () => {});
    expect(h.get().loading).toBe(false);
  });

  it("starts idle when disabled", () => {
    const h = renderHook({ enabled: false, client: async () => 1 });
    expect(h.get().loading).toBe(false);
  });
});
