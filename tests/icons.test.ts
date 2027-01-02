import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import * as icons from "~/components/icons";

// Vendored regular-weight Phosphor paths (#139): every icon renders
// the same svg contract the package component did, so swapping the
// six-weight bundle for one weight cannot change visuals silently.
describe("vendored Phosphor icons", () => {
  const entries = Object.entries(icons);

  it("exports the 23 icons the app uses", () => {
    expect(entries).toHaveLength(23);
  });

  it.each(entries)("%s renders size, fill, and attrs", (_name, Icon) => {
    const wrapper = mount(Icon, {
      props: { size: 20 },
      attrs: { "aria-hidden": "true", class: "probe" },
    });
    const svg = wrapper.get("svg");
    expect(svg.attributes("viewBox")).toBe("0 0 256 256");
    expect(svg.attributes("width")).toBe("20");
    expect(svg.attributes("height")).toBe("20");
    expect(svg.attributes("fill")).toBe("currentColor");
    expect(svg.attributes("aria-hidden")).toBe("true");
    expect(svg.classes()).toContain("probe");
    expect(svg.get("path").attributes("d")?.length).toBeGreaterThan(50);
  });
});
