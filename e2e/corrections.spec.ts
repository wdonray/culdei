import { expect, test } from "@playwright/test";

test("corrections form validates and never claims success without storage", async ({
  page,
}) => {
  await page.goto("/corrections");
  await expect(
    page.getByRole("heading", { name: "Report an error" }),
  ).toBeVisible();
  await expect(page.getByText(/expires after 180 days/)).toBeVisible();

  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("Choose a covered place")).toBeVisible();
  await expect(page.getByText("Choose a category.")).toBeVisible();
  await expect(page.getByText("Some fields need attention.")).toBeVisible();

  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page.getByLabel("Category").selectOption("wrong-number");
  await page.getByLabel("Field").selectOption("property-tax");
  await page
    .getByLabel("What looks wrong?")
    .fill("The property tax looks far above the county median.");
  await page.getByRole("button", { name: "Send report" }).click();

  // CI has no DynamoDB configured: intake refuses and the form
  // must say nothing was stored, never show success.
  await expect(
    page.getByText("Reports are not open yet. Nothing was stored."),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Report sent" })).toHaveCount(
    0,
  );
});

test("corrections API refuses before storing when unconfigured", async ({
  request,
}) => {
  const response = await request.post("/api/corrections", {
    data: {
      placeId: "hamburg-nj",
      category: "wrong-number",
      field: "property-tax",
      message: "The property tax looks far above the county median.",
    },
  });
  expect(response.status()).toBe(503);
  expect(response.headers()["cache-control"]).toContain("no-store");
});
