import { expect, test } from "@playwright/test";

/**
 * The sale form filled from photos (Aadhaar, payments), with the API stood in
 * for here: any server of the web app will do (E2E_BASE_URL), no login. The
 * people are made up.
 */
const base = process.env.E2E_BASE_URL ?? "http://localhost:3999";
const PROJECT = {
  id: "p1", name: "SURYA", kind: "PLOT", village: "", ward: "", surveyNos: "", aliases: "", guidelineSno: null, developer: "", partners: [{ key: "both", label: "दोनों", text: "मेसर्स सूर्या" }],
  devPermissions: [], maintenanceClauses: [], guidelineRatePerSqm: null, template: "{{EXPENSE_BY}}", templateDeedId: null, companyNumbers: [], hasBlocks: false, ownerOnly: true,
  wording: { buyer: "", payments: {} }, live: false, readiness: [], createdAt: "2026-12-01T00:00:00Z",
};
const PLOT = { id: "plot7", block: "", plotNo: "7", ewFt: 30, nsFt: 50, areaSqft: 1500, east: null, west: null, north: null, south: null, corner: false, floor: null, status: "AVAILABLE" };
const person = (name: string, last4: string, more: object = {}) => ({ name, relation: "पुत्र", guardian: "मोहन", motherName: "", address: "लश्कर", mobile: "", email: "", aadhaarMasked: `XXXX${last4}`, panMasked: null, ...more });
const pay = (amount: number, mode: string) => ({ date: "2026-10-15", amount, mode, ref: String(amount) });
const sale = (more: object) => ({ id: "s1", number: 1, plotId: "plot7", plotLabel: "प्लाट 7", partnerKey: "both", consideration: 0, instalments: [], buyers: [], expenseBy: null, deedDate: null, source: "web", status: "DRAFT", deedId: null, deedType: null, title: "", checks: [], createdAt: "2026-12-01T00:00:00Z", ...more });

test("photos fill the sale; the price follows the payments until someone types it; numbers stay with their people", async ({ page }) => {
  const sent: any[] = [];
  let saved: any = null;
  const people = [person("राम", "0124"), person("सीता", "0008", { relation: "पत्नी", relationUnsure: true })];
  const answers = [
    { sale: sale({ buyers: people, instalments: [pay(50_000, "upi")] }), notes: ["1 फ़ोटो साफ़ नहीं थी"], missing: ["कुल राशि (प्रतिफल) — भुगतानों का जोड़ ₹50,000 है", "पंजीयन खर्च कौन देगा"] },
    { sale: sale({ buyers: [people[0], person("सीता", "0008", { relation: "पत्नी" })], instalments: [pay(50_000, "upi"), pay(1_200_000, "dd")] }), notes: [], missing: [] },
  ];
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace("/api/v1/", "");
    const json = (body: unknown) => route.fulfill({ json: body });
    if (path.endsWith("/sales/photos")) {
      const body = req.postDataBuffer()!.toString("utf8");
      sent.push({ form: JSON.parse(body.match(/name="form"\r\n\r\n(.*)\r\n/)![1]!), saleId: body.match(/name="saleId"\r\n\r\n(.*)\r\n/)?.[1], files: body.match(/name="files"/g)!.length });
      return json(answers.shift());
    }
    if (req.method() === "PUT" && path.endsWith("/sales/s1")) return (saved = req.postDataJSON()), json(sale({}));
    if (path === "colony/projects") return json([PROJECT]);
    if (path.endsWith("/plots")) return json([PLOT]);
    if (path.endsWith("/sales")) return json([]);
    if (path.endsWith("/dashboard")) return json({ project: PROJECT, plots: { total: 1, available: 1, drafted: 0, sold: 0, byBlock: [] }, sales: { total: 0, deeds: 0, consideration: 0, withErrors: 0, withWarnings: 0 } });
    return route.fulfill({ status: 404, json: { message: "-" } });
  });
  const org = { id: "o1", name: "NSK", slug: "nsk", role: "OWNER", membershipId: "m1" };
  await page.addInitScript((s) => (localStorage.setItem("nsk-auth", s), localStorage.setItem("nsk-ui", JSON.stringify({ state: { theme: "light", lang: "en" }, version: 0 }))), JSON.stringify({ state: { token: "t", refreshToken: "", user: { id: "u", email: "o@x", role: "ADMIN", name: "O", fname: "O", lname: "", activeOrganization: org, organizations: [org], memberships: [org] } }, version: 0 }));
  await page.goto(`${base}/colony`);
  await page.getByRole("button", { name: "Sales", exact: true }).click();
  await page.getByRole("button", { name: "+ New sale" }).click();
  const form = page.getByRole("dialog");
  const photo = { name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("x") };
  await expect(form.getByRole("button", { name: "Choose photos" })).toBeDisabled();
  await form.locator("select").first().selectOption("plot7");
  await expect(form.getByRole("button", { name: "Choose photos" })).toBeEnabled();

  await form.getByTestId("colony-photos").setInputFiles([photo, photo]);
  await expect(form.getByText("Filled in.")).toBeVisible();
  await expect(form.getByText("1 फ़ोटो साफ़ नहीं थी")).toBeVisible();
  await expect(form.getByRole("status")).toContainText("Still to fill: पंजीयन खर्च कौन देगा");
  await expect(form.getByRole("status")).not.toContainText("कुल राशि");
  await expect(form.getByLabel("Consideration (₹)")).toHaveValue("50000");
  await expect(form.getByLabel("Relation").nth(1)).toHaveValue(""); // C/O on the card: someone has to choose
  await expect(form.getByLabel("Aadhaar").first()).toHaveValue("");
  await expect(form.getByLabel("Aadhaar").first()).toHaveAttribute("placeholder", /XXXX0124/);

  // More photos: the draft is filled further, and the stand-in price is not sent as a price.
  await form.getByTestId("colony-photos").setInputFiles([photo]);
  await expect(form.getByLabel("Consideration (₹)")).toHaveValue("1250000");
  expect(sent.map((s) => [s.saleId, s.files, s.form.consideration])).toEqual([[undefined, 2, 0], ["s1", 1, 0]]);
  expect(sent[1].form.buyers.map((b: any) => [b.name, b.storedAs, b.relationUnsure, b.aadhaar])).toEqual([["राम", 0, undefined, ""], ["सीता", 1, true, ""]]);

  // The first buyer is taken out: the second one keeps her own number.
  await form.getByRole("button", { name: "Remove buyer 1" }).click();
  await expect(form.getByLabel("Aadhaar")).toHaveAttribute("placeholder", /XXXX0008/);
  await form.getByRole("button", { name: "Save sale" }).click();
  await expect(form).toBeHidden();
  expect(saved.buyers.map((b: any) => [b.name, b.relation, b.storedAs])).toEqual([["सीता", "पत्नी", 1]]);
  expect(saved.consideration).toBe(1_250_000);
});
