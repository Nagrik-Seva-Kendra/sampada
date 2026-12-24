import { describe, expect, it } from "vitest";
import { EMI_ASK, fourSides, quickSum } from "./quick-sums.js";

describe("the app's small tools, by message", () => {
  it("one unit in another, with the app's factors", () => {
    expect(quickSum("1 एकड़ में कितने वर्गफुट होते हैं")).toContain("1 एकड़ = *43,560 वर्गफुट*");
    expect(quickSum("1500 sqft kitne gaj hote hai")).toContain("1,500 वर्गफुट = *166.67 वर्ग गज*");
    expect(quickSum("0.209 हेक्टेयर में कितने वर्गफुट")).toContain("*22,497 वर्गफुट*");
    expect(quickSum("200 गज कितने वर्ग मीटर")).toContain("*167.23 वर्गमीटर*");
    expect(quickSum("kitne sqft honge 100 gaj me")).toContain("100 वर्ग गज = *900 वर्गफुट*");
    expect(quickSum("1 hectare kitna hota hai")).toContain("• 2.471 एकड़");
    expect(quickSum("5 डिसमिल = कितने वर्गफुट")).toContain("*2,178 वर्गफुट*");
  });

  it("a bigha is never converted: it differs from place to place", () => {
    for (const t of ["1 bigha me kitne sqft hote hai", "एक बीघा में कितने बिस्वा", "1 बीघा कितना होता है"]) expect(quickSum(t)).toContain("हर इलाके में अलग");
  });

  it("the monthly instalment; what is missing is asked", () => {
    expect(quickSum("20 लाख, 9%, 20 साल की किस्त")).toContain("*हर महीने की किस्त: ₹17,995*");
    expect(quickSum("25 lakh loan 8.5% 15 saal emi kitni banegi")).toContain("₹24,618");
    expect(quickSum("home loan ki emi nikalna hai")).toBe(EMI_ASK);
  });

  it("a plot's area from its four sides", () => {
    expect(quickSum("सामने 30, पीछे 35, दाएँ 40, बाएँ 45 फुट")).toContain("*1,381 वर्गफुट*");
    expect(fourSides("purab 30 paschim 30 uttar 50 dakshin 50 plot")).toMatchObject({ value: 1500, unit: "sqft" });
    expect(fourSides("सामने 30, दाएँ 40")).toBeNull();
    expect(quickSum("tedha plot hai area kaise nikale")).toContain("चारों भुजाएँ ऐसे लिखें");
  });

  it("costs, rates and ordinary messages are left alone", () => {
    for (const t of [
      "1500 sqft plot ka rate kya hai", "murar me 1000 sqft ka plot kitne ka hai", "1500 वर्गफुट प्लॉट की रजिस्ट्री का कितना खर्च", "EM 25 लाख का खर्च", "2 बीघा पक्का", "2770 वर्गफुट",
      "दुकान 200 sqft kitna lagega registry", "hello", "सामने रोड है", "मेरा प्लॉट कितने वर्गफुट का है", "loan chuka diya bandhak mukti", "1000 gaj plot thatipur", "30x40",
    ]) expect(quickSum(t), t).toBeNull();
  });
});
