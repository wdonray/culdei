<script setup lang="ts">
import { PhCheckCircle, PhWarningCircle } from "@phosphor-icons/vue";
import {
  MAX_CORRECTION_MESSAGE_LENGTH,
  parseCorrectionReport,
} from "#shared/trust-contracts";
import {
  normalizePlaceInput,
  placeLabel,
  type PlaceOption,
} from "~/composables/homepageTool";

/**
 * Corrections form (#130): exactly the four contract fields.
 * Designer/PM/legal decision table Jan 2, 2027: no contact field,
 * no captcha, no draft autosave; success renders only after the
 * storage write returns 201.
 */
const CATEGORIES = [
  ["wrong-number", "A number looks wrong"],
  ["wrong-place", "Wrong place or place details"],
  ["stale-source", "Source looks out of date"],
  ["method-question", "Question about the method"],
  ["other", "Something else"],
] as const;
const FIELDS = [
  ["modeled-price", "Modeled price"],
  ["monthly-cost", "Monthly cost"],
  ["cash-needed", "Cash needed to buy"],
  ["property-tax", "Property tax"],
  ["insurance", "Insurance"],
  ["utilities", "Utilities"],
  ["nearby", "Nearby places"],
  ["source-label", "Source or date label"],
  ["other", "Something else / not sure"],
] as const;

const placeText = ref("");
const placeId = ref("");
const category = ref("");
const field = ref("");
const message = ref("");
const errors = reactive({ place: "", category: "", field: "", message: "" });
const status = ref("");
const statusIsAlert = ref(false);
const pending = ref(false);
const sent = ref(false);
const placeField = ref<{
  openWith: (matches: PlaceOption[], attribution?: string) => void;
} | null>(null);
const successHeading = ref<HTMLElement | null>(null);

function onPlaceText(value: string): void {
  placeText.value = value;
  placeId.value = ""; // typing after a choice invalidates it
  errors.place = "";
}
function onPlaceSelect(place: PlaceOption): void {
  placeId.value = place.id;
  errors.place = "";
}

function focusFirstError(): void {
  const ids = [
    ["place", "place"],
    ["category", "correction-category"],
    ["field", "correction-field"],
    ["message", "correction-message"],
  ] as const;
  for (const [key, id] of ids) {
    if (errors[key]) {
      const el = document.getElementById(id);
      el?.scrollIntoView({ block: "center" });
      el?.focus({ preventScroll: true });
      return;
    }
  }
}

async function resolvePlace(): Promise<boolean> {
  if (placeId.value) return true;
  const query = placeText.value.trim();
  if (!query) {
    errors.place = "Choose a covered place from the list.";
    return false;
  }
  try {
    const input = normalizePlaceInput(query);
    const queries = /^\d{5}$/.test(input)
      ? [input]
      : [input, input.split(",")[0]?.trim() ?? ""].filter(
          (q, i, all) => q && all.indexOf(q) === i,
        );
    let response: {
      places: PlaceOption[];
      attribution: string | null;
      total?: number;
    } = { places: [], attribution: null };
    for (const q of queries) {
      response = await $fetch("/api/places", { query: { q } });
      if (response.places.length) break;
    }
    const exact = response.places.filter(
      (place) => placeLabel(place).toLowerCase() === input.toLowerCase(),
    );
    if (exact.length === 1 && exact[0]) {
      placeId.value = exact[0].id;
      return true;
    }
    if (response.places.length === 1 && response.places[0]) {
      placeId.value = response.places[0].id;
      return true;
    }
    if (response.places.length > 1) {
      placeField.value?.openWith(response.places, response.attribution ?? "");
      errors.place = `Choose which ${query}.`;
      return false;
    }
    errors.place = "That place is not covered yet.";
    return false;
  } catch {
    errors.place = "Place check failed. Try again.";
    return false;
  }
}

async function submit(): Promise<void> {
  if (pending.value) return;
  status.value = "";
  statusIsAlert.value = false;
  errors.category = category.value ? "" : "Choose a category.";
  errors.field = field.value ? "" : "Choose a field.";
  const trimmed = message.value.trim();
  errors.message =
    trimmed.length < 10
      ? "Use at least 10 characters."
      : trimmed.length > MAX_CORRECTION_MESSAGE_LENGTH
        ? "Use 1,000 characters or fewer."
        : /[^\s@]+@[^\s@]+\.[^\s@]+/.test(trimmed) ||
            /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}/.test(
              trimmed,
            )
          ? "Remove email addresses and phone numbers."
          : /https?:\/\/|www\./i.test(trimmed)
            ? "Remove links. Describe what looks wrong in your own words."
            : "";
  const placeOk = await resolvePlace();
  if (!placeOk || errors.category || errors.field || errors.message) {
    status.value = "Some fields need attention.";
    statusIsAlert.value = true;
    focusFirstError();
    return;
  }
  const payload = {
    placeId: placeId.value,
    category: category.value,
    field: field.value,
    message: trimmed,
  };
  const parsed = parseCorrectionReport(payload);
  if (!parsed.ok) {
    errors.message = parsed.statusMessage;
    status.value = "Some fields need attention.";
    statusIsAlert.value = true;
    focusFirstError();
    return;
  }
  pending.value = true;
  status.value = "Sending your report.";
  try {
    await $fetch("/api/corrections", { method: "POST", body: payload });
    sent.value = true;
    status.value = "";
    await nextTick();
    successHeading.value?.scrollIntoView({ block: "center" });
    successHeading.value?.focus({ preventScroll: true });
  } catch (error) {
    const failure = error as {
      statusCode?: number;
      response?: { headers?: Headers };
    };
    statusIsAlert.value = true;
    if (failure.statusCode === 429) {
      const retry = Number(failure.response?.headers?.get("retry-after") ?? "");
      if (Number.isFinite(retry) && retry > 0) {
        const minutes = Math.ceil(retry / 60);
        status.value =
          `Too many reports. The limit is 5 an hour. Wait ${minutes} ` +
          `${minutes === 1 ? "minute" : "minutes"} and try again. ` +
          "Nothing was stored.";
      } else {
        status.value =
          "Too many reports. Wait and try again later. Nothing was stored.";
      }
    } else if (failure.statusCode === 503) {
      status.value = "Reports are not open yet. Nothing was stored.";
    } else if (failure.statusCode === 404) {
      errors.place = "That place is not covered yet.";
      status.value = "Some fields need attention.";
      focusFirstError();
    } else if (failure.statusCode === 400) {
      errors.message = "Check the message. Remove contact details and links.";
      status.value = "Some fields need attention.";
      focusFirstError();
    } else {
      status.value = "Not sent. Your entries are still here. Try again.";
    }
  } finally {
    pending.value = false;
  }
}

