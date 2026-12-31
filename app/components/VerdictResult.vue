<script setup lang="ts">
import { PhHouseLine, PhWarningCircle } from "@phosphor-icons/vue";
import type { CalculateResponse } from "#shared/contracts";
import { formatMoney, formatSignedMoney } from "~/composables/format";

defineProps<{ result: CalculateResponse }>();
</script>

<template>
  <section class="card result-region" aria-labelledby="verdict-heading">
    <span class="verdict-band">
      <PhWarningCircle :size="20" aria-hidden="true" />
      {{ result.verdictLabel }}
    </span>
    <h2 id="verdict-heading" class="verdict-title">
      {{ result.place.name }}, {{ result.place.state }}
    </h2>
    <p class="lede">
      Modelled typical price {{ formatMoney(result.place.modelledPriceCents) }}.
      Estimated owning cost is {{ formatMoney(result.owningMonthlyCents) }} per
      month before utilities,
      {{ formatSignedMoney(result.monthlyDeltaCents) }} versus your budget.
    </p>

    <div class="totals">
      <div class="total">
        <span>Lender payment</span>
        <strong>{{ formatMoney(result.lenderMonthlyCents) }}</strong>
        <small>Principal, interest, tax, insurance, PMI</small>
      </div>
      <div class="total">
        <span>Owning before utilities</span>
        <strong>{{ formatMoney(result.owningMonthlyCents) }}</strong>
        <small>
          With utilities {{ formatMoney(result.owningWithUtilitiesCents) }}
        </small>
      </div>
    </div>

    <h3>Monthly breakdown</h3>
    <table>
      <caption class="source-note">
        Estimated monthly amounts. HOA is not included unless entered.
      </caption>
      <tbody>
        <tr>
          <th scope="row">Principal and interest</th>
          <td>
            {{ formatMoney(result.breakdown.principalAndInterestCents) }}
          </td>
        </tr>
        <tr>
          <th scope="row">Property tax</th>
          <td>{{ formatMoney(result.breakdown.taxCents) }}</td>
        </tr>
        <tr>
          <th scope="row">Insurance</th>
          <td>{{ formatMoney(result.breakdown.insuranceCents) }}</td>
        </tr>
        <tr>
          <th scope="row">PMI</th>
          <td>{{ formatMoney(result.breakdown.pmiCents) }}</td>
        </tr>
        <tr>
          <th scope="row">Maintenance</th>
          <td>{{ formatMoney(result.breakdown.maintenanceCents) }}</td>
        </tr>
        <tr>
          <th scope="row">Utilities estimate</th>
          <td>{{ formatMoney(result.utilitiesCents) }}</td>
        </tr>
      </tbody>
    </table>

    <h3>Cash check</h3>
    <p class="lede">
      Minimum cash to close with buffer and reserve is
      {{ formatMoney(result.minimumCashCents) }}.
      <template v-if="result.cashGapCents > 0">
        You are short {{ formatMoney(result.cashGapCents) }}.
      </template>
      <template v-else> Your cash covers that minimum. </template>
    </p>

    <h3>Nearby lower-cost areas</h3>
    <ul class="nearby-list">
      <li v-for="nearby in result.nearby" :key="nearby.place.id">
        <span>
          <PhHouseLine :size="18" aria-hidden="true" />
          {{ nearby.place.name }}, {{ nearby.place.state }}
          <small>{{ nearby.distanceMiles }} miles away</small>
        </span>
        <span>
          {{ formatMoney(nearby.monthlyOwningCents) }} per month
          <small>{{ formatSignedMoney(nearby.monthlyDeltaCents) }}</small>
        </span>
      </li>
    </ul>

    <p class="source-note">
      {{ result.assumptions.sourceLabel }}, {{ result.assumptions.sourceDate }}.
      {{ result.place.qualityLabel }} Rate
      {{ (result.assumptions.rateBps / 100).toFixed(2) }}% is an editable
      estimate, not a quote. This is education, not financial advice or loan
      approval.
    </p>
  </section>
</template>
