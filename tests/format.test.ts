import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import MoneyField from "~/components/MoneyField.vue";
import {
  formatMoney,
  formatSignedMoney,
  parseMoneyInput,
  parseRateInput,
} from "~/composables/format";
import { isAppearance } from "~/composables/useAppearance";

describe("money formatting and parsing", () => {
  it("formats pure cents only at display time", () => {
    expect(formatMoney(373_000)).toBe("$3,730");
    expect(formatSignedMoney(-12_500)).toBe("-$125");
    expect(formatSignedMoney(0)).toBe("$0");
  });

  it("rejects unhappy-path input instead of guessing", () => {
    expect(parseMoneyInput("")).toBeNull();
    expect(parseMoneyInput("abc")).toBeNull();
    expect(parseMoneyInput("-5")).toBeNull();
    expect(parseMoneyInput("3,500.999")).toBeNull();
    expect(parseRateInput("7.21%")).toBe(721);
    expect(parseRateInput("seven")).toBeNull();
  });

  it("rejects tampered appearance values", () => {
    expect(isAppearance("dark")).toBe(true);
    expect(isAppearance("sepia")).toBe(false);
    expect(isAppearance(null)).toBe(false);
  });
});

describe("MoneyField", () => {
  it("keeps title, description, input, and reserved error accessible", async () => {
    const wrapper = mount(MoneyField, {
      props: {
        id: "budget",
        label: "Monthly budget",
        description: "What owning can cost each month",
        modelValue: "350",
        error: "Did you mean $3,500?",
      },
    });
    expect(wrapper.get("label").text()).toBe("Monthly budget");
    expect(wrapper.get("input").attributes("aria-invalid")).toBe("true");
    expect(wrapper.get("#budget-message").text()).toBe("Did you mean $3,500?");
    await wrapper.get("input").setValue("3500");
    expect(wrapper.emitted("update:modelValue")?.[0]).toEqual(["3500"]);
  });
});