function reportAnother(): void {
  sent.value = false;
  placeText.value = "";
  placeId.value = "";
  category.value = "";
  field.value = "";
  message.value = "";
  errors.place = errors.category = errors.field = errors.message = "";
  status.value = "";
  nextTick(() => document.getElementById("place")?.focus());
}
</script>

<template>
  <div v-if="sent" class="correction-success" role="status">
    <h3 ref="successHeading" tabindex="-1">
      <PhCheckCircle :size="20" aria-hidden="true" /> Report sent
    </h3>
    <p>
      Thank you. Culdei stored your report for review. It expires after 180
      days. No contact details were collected, so Culdei cannot reply. Confirmed
      errors are listed on this page with a date and reason.
    </p>
    <button type="button" class="secondary-button" @click="reportAnother">
      Report another error
    </button>
  </div>
  <form
    v-else
    class="correction-form"
    novalidate
    :aria-busy="pending || undefined"
    @submit.prevent="submit"
  >
    <p class="correction-privacy">
      Your report is stored for review and expires after 180 days. No name or
      contact details are asked for, so Culdei cannot reply. Do not include an
      email address, phone number, budget, or cash.
      <a href="/privacy">Privacy</a>
    </p>
    <PlaceField
      ref="placeField"
      :model-value="placeText"
      :error="errors.place"
      :show-locate="false"
      @update:model-value="onPlaceText"
      @select="onPlaceSelect"
    />
    <div class="correction-row">
      <div class="field">
        <label class="field-title" for="correction-category">Category</label>
        <span id="correction-category-description" class="field-description">
          What kind of problem is it?
        </span>
        <div class="input-wrap">
          <select
            id="correction-category"
            v-model="category"
            aria-required="true"
            aria-describedby="correction-category-description correction-category-message"
            :aria-invalid="errors.category ? 'true' : undefined"
            :aria-disabled="pending || undefined"
            @change="errors.category = ''"
          >
            <option value="" disabled>Choose one</option>
            <option
              v-for="[value, label] in CATEGORIES"
              :key="value"
              :value="value"
            >
              {{ label }}
            </option>
          </select>
        </div>
        <p
          id="correction-category-message"
          class="field-message"
          :class="{ 'is-error': errors.category }"
        >
          <PhWarningCircle
            v-if="errors.category"
            :size="16"
            aria-hidden="true"
          />
          <span class="field-message-text">{{ errors.category }}</span>
        </p>
      </div>
      <div class="field">
        <label class="field-title" for="correction-field">Field</label>
        <span id="correction-field-description" class="field-description">
          Which figure or label is it about?
        </span>
        <div class="input-wrap">
          <select
            id="correction-field"
            v-model="field"
            aria-required="true"
            aria-describedby="correction-field-description correction-field-message"
            :aria-invalid="errors.field ? 'true' : undefined"
            :aria-disabled="pending || undefined"
            @change="errors.field = ''"
          >
            <option value="" disabled>Choose one</option>
            <option
              v-for="[value, label] in FIELDS"
              :key="value"
              :value="value"
            >
              {{ label }}
            </option>
          </select>
        </div>
        <p
          id="correction-field-message"
          class="field-message"
          :class="{ 'is-error': errors.field }"
        >
          <PhWarningCircle v-if="errors.field" :size="16" aria-hidden="true" />
          <span class="field-message-text">{{ errors.field }}</span>
        </p>
      </div>
    </div>
    <div class="field">
      <label class="field-title" for="correction-message">
        What looks wrong?
      </label>
      <span id="correction-message-description" class="field-description">
        10 to 1,000 characters. No contact details.
      </span>
      <div class="input-wrap">
        <textarea
          id="correction-message"
          v-model="message"
          rows="5"
          aria-required="true"
          aria-describedby="correction-message-description correction-message-message"
          :aria-invalid="errors.message ? 'true' : undefined"
          :aria-disabled="pending || undefined"
          placeholder="Example: The property tax looks too high for this place."
          @input="errors.message = ''"
        />
      </div>
      <p
        id="correction-message-message"
        class="field-message"
        :class="{ 'is-error': errors.message }"
      >
        <PhWarningCircle v-if="errors.message" :size="16" aria-hidden="true" />
        <span class="field-message-text">
          {{ errors.message || `${message.trim().length} / 1,000 characters` }}
        </span>
      </p>
    </div>
    <button
      type="submit"
      class="primary-button correction-submit"
      :aria-disabled="pending || undefined"
    >
      {{ pending ? "Sending report" : "Send report" }}
    </button>
    <p
      class="correction-status"
      :role="statusIsAlert ? 'alert' : 'status'"
      aria-live="polite"
    >
      {{ status }}
    </p>
  </form>
</template>
