<script setup lang="ts">
import { PhCaretDown, PhX } from "~/components/icons";
import { parseMoneyInput, parseRateInput } from "~/composables/format";

const props = defineProps<{
  rate: string;
  utilities: string;
  hoa: string;
  price: string;
  modeledPriceLabel: string;
}>();

const emit = defineEmits<{
  done: [
    values: { rate: string; utilities: string; hoa: string; price: string },
  ];
}>();

const open = ref(false);
const draftRate = ref(props.rate);
const draftUtilities = ref(props.utilities);
const draftHoa = ref(props.hoa);
const draftPrice = ref(props.price);
const errors = reactive({ rate: "", utilities: "", hoa: "", price: "" });
const opener = ref<HTMLButtonElement | null>(null);
// Fixing a field clears its error immediately, matching the main
// form; a stale error must not accuse a corrected value.
watch(draftRate, () => (errors.rate = ""));
watch(draftUtilities, () => (errors.utilities = ""));
watch(draftHoa, () => (errors.hoa = ""));
watch(draftPrice, () => (errors.price = ""));
const panel = ref<HTMLElement | null>(null);
let previousBodyOverflow = "";

function lockScroll(): void {
  previousBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  // aria-modal alone does not stop screen-reader or keyboard users
  // reaching the page behind the dialog; inert does.
  document
    .querySelectorAll(".shell, .skip-link")
    .forEach((el) => el.setAttribute("inert", ""));
}

function unlockScroll(): void {
  document.body.style.overflow = previousBodyOverflow;
  document
    .querySelectorAll(".shell, .skip-link")
    .forEach((el) => el.removeAttribute("inert"));
}

onBeforeUnmount(() => {
  if (open.value) unlockScroll();
});

async function toggle(): Promise<void> {
  if (open.value) {
    cancel();
    return;
  }
  draftRate.value = props.rate;
  draftUtilities.value = props.utilities;
  draftHoa.value = props.hoa;
  draftPrice.value = props.price;
  errors.rate = "";
  errors.utilities = "";
  errors.hoa = "";
  errors.price = "";
  open.value = true;
  lockScroll();
  await nextTick();
  panel.value?.querySelector<HTMLInputElement>("input")?.focus();
}

function cancel(): void {
  open.value = false;
  unlockScroll();
  opener.value?.focus();
}

async function done(): Promise<void> {
  const rateBps = parseRateInput(draftRate.value);
  const utilitiesCents = draftUtilities.value.trim()
    ? parseMoneyInput(draftUtilities.value)
    : null;
  const hoaCents = draftHoa.value.trim()
    ? parseMoneyInput(draftHoa.value)
    : null;
  const priceCents = draftPrice.value.trim()
    ? parseMoneyInput(draftPrice.value)
    : null;
  errors.rate =
    rateBps !== null && rateBps <= 2_000 ? "" : "Enter a rate up to 20%.";
  // Bounds match the calculate contract (shared/contracts.ts), so
  // an out-of-range amount fails here, in the dialog, instead of
  // closing it and failing the recalculation.
  errors.utilities =
    draftUtilities.value.trim() === "" ||
    (utilitiesCents !== null && utilitiesCents <= 500_000)
      ? ""
      : "Enter utilities up to $5,000 a month, or leave blank.";
  errors.hoa =
    draftHoa.value.trim() === "" || (hoaCents !== null && hoaCents <= 500_000)
      ? ""
      : "Enter HOA fees up to $5,000 a month, or leave blank.";
  errors.price =
    draftPrice.value.trim() === "" ||
    (priceCents !== null &&
      priceCents >= 1_000_000 &&
      priceCents <= 500_000_000)
      ? ""
      : "Enter a price from $10,000 to $5,000,000, or leave blank.";
  if (errors.rate || errors.utilities || errors.hoa || errors.price) {
    // Same rule as the main form: validation focuses the first error,
    // whose description announces the message once.
    const firstError = errors.price
      ? "price"
      : errors.rate
        ? "rate"
        : errors.utilities
          ? "utilities"
          : "hoa";
    await nextTick();
    panel.value?.querySelector<HTMLElement>(`#${firstError}`)?.focus();
    return;
  }
  open.value = false;
  unlockScroll();
  emit("done", {
    rate: draftRate.value,
    utilities: draftUtilities.value,
    hoa: draftHoa.value,
    price: draftPrice.value,
  });
  opener.value?.focus();
}

async function useModeledPrice(): Promise<void> {
  draftPrice.value = "";
  // The button unmounts once the field is blank; focus returns to
  // the price field it cleared so it never leaves the dialog.
  await nextTick();
  panel.value?.querySelector<HTMLElement>("#price")?.focus();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    cancel();
    return;
  }
  if (event.key !== "Tab" || !panel.value) return;
  const focusable = panel.value.querySelectorAll<HTMLElement>(
    "button:not([disabled]), input:not([disabled]), [href]",
  );
  if (focusable.length === 0) return;
  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}
</script>

<template>
  <div class="assumptions">
    <button
      ref="opener"
      type="button"
      class="assumptions-button"
      :aria-expanded="open"
      aria-haspopup="dialog"
      @click="toggle"
    >
      <span>Adjust estimate</span>
      <PhCaretDown :size="24" aria-hidden="true" />
    </button>
    <Teleport to="body">
      <div
        v-if="open"
        class="assumptions-overlay"
        @click.self="cancel"
        @keydown="onKeydown"
      >
        <div
          ref="panel"
          class="assumptions-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="assumptions-title"
        >
          <div class="assumptions-scroll">
            <div class="assumptions-head">
              <h3 id="assumptions-title">Adjust estimate</h3>
              <button
                type="button"
                class="icon-button"
                aria-label="Cancel and close adjust estimate"
                @click="cancel"
              >
                <PhX :size="24" aria-hidden="true" />
              </button>
            </div>
            <p class="assumptions-note">
              Estimates, not quotes. Done recalculates.
            </p>
            <MoneyField
              id="price"
              v-model="draftPrice"
              label="Home price"
              :description="
                modeledPriceLabel
                  ? `Leave blank for modeled price ${modeledPriceLabel}`
                  : 'Leave blank to use the modeled price'
              "
              :required="false"
              prefix="$"
              :error="errors.price"
            />
            <button
              v-if="draftPrice.trim()"
              type="button"
              class="ghost-button reset-price"
              @click="useModeledPrice"
            >
              Use modeled price
            </button>
            <MoneyField
              id="rate"
              v-model="draftRate"
              label="Mortgage rate estimate"
              description="Not a quote"
              suffix="%"
              :error="errors.rate"
            />
            <MoneyField
              id="utilities"
              v-model="draftUtilities"
              label="Utilities estimate"
              description="Per month. Leave blank to use our estimate"
              :required="false"
              prefix="$"
              :error="errors.utilities"
            />
            <MoneyField
              id="hoa"
              v-model="draftHoa"
              label="HOA fees"
              description="Leave blank if unknown"
              :required="false"
              prefix="$"
              :error="errors.hoa"
            />
          </div>
          <div class="assumptions-actions">
            <button type="button" class="ghost-button" @click="cancel">
              Cancel
            </button>
            <button type="button" class="done-button" @click="done">
              Done
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
